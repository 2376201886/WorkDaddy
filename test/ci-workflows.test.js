const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const workflow = (name) => fs.readFileSync(path.join(root, '.github', 'workflows', name), 'utf8');

test('build workflow compiles macOS, Windows and Linux on main/dev pushes', () => {
  const build = workflow('build.yml');
  assert.match(build, /^\s+- main$/m);
  assert.match(build, /^\s+- dev$/m);
  assert.match(build, /os: macos-15-intel/);
  assert.match(build, /os: ubuntu-latest/);
  assert.match(build, /os: windows-latest/);
  assert.match(build, /scripts\/build-mac-dmg\.sh/);
  assert.match(build, /scripts\/build-linux-deb\.sh/);
  assert.match(build, /build-win-installer\.ps1/);
  assert.match(build, /ci-mac-shell\.sh/);
  assert.match(build, /- released/);
});

test('workflows avoid deprecated Node 20 action majors', () => {
  const deprecated = [
    'actions/checkout@v4',
    'actions/setup-node@v4',
    'actions/setup-go@v5',
    'actions/upload-artifact@v4',
    'actions/download-artifact@v4',
  ];
  for (const name of ['build.yml', 'lint.yml', 'pr-cleanup.yml']) {
    const source = workflow(name);
    for (const action of deprecated) {
      assert.ok(!source.includes(action), `${name} 仍在使用会告警的 ${action}`);
    }
  }
});

test('lint workflow runs the repository static checks', () => {
  const lint = workflow('lint.yml');
  assert.match(lint, /scripts\/ci-lint\.sh/);
  assert.match(lint, /pull_request/);
  assert.match(lint, /tags:/);
});

test('release event publishes the three-platform artifacts with checksums', () => {
  const build = workflow('build.yml');
  assert.match(build, /^  release:/m);
  assert.match(build, /if: github\.event_name == 'release'/);
  assert.match(build, /gh release upload/);
  assert.match(build, /sha256sum/);
  assert.equal(fs.existsSync(path.join(root, '.github', 'workflows', 'release.yml')), false);
});

test('closed pull requests clean up their build artifacts', () => {
  const cleanup = workflow('pr-cleanup.yml');
  assert.match(cleanup, /- closed/);
  assert.match(cleanup, /actions\/artifacts/);
  assert.match(cleanup, /wd-pr-/);
});

test('the legacy Windows-only workflow is removed', () => {
  assert.equal(fs.existsSync(path.join(root, '.github', 'workflows', 'build-win.yml')), false);
});

test('Windows release builds all four profiles and uploads eight packages', () => {
  const build = workflow('build.yml');
  assert.match(build, /foreach \(\$profile in @\('workbuddy-cn', 'workbuddy-ai', 'codebuddy-cn', 'codebuddy-intl'\)\)/);
  for (const name of [
    'WorkDaddy-Setup', 'WorkDaddy-AI-Setup', 'CodeDaddy-CN-Setup', 'CodeDaddy-Setup',
    'WorkDaddy-Portable', 'WorkDaddy-AI-Portable', 'CodeDaddy-CN-Portable', 'CodeDaddy-Portable',
  ]) {
    assert.ok(build.includes(name + '-$version'), `Windows 产物清单缺少 ${name}`);
    assert.ok(build.includes('release/windows/' + name + '-*.'),
      `Windows artifacts 上传缺少 ${name}`);
  }
});

test('READMEs state the continuation and carry no sponsor blocks', () => {
  for (const name of ['README.md', 'README_en.md', 'README_ja.md']) {
    const text = fs.readFileSync(path.join(root, name), 'utf8');
    assert.match(text, /babygoton\/WorkDaddy/, `${name} 缺少原仓库说明`);
    assert.match(text, /Ghost64847\/WorkDaddy/, `${name} 缺少新仓库链接`);
    assert.ok(!/赞助商|Sponsors|スポンサー/.test(text), `${name} 仍包含赞助商段落`);
    assert.ok(!/nagora/i.test(text), `${name} 仍包含赞助商内容`);
  }
});
