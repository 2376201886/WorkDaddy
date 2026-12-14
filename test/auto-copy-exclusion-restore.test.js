'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
  metaFile,
  isAutoCopyTargetExcluded,
  clearAutoCopyTargetExclusion,
  ensureAutoCopySession,
  addAutoCopySessionMember,
} = require('../scripts/lib.js');

function tempDataDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'workdaddy-exclusion-restore-'));
}

function readMetaRaw(dataDir) {
  return JSON.parse(fs.readFileSync(metaFile(dataDir), 'utf8'));
}

function writeExclusions(dataDir, lineageId, uids) {
  const meta = readMetaRaw(dataDir);
  meta.autoCopy.sessions[lineageId].excludedUids = uids.slice();
  fs.writeFileSync(metaFile(dataDir), JSON.stringify(meta, null, 2), { mode: 0o600 });
}

test('manual restore clears only the recreated destination exclusion', () => {
  const dir = tempDataDir();
  const sourceUid = 'account-a';
  const destUid = 'account-b';
  const lineageId = ensureAutoCopySession(dir, sourceUid, 'session-1');
  addAutoCopySessionMember(dir, lineageId, destUid, 'copy-b');
  writeExclusions(dir, lineageId, [destUid]);

  assert.equal(isAutoCopyTargetExcluded(dir, lineageId, destUid), true);
  assert.equal(clearAutoCopyTargetExclusion(dir, lineageId, destUid), true);
  assert.equal(isAutoCopyTargetExcluded(dir, lineageId, destUid), false);

  const lineage = readMetaRaw(dir).autoCopy.sessions[lineageId];
  assert.equal(lineage.members.length, 2);
  assert.equal(lineage.members.some(m => m.uid === destUid && m.id === 'copy-b'), true);
  assert.equal(lineage.excludedUids, undefined);
});

test('clearing one destination preserves exclusions for other accounts', () => {
  const dir = tempDataDir();
  const bUid = 'account-b';
  const cUid = 'account-c';
  const lineageId = ensureAutoCopySession(dir, 'account-a', 'session-2');
  addAutoCopySessionMember(dir, lineageId, bUid, 'copy-b2');
  addAutoCopySessionMember(dir, lineageId, cUid, 'copy-c2');
  writeExclusions(dir, lineageId, [bUid, cUid]);

  assert.equal(isAutoCopyTargetExcluded(dir, lineageId, bUid), true);
  assert.equal(isAutoCopyTargetExcluded(dir, lineageId, cUid), true);

  clearAutoCopyTargetExclusion(dir, lineageId, bUid);
  assert.equal(isAutoCopyTargetExcluded(dir, lineageId, bUid), false);
  assert.equal(isAutoCopyTargetExcluded(dir, lineageId, cUid), true);

  const exclusions = readMetaRaw(dir).autoCopy.sessions[lineageId].excludedUids;
  assert.deepEqual(exclusions, [cUid]);
});

test('clearing is a no-op when no exclusion exists and rejects empty input', () => {
  const dir = tempDataDir();
  const lineageId = ensureAutoCopySession(dir, 'account-a', 'session-3');
  assert.equal(clearAutoCopyTargetExclusion(dir, lineageId, 'account-b'), false);
  assert.equal(clearAutoCopyTargetExclusion(dir, '', 'account-b'), false);
  assert.equal(clearAutoCopyTargetExclusion(dir, lineageId, ''), false);
  // Unknown lineage must not throw.
  assert.equal(clearAutoCopyTargetExclusion(dir, 'missing-lineage', 'account-b'), false);
});
