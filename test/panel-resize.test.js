'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../scripts/inject.js'), 'utf8');

test('panel exposes a non-intrusive top resize handle and keeps the compact default height', () => {
  assert.match(source, /class="wbs-panel"/);
  assert.match(source, /class="wbs-resize-handle" role="separator" aria-orientation="horizontal" aria-label="调整面板高度" aria-valuemin="400" aria-valuenow="650" tabindex="0" title="拖动调整面板高度"/);
  assert.match(source, /\.wbs-panel\{[^}]*height:650px[^}]*min-height:400px/);
  assert.match(source, /\.wbs-body\{overflow-y:auto;padding:10px 10px 6px;flex:1;min-height:0;height:auto;max-height:none\}/);
  assert.match(source, /workdaddy\.panel-height\./);
  assert.match(source, /-webkit-app-region:no-drag/);
  assert.match(source, /id="wbs-panel-size-card"/);
  assert.match(source, /id="wbs-panel-size-reset"/);
  const theme = source.slice(source.indexOf('function buildThemePane'), source.indexOf('function buildEnhancePane'));
  assert.match(theme, /id="wbs-panel-size-card"/);
  const about = source.slice(source.indexOf('function buildAboutPane'), source.indexOf('function wireClientLaunchSettings'));
  assert.doesNotMatch(about, /wbs-panel-size/);
  assert.match(source, /syncPanelSizeCard\(\);/);
  assert.match(source, /applyPanelHeight\(panel\.getBoundingClientRect\(\)\.height, true\)/);
  assert.match(source, /localStorage\.removeItem\(panelHeightKey\)/);
});

function harness(innerHeight = 900) {
  const storage = new Map();
  const handlers = [];
  const attributes = new Map();
  let height = 650;
  const handle = {
    classList: { values: new Set(), add(value) { this.values.add(value); }, remove(value) { this.values.delete(value); } },
    addEventListener() {},
    setAttribute(name, value) { attributes.set(name, String(value)); },
    getAttribute(name) { return attributes.get(name); },
  };
  const panel = {
    style: {},
    classList: { values: new Set(), add(value) { this.values.add(value); }, remove(value) { this.values.delete(value); } },
    querySelector() { return handle; },
    getBoundingClientRect() { return { height }; },
  };
  const context = {
    panel,
    themePane: null,
    PROFILE_ID: 'workbuddy-cn',
    localStorage: {
      getItem: key => storage.has(key) ? storage.get(key) : null,
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: key => storage.delete(key),
    },
    window: { innerHeight },
    listen: (target, type, handler) => handlers.push({ target, type, handler }),
  };
  const start = source.indexOf('    // 面板高度：默认保持');
  const end = source.indexOf('    setupPanelResize();', start) + '    setupPanelResize();'.length;
  assert.ok(start >= 0 && end > start);
  vm.runInNewContext(source.slice(start, end), context);
  const intercept = () => { height = Number(String(panel.style.height).replace('px', '')) || 650; };
  const dispatch = (type, event = {}) => {
    for (const entry of handlers) {
      if (entry.type !== type) continue;
      if (entry.target === panel || entry.target === handle || entry.target === context.window) entry.handler(event);
    }
    intercept();
  };
  return { panel, handle, storage, attributes, dispatch, setHeight(value) { height = value; } };
}

test('dragging the handle changes and persists the panel height', () => {
  const h = harness();
  h.dispatch('pointerdown', { button: 0, clientY: 700, preventDefault() {}, stopPropagation() {} });
  h.dispatch('pointermove', { clientY: 500, preventDefault() {} });
  assert.equal(h.panel.style.height, '820px');
  h.dispatch('pointerup', {});
  assert.equal(h.storage.get('workdaddy.panel-height.workbuddy-cn'), '820');
  assert.equal(h.attributes.get('aria-valuenow'), '820');
});

test('height stays inside the viewport and double-click no longer resets', () => {
  const h = harness(600);
  h.setHeight(900);
  h.dispatch('pointerdown', { button: 0, clientY: 900, preventDefault() {}, stopPropagation() {} });
  h.dispatch('pointermove', { clientY: 0, preventDefault() {} });
  assert.equal(h.panel.style.height, '520px', 'clamp below the client titlebar drag region');
  h.dispatch('pointerup', {});
  h.dispatch('dblclick', { preventDefault() {}, stopPropagation() {} });
  assert.equal(h.panel.style.height, '520px', 'double-click must not reset the panel height');
});

test('the minimum height keeps one complete account row usable', () => {
  const h = harness();
  h.setHeight(650);
  h.dispatch('pointerdown', { button: 0, clientY: 900, preventDefault() {}, stopPropagation() {} });
  h.dispatch('pointermove', { clientY: 1200, preventDefault() {} });
  h.dispatch('pointerup', {});
  assert.equal(h.panel.style.height, '400px');
});

test('keyboard resize and Home reset remain available on the separator', () => {
  const h = harness();
  h.dispatch('keydown', { key: 'ArrowUp', preventDefault() {}, stopPropagation() {} });
  assert.equal(h.panel.style.height, '674px');
  h.dispatch('keydown', { key: 'Home', preventDefault() {}, stopPropagation() {} });
  assert.equal(h.panel.style.height, '');
});
