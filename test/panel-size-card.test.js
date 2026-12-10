'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

// buildThemePane 是 inject.js 闭包内的函数，没有独立导出；用源码切片 + 桩环境
// 直接执行，验证两种客户端的主题页都构建「面板高度/恢复默认」卡。
// 回归背景：该卡曾被嵌进壁纸分支的字符串里，CodeBuddy（nativeComposer）走不到
// 分支内容，主题页永远没有恢复默认入口。
function buildThemePaneOutput(nativeComposer) {
  const src = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'inject.js'), 'utf8');
  const start = src.indexOf('function buildThemePane() {');
  const end = src.indexOf('function buildEnhancePane() {', start);
  assert.ok(start > 0 && end > start, '未找到 buildThemePane 源码段');
  const body = src.slice(start, end).replace(/^    /gm, '');
  return new Function(`
    var CAPS = { nativeComposer: ${JSON.stringify(nativeComposer)}, themeTakeover: false };
    var themePane = { dataset: {}, innerHTML: '', querySelector: function () { return null; } };
    var WBS_BRAND = 'WorkDaddy';
    function applyAvatar() {}
    function wireThemePane() {}
    ${body}
    buildThemePane();
    return themePane.innerHTML;
  `)();
}

test('theme pane builds the panel height reset card for native composer clients too', () => {
  const codebuddy = buildThemePaneOutput(true);
  assert.ok(codebuddy.includes('id="wbs-panel-size-card"'), 'CodeBuddy 主题页缺少面板高度卡');
  assert.ok(codebuddy.includes('id="wbs-panel-size-reset"'), 'CodeBuddy 主题页缺少恢复默认按钮');
  assert.ok(codebuddy.includes('wbs-native-theme-card'));
  assert.equal(codebuddy.includes('wbs-wallpaper-card'), false, 'CodeBuddy 不应出现壁纸卡');
  assert.equal(codebuddy.split('id="wbs-panel-size-card"').length - 1, 1, '面板高度卡不得重复');
});

test('theme pane keeps the panel height card for the WorkBuddy wallpaper branch', () => {
  const workbuddy = buildThemePaneOutput(false);
  assert.ok(workbuddy.includes('id="wbs-panel-size-card"'));
  assert.ok(workbuddy.includes('id="wbs-panel-size-reset"'));
  assert.ok(workbuddy.includes('wbs-wallpaper-card'));
  assert.equal(workbuddy.split('id="wbs-panel-size-card"').length - 1, 1);
});
