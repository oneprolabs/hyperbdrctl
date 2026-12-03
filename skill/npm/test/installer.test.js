'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { perform, payloadInfo, hostCommand } = require('../lib/installer');

function fixture(t) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-npx-test-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, 'install with spaces');
  const payload = path.join(base, 'payload');
  const source = path.resolve(__dirname, '../payload');
  fs.cpSync(source, payload, { recursive: true });
  return { base, root, payload };
}

function changed(payload) {
  const file = path.join(payload, 'plugin/README.md');
  fs.appendFileSync(file, '\nFixture release.\n');
  const indexFile = path.join(payload, 'integrity.json');
  const index = JSON.parse(fs.readFileSync(indexFile));
  index['README.md'] = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  fs.writeFileSync(indexFile, JSON.stringify(index));
}

function host() {
  const calls = [];
  const installed = new Set();
  const marketplaces = new Set();
  let fail = '';
  const runner = (command, args, options) => {
    assert.equal(options.shell, false);
    calls.push(args);
    const action = args.slice(0, 3).join(' ');
    if (fail && action.startsWith(fail)) return { status: 1, stdout: '' };
    if (action === 'plugin marketplace add') {
      const value = JSON.parse(fs.readFileSync(path.join(args[3], '.agents/plugins/marketplace.json')));
      marketplaces.add(value.name);
    } else if (action === 'plugin marketplace remove') marketplaces.delete(args[3]);
    else if (action === 'plugin marketplace list') {
      return { status: 0, stdout: JSON.stringify({ marketplaces: [...marketplaces].map(name => ({ name })) }) };
    }
    else if (args[1] === 'add') installed.add(args[2].split('@')[1]);
    else if (args[1] === 'remove') installed.delete(args[2].split('@')[1]);
    else if (args[1] === 'list') {
      const selected = args.includes('--marketplace') ? [args[3]].filter(name => installed.has(name)) : [...installed];
      return { status: 0, stdout: JSON.stringify({ installed: selected.map(marketplace =>
        ({ name: 'hyperbdr-workflow-plugin', marketplaceName: marketplace, installed: true, enabled: true })) }) };
    }
    return { status: 0, stdout: '{}' };
  };
  return { runner, calls, installed, marketplaces, fail: value => { fail = value; } };
}

test('complete directory install persists both skills and shared files; repeat is idempotent', t => {
  const options = { ...fixture(t), host: 'directory' };
  const first = perform(options);
  const stat = fs.statSync(path.join(first.plugin, 'README.md'));
  assert.equal(first.verified, false);
  for (const relative of ['skills/hyperbdr-login/SKILL.md', 'skills/hyperbdr-workflow/SKILL.md',
    'scripts/cli-manager.js', 'templates/huawei-object.env.example', '.codex-plugin/plugin.json']) {
    assert.ok(fs.statSync(path.join(first.plugin, relative)).isFile());
  }
  const second = perform(options);
  assert.equal(second.plugin, first.plugin);
  assert.equal(second.unchanged, true);
  assert.equal(fs.statSync(path.join(second.plugin, 'README.md')).mtimeMs, stat.mtimeMs);
  assert.equal(perform({ ...options, command: 'doctor' }).integrityVerified, true);
});

test('Codex registers a private marketplace and requires installed/enabled evidence', t => {
  const options = fixture(t);
  const mock = host();
  const first = perform({ ...options, runner: mock.runner });
  assert.equal(first.verified, true);
  assert.equal(mock.installed.size, 1);
  const writes = mock.calls.filter(args => args[1] !== 'list').length;
  perform({ ...options, runner: mock.runner });
  assert.equal(mock.calls.filter(args => args[1] !== 'list').length, writes);
  assert.equal(perform({ ...options, command: 'doctor', runner: mock.runner }).verified, true);
});

test('unknown, disabled and uninstalled host responses never claim loading', t => {
  const options = fixture(t);
  for (const response of [{ ok: true }, { installed: [] },
    { installed: [{ name: 'hyperbdr-workflow-plugin', installed: true, enabled: false }] },
    { plugins: [{ name: 'hyperbdr-workflow-plugin', installed: false, enabled: true }] }]) {
    const runner = (_command, args) => ({ status: 0,
      stdout: JSON.stringify(args[1] === 'list' ? response : {}) });
    assert.throws(() => perform({ ...options, runner }), /cannot confirm|did not report/);
    assert.equal(JSON.parse(fs.readFileSync(path.join(options.root, 'installation.json'))).active, null);
    assert.equal(fs.existsSync(path.join(options.root, 'install.lock')), false);
  }
});

test('update verifies new content before detaching prior host; old files remain usable', t => {
  const options = fixture(t);
  const mock = host();
  const first = perform({ ...options, runner: mock.runner });
  changed(options.payload);
  assert.throws(() => perform({ ...options, command: 'update', runner: mock.runner }), /Finish active/);
  const second = perform({ ...options, command: 'update', runner: mock.runner, yes: true });
  assert.notEqual(second.plugin, first.plugin);
  assert.ok(fs.statSync(path.join(first.plugin, 'README.md')).isFile());
  assert.equal(mock.installed.size, 1);
  assert.equal(mock.marketplaces.size, 1);
  const remove = mock.calls.findIndex(args => args[1] === 'remove');
  assert.ok(mock.calls.slice(0, remove).filter(args => args[1] === 'list').length >= 2);
});

test('failed update keeps prior active release; retry completes interrupted registration', t => {
  const options = fixture(t);
  const mock = host();
  const first = perform({ ...options, runner: mock.runner });
  changed(options.payload);
  mock.fail('plugin add');
  assert.throws(() => perform({ ...options, command: 'update', runner: mock.runner, yes: true }), /Codex command failed/);
  const state = JSON.parse(fs.readFileSync(path.join(options.root, 'installation.json')));
  assert.equal(state.active, path.basename(path.dirname(path.dirname(first.plugin))));
  assert.equal(perform({ ...options, command: 'doctor', runner: mock.runner }).pending, true);
  mock.fail('');
  assert.equal(perform({ ...options, command: 'update', runner: mock.runner, yes: true }).installed, true);
  assert.equal(mock.installed.size, 1);
});

test('uninstall requires confirmation, detaches only owned host entries and preserves payload/config', t => {
  const options = fixture(t);
  const mock = host();
  const config = path.join(options.base, 'private-input.env');
  fs.writeFileSync(config, 'DO_NOT_TOUCH=');
  const first = perform({ ...options, runner: mock.runner });
  assert.throws(() => perform({ ...options, command: 'uninstall', runner: mock.runner }), /--yes/);
  mock.installed.add('unrelated');
  const removed = perform({ ...options, command: 'uninstall', runner: mock.runner, yes: true });
  assert.equal(removed.installed, false);
  assert.deepEqual([...mock.installed], ['unrelated']);
  assert.ok(fs.existsSync(first.plugin));
  assert.equal(fs.readFileSync(config, 'utf8'), 'DO_NOT_TOUCH=');
  assert.equal(perform({ ...options, command: 'uninstall', runner: mock.runner, yes: true }).installed, false);
});

test('uninstall resumes after marketplace detach failure', t => {
  const options = fixture(t);
  const mock = host();
  perform({ ...options, runner: mock.runner });
  mock.fail('plugin marketplace remove');
  assert.throws(() => perform({ ...options, command: 'uninstall', runner: mock.runner, yes: true }), /failed/);
  assert.equal(mock.installed.size, 0);
  mock.fail('');
  assert.equal(perform({ ...options, command: 'uninstall', runner: mock.runner, yes: true }).installed, false);
});

test('corrupt package or installed content fails closed without overwriting', t => {
  const options = { ...fixture(t), host: 'directory' };
  const first = perform(options);
  const installedFile = path.join(first.plugin, 'README.md');
  fs.appendFileSync(installedFile, 'local change');
  assert.throws(() => perform(options), /modified/);
  assert.throws(() => perform({ ...options, command: 'doctor' }), /integrity/);
  fs.appendFileSync(path.join(options.payload, 'plugin/README.md'), 'unindexed change');
  assert.throws(() => payloadInfo(options.payload), /integrity/);
});

test('busy locks and corrupt state are retained rather than silently repaired', t => {
  const options = { ...fixture(t), host: 'directory' };
  perform(options);
  const lock = path.join(options.root, 'install.lock');
  fs.writeFileSync(lock, 'owned by another installer');
  assert.throws(() => perform(options), /holds install.lock/);
  assert.equal(fs.readFileSync(lock, 'utf8'), 'owned by another installer');
  fs.unlinkSync(lock);
  const state = path.join(options.root, 'installation.json');
  fs.writeFileSync(state, '{"schema":9}');
  assert.throws(() => perform(options), /Invalid installer state/);
  assert.equal(fs.readFileSync(state, 'utf8'), '{"schema":9}');
});

test('reject relative roots, host changes and state path traversal', t => {
  const options = { ...fixture(t), host: 'directory' };
  assert.throws(() => perform({ ...options, root: './local' }), /absolute/);
  perform(options);
  assert.throws(() => perform({ ...options, host: 'codex' }), /separate installation/);
  const file = path.join(options.root, 'installation.json');
  const state = JSON.parse(fs.readFileSync(file));
  state.releases[0].id = '../../outside';
  fs.writeFileSync(file, JSON.stringify(state));
  assert.throws(() => perform(options), /Invalid release/);
});

test('symlinks are rejected without altering the target', { skip: process.platform === 'win32' }, t => {
  const options = { ...fixture(t), host: 'directory' };
  const outside = path.join(options.base, 'outside');
  fs.mkdirSync(outside);
  fs.symlinkSync(outside, options.root);
  assert.throws(() => perform(options), /symlink/);
  assert.deepEqual(fs.readdirSync(outside), []);
});

test('Windows launch resolves the native exe or known npm JS entry without cmd.exe', t => {
  const { base } = fixture(t);
  const entry = path.join(base, 'node_modules/@openai/codex/bin/codex.js');
  fs.mkdirSync(path.dirname(entry), { recursive: true });
  fs.writeFileSync(entry, '// test fixture');
  const js = hostCommand('win32', { PATH: base });
  assert.equal(js.executable, process.execPath);
  assert.deepEqual(js.prefix, [entry]);
  fs.writeFileSync(path.join(base, 'codex.exe'), '');
  assert.equal(hostCommand('win32', { PATH: base }).executable, path.join(base, 'codex.exe'));
  assert.throws(() => hostCommand('win32', { PATH: path.join(base, 'missing') }), /Cannot find/);
});

test('real Codex install, repeat, update and uninstall in an isolated home',
  { skip: process.env.HYPERBDR_TEST_CODEX !== '1' }, t => {
    const options = fixture(t);
    const home = path.join(options.base, 'user');
    const codexHome = path.join(options.base, 'codex');
    fs.mkdirSync(home);
    fs.mkdirSync(codexHome);
    const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: codexHome };
    const runner = (_command, args, settings) => spawnSync('codex', args, { ...settings, env });
    const first = perform({ ...options, runner });
    assert.equal(first.verified, true);
    assert.equal(perform({ ...options, runner }).unchanged, true);
    changed(options.payload);
    const second = perform({ ...options, command: 'update', runner, yes: true });
    assert.notEqual(second.plugin, first.plugin);
    assert.equal(perform({ ...options, command: 'doctor', runner }).verified, true);
    assert.equal(perform({ ...options, command: 'uninstall', runner, yes: true }).installed, false);
    assert.equal(perform({ ...options, command: 'uninstall', runner, yes: true }).installed, false);
    assert.ok(fs.existsSync(first.plugin));
  });
