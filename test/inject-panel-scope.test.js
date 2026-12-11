'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ui = fs.readFileSync(path.join(__dirname, '../scripts/inject.js'), 'utf8');

// 1.4.x 的切号重启提示与「已同步定时任务」文案在 build() 里直接调用 t()，
// 但主面板作用域没有定义 t → 走到这两条路径就抛 ReferenceError:
// t is not defined，切号成功反而弹「切换失败」（issue #6）。
test('panel build scope defines the translation helper before using it', () => {
  const buildStart = ui.indexOf('  function build() {');
  assert.ok(buildStart > 0, 'build() 必须存在');
  const declaration = ui.indexOf('function t(value) { return wbsTranslateString(value, WBS_LANGUAGE); }', buildStart);
  const firstUse = ui.indexOf("t('需要重启 WorkBuddy')", buildStart);
  assert.ok(declaration > buildStart, '主面板作用域必须定义 t()');
  assert.ok(firstUse > declaration, 't() 定义必须早于全部调用点');
  assert.match(ui, /esc\(t\('立即重启'\)\)/);
});

// 布局键提前写入时，只要有一张卡片构建抛错，后续 render 都会命中短路分支，
// 账号列表就永久空白（issue #6 实测：DOM 结构在、summary 正常、.wbs-acct-list 为 0 子节点）。
test('account layout key is recorded only after the card list is rebuilt', () => {
  const cardAppend = ui.indexOf('        list.appendChild(card);');
  assert.ok(cardAppend > 0, '账号卡片必须仍然逐张 append');
  const afterAppend = ui.indexOf('state.accountLayoutKey = layoutKey;', cardAppend);
  assert.ok(afterAppend > cardAppend, '布局键必须在卡片构建完成后写入');
  const assignments = ui.match(/state\.accountLayoutKey = layoutKey;/g) || [];
  assert.equal(assignments.length, 2, '只允许空列表分支与重建结束两处写入布局键');
  const emptyBranch = ui.indexOf("list.appendChild(el('div', 'wbs-empty'");
  assert.ok(ui.indexOf('state.accountLayoutKey = layoutKey;', emptyBranch) > emptyBranch);
});
