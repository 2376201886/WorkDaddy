'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const daemon = fs.readFileSync(path.join(__dirname, '../scripts/daemon.js'), 'utf8');
const inject = fs.readFileSync(path.join(__dirname, '../scripts/inject.js'), 'utf8');

test('daemon reports restartRequired instead of a successful reload for 5.13+', () => {
  assert.match(daemon, /workbuddyAuthCacheNeedsRestart/);
  assert.match(daemon, /markAccountSync\(false, true, 'main-process-auth-cache'\)/);
  const routeStart = daemon.indexOf("  if (req.method === 'POST' && p === '/api/switch')");
  const routeEnd = daemon.indexOf("  return json(res, 404, { ok: false, error: 'not found' });", routeStart);
  assert.ok(routeStart >= 0 && routeEnd > routeStart, 'switch route missing');
  const route = daemon.slice(routeStart, routeEnd);
  assert.match(route, /restartRequired/);
  assert.match(route, /accountVerified/);
  // Normal switching must not quit or relaunch the client on its own.
  assert.doesNotMatch(route, /quitWorkBuddy|relaunchWorkBuddy/);
});

test('panel renders the restart prompt and calls the user-initiated relaunch route', () => {
  assert.match(inject, /function showSwitchRestartModal\(\) \{/);
  assert.match(inject, /if \(r\.restartRequired\) \{\s*showSwitchRestartModal\(\);/);
  assert.match(inject, /api\('\/api\/client\/relaunch', \{ method: 'POST' \}\)/);
  // The prompt must not be a success toast pretending the switch already applied.
  assert.match(inject, /需要重启 WorkBuddy/);
  assert.match(inject, /重启请求已发送，请等待客户端重新打开/);
});

test('automation refuses to run through an account switch the client has not applied', () => {
  const start = daemon.indexOf('function automationSwitchAccount(');
  const end = daemon.indexOf('\nfunction automationNotificationNamespace(', start);
  assert.ok(start >= 0 && end > start, 'automationSwitchAccount missing');
  const body = daemon.slice(start, end);
  assert.match(body, /switchSync\.restartRequired/);
  assert.match(body, /readRendererAccountSnapshot\(uid\)/);
  assert.match(body, /请重启客户端后重试自动化任务/);
});
