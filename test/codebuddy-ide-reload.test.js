'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../scripts/daemon.js'), 'utf8');

test('reloadCodeBuddyIdePages reloads only connected IDE pages', () => {
  const start = source.indexOf('function reloadCodeBuddyIdePages()');
  const end = source.indexOf('async function reloadWorkBuddyPage(', start);
  assert.ok(start >= 0 && end > start, 'reloadCodeBuddyIdePages missing');
  const entries = new Map([
    ['connected', { closed: false, ws: { readyState: 1 } }],
    ['closed', { closed: true, ws: { readyState: 1 } }],
    ['connecting', { closed: false, ws: { readyState: 0 } }],
  ]);
  const sent = [];
  const ctx = vm.createContext({
    idePages: entries,
    ideSend: (entry, method, params) => { sent.push({ id: entry && entry.id || null, method, params }); return Promise.resolve(); },
    log: () => {},
  });
  vm.runInNewContext(source.slice(start, end) + '\n__wbsTestReloadCount = reloadCodeBuddyIdePages();', ctx);
  assert.equal(ctx.__wbsTestReloadCount, 1);
  assert.deepEqual(sent.map(call => ({ method: call.method, ignoreCache: call.params && call.params.ignoreCache })), [{ method: 'Page.reload', ignoreCache: false }]);
});

test('codebuddy switch refreshes IDE pages instead of the WorkBuddy reload path', () => {
  const routeStart = source.indexOf("  if (req.method === 'POST' && p === '/api/switch')");
  const routeEnd = source.indexOf("  return json(res, 404, { ok: false, error: 'not found' });", routeStart);
  assert.ok(routeStart >= 0 && routeEnd > routeStart, 'switch route missing');
  const route = source.slice(routeStart, routeEnd);
  assert.match(route, /PROFILE\.kind === 'codebuddy'/);
  assert.match(route, /reloadCodeBuddyIdePages\(\)/);
  assert.match(route, /await reloadWorkBuddyPage\(\{ waitForInjection: false, account: acct, accountSync: switchSync \}\)/);
  assert.doesNotMatch(route, /quitWorkBuddy|relaunchWorkBuddy/);
});
