'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../scripts/daemon.js'), 'utf8');
const version = (source.match(/const DAEMON_VERSION = '([^']+)'/) || [])[1];

// Official SemVer 2.0.0 expression from https://semver.org/#is-there-a-suggested-regular-expression-regex-to-check-a-semver-string
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;

test('DAEMON_VERSION is a valid SemVer 2.0.0 version without leading zeros', () => {
  assert.ok(version, 'DAEMON_VERSION must exist');
  assert.match(version, SEMVER);
  assert.notEqual(version, '0.0.0');
});

test('version comparison orders multi-digit patch versions and accepts a v prefix', () => {
  const start = source.indexOf('function semverCompare');
  const end = source.indexOf('\n// 带超时的 HTTPS GET', start);
  assert.ok(start >= 0 && end > start);
  const context = {};
  vm.runInNewContext(source.slice(start, end) + '\nthis.compare = semverCompare;', context);
  assert.equal(context.compare('1.2.99', '1.2.100'), -1);
  assert.equal(context.compare('1.2.100', '1.2.99'), 1);
  assert.equal(context.compare('1.10.0', '1.9.9'), 1);
  assert.equal(context.compare('v1.2.100', '1.2.100'), 0);
});
