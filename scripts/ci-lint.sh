#!/usr/bin/env bash
# 仓库静态检查：JS 语法、JSON 解析、行尾与空白规范。CI 与本地都可直接运行。
# 只输出错误、不产生警告；任何一项不通过都以非零码退出。
set -uo pipefail

cd "$(dirname "$0")/.." || exit 2

FAIL=0
fail() {
  echo "::error::$1"
  FAIL=1
}

# 和 Windows 打包脚本一致：用十六进制字节判断，避免 Git Bash grep 的换行翻译。
has_cr() {
  od -An -v -tx1 "$1" | grep -qw '0d'
}

has_bom() {
  local head
  head="$(head -c 3 "$1" | od -An -tx1 | tr -d ' \n' | tr 'A-Z' 'a-z')"
  [ "$head" = "efbbbf" ]
}

# 1) JavaScript 语法
for f in scripts/*.js; do
  node --check "$f" || fail "JavaScript 语法错误: $f"
done

# 2) JSON 解析
while IFS= read -r f; do
  node -e 'JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"))' "$f" 2>/dev/null \
    || fail "JSON 解析失败: $f"
done < <(git ls-files '*.json')

# 3) 行尾：.cmd 必须 CRLF；其余文本文件不允许出现 CR
TEXT_FILES="$(git ls-files | grep -E '\.(js|json|md|sh|ps1|vbs|yml|yaml|html|css|svg|txt|iss|plist)$|(^|/)\.gitattributes$|(^|/)\.gitignore$' || true)"
while IFS= read -r f; do
  [ -n "$f" ] || continue
  [ -f "$f" ] || continue
  case "$f" in
    *.cmd)
      has_cr "$f" || fail "Windows 批处理不是 CRLF: $f"
      ;;
    *)
      if has_cr "$f"; then fail "文本文件包含 CR 行尾: $f"; fi
      ;;
  esac
done <<< "$TEXT_FILES"

# 4) 尾随空白
while IFS= read -r hit; do
  [ -n "$hit" ] || continue
  fail "行尾有多余空白: $hit"
done < <(grep -nE '[[:space:]]+$' $TEXT_FILES 2>/dev/null || true)

# 5) BOM：PowerShell 5.1 需要 UTF-8 BOM，其余文本不允许
while IFS= read -r f; do
  [ -n "$f" ] || continue
  [ -f "$f" ] || continue
  case "$f" in
    *.ps1) continue ;;
  esac
  if has_bom "$f"; then fail "文本文件包含 UTF-8 BOM: $f"; fi
done <<< "$TEXT_FILES"

if [ "$FAIL" -ne 0 ]; then
  echo "静态检查未通过" >&2
  exit 1
fi
echo "静态检查通过"
