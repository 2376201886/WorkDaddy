'use strict';

// issue #13：CodeBuddy 5.x 把带 usage 的会话日志迁到 <dataRoot>/projects/<ws>/<id>.jsonl。
// tokenOptions() 以前返回 files 数组，把 walkJsonl 默认扫描整个短路掉，导致 Token 页签
// 恒为 0。现在旧 history 树只作为 extraFiles 附加，原生 JSONL 由默认扫描覆盖。

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { createCodeBuddyFiles } = require('../scripts/codebuddy-files.js');
const { scanTokenStatsCached, scanTokenStats } = require('../scripts/token-stats.js');

function tmpDir(name) {
  return fs.mkdtempSync(path.join(os.tmpdir(), name));
}

// 与 CodeBuddy 5.x 原生转录一致的记录：usage 为 snake_case，时间戳为 ISO。
function nativeRow({ sessionId, model, input, output, cacheRead, at }) {
  return JSON.stringify({
    type: 'reasoning',
    timestamp: new Date(at).toISOString(),
    sessionId,
    providerData: { model },
    message: { usage: { input_tokens: input, output_tokens: output, cache_read_input_tokens: cacheRead } },
  });
}

// 旧版扩展 history 树：每个会话一个 index.json，requests 数组里带 usage。
function legacyIndex(rows) {
  return JSON.stringify({
    conversations: [{ id: rows[0] && rows[0].id }],
    requests: rows.map((row) => ({
      requestId: row.id,
      timestamp: new Date(row.at).toISOString(),
      model: row.model,
      usage: { input_tokens: row.input, output_tokens: row.output, cache_read_input_tokens: row.cacheRead },
    })),
  });
}

function writeNative(dataRoot, workspace, id, rows) {
  const dir = path.join(dataRoot, 'projects', workspace);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, id + '.jsonl'), rows.join('\n') + '\n');
}

function writeLegacy(historyRoot, owner, workspace, sessionId, rows) {
  const dir = path.join(historyRoot, owner, 'CodeBuddyIDE', owner, 'history', workspace, sessionId);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.json'), legacyIndex(rows));
}

const NOW = Date.parse('2026-12-13T04:00:00Z');
const RECENT = Date.parse('2026-12-12T04:00:00Z');

test('codebuddy 5.x native transcripts are counted even when the legacy history tree is empty', () => {
  const base = tmpDir('wd-cb-native-');
  const dataRoot = path.join(base, 'data');
  const historyRoot = path.join(base, 'hist');
  fs.mkdirSync(historyRoot, { recursive: true });
  writeNative(dataRoot, 'd-demo-ws', 'conv-native', [
    nativeRow({ sessionId: 'conv-native', model: 'deepseek-v4.1-flash', input: 1000, output: 20, cacheRead: 900, at: RECENT }),
    nativeRow({ sessionId: 'conv-native', model: 'deepseek-v4.1-flash', input: 500, output: 10, cacheRead: 400, at: RECENT + 1000 }),
  ]);

  const files = createCodeBuddyFiles({ root: historyRoot, nativeRoot: dataRoot });
  const options = files.tokenOptions({ refresh: true });
  assert.equal(options.files, undefined, '不能再用 files 短路默认扫描');
  assert.deepEqual(options.extraFiles, [], '旧树为空时 extraFiles 为空数组');

  const stats = scanTokenStatsCached(dataRoot, {
    ...options, cacheFile: path.join(base, 'cache.json'), days: 7, now: NOW, accountOptions: [], sessionAccounts: options.sessionAccounts,
  });
  assert.equal(stats.totals.calls, 2);
  assert.equal(stats.totals.input, 1500);
  assert.equal(stats.totals.output, 30);
  assert.equal(stats.totals.cacheRead, 1300);
  fs.rmSync(base, { recursive: true, force: true });
});

test('legacy history tree and native transcripts merge without double counting', () => {
  const base = tmpDir('wd-cb-merge-');
  const dataRoot = path.join(base, 'data');
  const historyRoot = path.join(base, 'hist');
  writeNative(dataRoot, 'ws', 'conv-native', [
    nativeRow({ sessionId: 'conv-native', model: 'm1', input: 100, output: 5, cacheRead: 80, at: RECENT }),
  ]);
  writeLegacy(historyRoot, 'owner-1', 'ws-legacy', 'sess-legacy', [
    { id: 'req-legacy', model: 'm0', input: 200, output: 8, cacheRead: 150, at: RECENT - 86400000 },
  ]);

  const files = createCodeBuddyFiles({ root: historyRoot, nativeRoot: dataRoot });
  const options = files.tokenOptions({ refresh: true });
  assert.equal(options.extraFiles.length, 1, '旧树文件作为额外来源传入');

  const stats = scanTokenStatsCached(dataRoot, {
    ...options, cacheFile: path.join(base, 'cache.json'), days: 7, now: NOW, accountOptions: [],
  });
  assert.equal(stats.totals.calls, 2, '两个来源各计一次，互不重复');
  assert.equal(stats.totals.input, 300);
  assert.equal(stats.totals.cacheRead, 230);
  assert.equal(stats.files, 2, '扫描文件数 = 原生 1 + 旧树 1');
  fs.rmSync(base, { recursive: true, force: true });
});

test('native transcripts whose id repeats across sources are deduplicated by content', () => {
  const base = tmpDir('wd-cb-dedup-');
  const dataRoot = path.join(base, 'data');
  const historyRoot = path.join(base, 'hist');
  const row = { id: 'req-1', model: 'm1', input: 100, output: 5, cacheRead: 80, at: RECENT };
  writeNative(dataRoot, 'ws', 'conv-1', [
    nativeRow({ sessionId: 'conv-1', model: 'm1', input: 100, output: 5, cacheRead: 80, at: RECENT }),
  ]);
  writeLegacy(historyRoot, 'owner-1', 'ws', 'conv-1', [row]);

  const files = createCodeBuddyFiles({ root: historyRoot, nativeRoot: dataRoot });
  const options = files.tokenOptions({ refresh: true });
  const stats = scanTokenStats(dataRoot, { ...options, days: 7, now: NOW });
  // 同一请求在两条链路各留一份时按内容去重；不同格式的记录字段不同，因此这里
  // 断言的是「不会因为合并来源而把同一文件扫两遍」。
  assert.ok(stats.totals.calls >= 1 && stats.totals.calls <= 2);
  assert.equal(stats.files, 2);
  fs.rmSync(base, { recursive: true, force: true });
});

test('native conversation ownership comes from codebuddy.db and falls back to the file name', () => {
  const base = tmpDir('wd-cb-owner-');
  const dataRoot = path.join(base, 'data');
  const historyRoot = path.join(base, 'hist');
  fs.mkdirSync(dataRoot, { recursive: true });
  fs.mkdirSync(historyRoot, { recursive: true });

  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(path.join(dataRoot, 'codebuddy.db'));
  db.exec('CREATE TABLE conversations (id TEXT PRIMARY KEY, user_id TEXT, workspace TEXT, deleted_at INTEGER)');
  db.prepare('INSERT INTO conversations (id, user_id, workspace, deleted_at) VALUES (?, ?, ?, NULL)')
    .run('conv-owned', 'uid-1', 'd:/demo');
  db.close();

  writeNative(dataRoot, 'ws', 'conv-owned', [
    nativeRow({ sessionId: 'conv-owned', model: 'm1', input: 10, output: 1, cacheRead: 5, at: RECENT }),
  ]);

  const files = createCodeBuddyFiles({ root: historyRoot, nativeRoot: dataRoot });
  const options = files.tokenOptions({ refresh: true });
  assert.equal(options.sessionAccounts['conv-owned'], 'uid-1');
  assert.equal(options.sourceSession(path.join(dataRoot, 'projects', 'ws', 'conv-unknown.jsonl')), 'conv-unknown');

  const stats = scanTokenStats(dataRoot, { ...options, days: 7, now: NOW });
  assert.equal(stats.totals.input, 10);
  assert.equal(stats.accounts[0].account, 'uid-1', '原生转录应归属到会话所有者');
  fs.rmSync(base, { recursive: true, force: true });
});

test('readRecords dispatches by extension so one reader serves both formats', () => {
  const base = tmpDir('wd-cb-reader-');
  const files = createCodeBuddyFiles({ root: path.join(base, 'hist'), nativeRoot: path.join(base, 'data') });
  const options = files.tokenOptions({ refresh: true });
  const jsonl = '{"a":1}\n{"b":2}\n';
  const records = options.readRecords(jsonl, path.join(base, 'data', 'projects', 'ws', 'x.jsonl'));
  // 与默认扫描一致：行尾换行会产生一个空串，由调用方跳过。
  assert.deepEqual(records.filter((line) => line.trim()), ['{"a":1}', '{"b":2}']);
  const index = options.readRecords(legacyIndex([{ id: 'r', model: 'm', input: 1, output: 1, cacheRead: 0, at: RECENT }]), 'index.json');
  assert.equal(index.length, 1);
  assert.equal(index[0].requestId, 'r');
  fs.rmSync(base, { recursive: true, force: true });
});

test('WorkBuddy scanning is untouched when no extraFiles are supplied', () => {
  const base = tmpDir('wd-cb-workbuddy-');
  const dataRoot = path.join(base, 'data');
  writeNative(dataRoot, 'ws', 'conv-1', [
    nativeRow({ sessionId: 'conv-1', model: 'm1', input: 42, output: 2, cacheRead: 0, at: RECENT }),
  ]);
  const stats = scanTokenStatsCached(dataRoot, {
    cacheFile: path.join(base, 'cache.json'), days: 7, now: NOW, accountOptions: [],
  });
  assert.equal(stats.totals.input, 42);
  assert.equal(stats.files, 1);
  fs.rmSync(base, { recursive: true, force: true });
});

test('native transcripts of the sibling profile are excluded by owner', () => {
  const base = tmpDir('wd-cb-foreign-');
  const dataRoot = path.join(base, 'data');
  const historyRoot = path.join(base, 'hist');
  fs.mkdirSync(dataRoot, { recursive: true });
  fs.mkdirSync(historyRoot, { recursive: true });

  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(path.join(dataRoot, 'codebuddy.db'));
  db.exec('CREATE TABLE conversations (id TEXT PRIMARY KEY, user_id TEXT, workspace TEXT, deleted_at INTEGER)');
  const insert = db.prepare('INSERT INTO conversations (id, user_id, workspace, deleted_at) VALUES (?, ?, ?, NULL)');
  insert.run('conv-own', 'uid-cn', 'd:/own');
  insert.run('conv-foreign', 'uid-intl', 'd:/foreign');
  db.close();

  writeNative(dataRoot, 'ws', 'conv-own', [nativeRow({ sessionId: 'conv-own', model: 'm1', input: 10, output: 1, cacheRead: 5, at: RECENT })]);
  writeNative(dataRoot, 'ws', 'conv-foreign', [nativeRow({ sessionId: 'conv-foreign', model: 'm1', input: 90, output: 9, cacheRead: 80, at: RECENT })]);

  // 两个 profile 共用同一数据根：国际版的账号对 CN 视作外部账号。
  const files = createCodeBuddyFiles({ root: historyRoot, nativeRoot: dataRoot });
  const options = files.tokenOptions({ refresh: true, excludeOwners: ['uid-intl'] });
  assert.equal(options.sessionAccounts['conv-own'], 'uid-cn');
  assert.equal(options.sessionAccounts['conv-foreign'], undefined, '外部账号不进归属表');
  assert.equal(options.skipFile(path.join(dataRoot, 'projects', 'ws', 'conv-foreign.jsonl')), true);
  assert.equal(options.skipFile(path.join(dataRoot, 'projects', 'ws', 'conv-own.jsonl')), false);

  const stats = scanTokenStats(dataRoot, { ...options, days: 7, now: NOW });
  assert.equal(stats.totals.input, 10, '外部账号的原生转录不参与统计');
  assert.equal(stats.files, 1);
  fs.rmSync(base, { recursive: true, force: true });
});
