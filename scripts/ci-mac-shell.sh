#!/usr/bin/env bash
# CI 专用：从已发布的 GitHub Release 中取出 macOS 启动器壳 WorkDaddy.app。
#
# WorkDaddy.app（launcher + Info.plist + node_modules）是打包壳，不在 Git 仓库里；
# 本地打包直接用仓库根目录的副本，CI 则复用最新发布包里的壳，随发布自动跟进，
# 避免把二进制提交进仓库。
#
# 用法: bash scripts/ci-mac-shell.sh [目标目录]
# 环境: WORKDADDY_REPO 覆盖仓库（默认 Ghost64847/WorkDaddy）
set -euo pipefail

TARGET="${1:-WorkDaddy.app}"
REPO="${WORKDADDY_REPO:-Ghost64847/WorkDaddy}"

if [ -d "$TARGET/Contents/MacOS" ]; then
  echo "==> 复用已有应用壳: $TARGET"
  exit 0
fi

command -v gh >/dev/null 2>&1 || { echo "缺少 gh CLI，无法从 Release 取出应用壳" >&2; exit 2; }
command -v hdiutil >/dev/null 2>&1 || { echo "取出应用壳只在 macOS 上执行" >&2; exit 2; }

TMP="$(mktemp -d)"
MOUNT="$TMP/mount"
mkdir -p "$MOUNT"
cleanup() {
  hdiutil detach "$MOUNT" >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap cleanup EXIT

DMG=""
while IFS= read -r tag; do
  [ -n "$tag" ] || continue
  rm -rf "$TMP/download"
  mkdir -p "$TMP/download"
  # 只匹配 WorkDaddy-<version>.dmg，不会命中 WorkDaddy-AI-<version>.dmg。
  if gh release download "$tag" --repo "$REPO" --pattern 'WorkDaddy-*.dmg' --dir "$TMP/download" --clobber >/dev/null 2>&1; then
    DMG="$(find "$TMP/download" -maxdepth 1 -name 'WorkDaddy-[0-9]*.dmg' | sort | head -1)"
    [ -n "$DMG" ] && break
  fi
done < <(gh release list --repo "$REPO" --limit 10 --json tagName --jq '.[].tagName' 2>/dev/null)

if [ -z "$DMG" ]; then
  echo "无法从 ${REPO} 的 Release 取得 WorkDaddy dmg 应用壳" >&2
  exit 2
fi

echo "==> 应用壳来源: $(basename "$DMG")"
hdiutil attach -nobrowse -readonly -mountpoint "$MOUNT" "$DMG" >/dev/null
APP_SRC="$(find "$MOUNT" -maxdepth 1 -name 'WorkDaddy.app' | head -1)"
if [ -z "$APP_SRC" ]; then
  echo "dmg 内未找到 WorkDaddy.app" >&2
  exit 2
fi
rm -rf "$TARGET"
cp -R "$APP_SRC" "$TARGET"
hdiutil detach "$MOUNT" >/dev/null 2>&1 || true
chmod 755 "$TARGET/Contents/MacOS/launcher"
echo "==> 应用壳已就绪: $TARGET"
