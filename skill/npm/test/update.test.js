'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const installer = require('../lib/installer');
const updater = require('../payload/plugin/scripts/npm-update');
const version = require('../package.json').version;

function setup(t, latestVersion = '99.0.0') {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-updater-command-')));
  const destination = path.join(root, 'install');
  const queries = [];
  const output = [];
  const errors = [];
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  t.mock.method(updater, 'checkUpdate', async options => {
    queries.push(options);
    return { currentVersion: version, latestVersion,
      status: updater.compareLatest(version, latestVersion),
      upgradeCommand: updater.upgradeCommand(latestVersion) };
  });
  t.mock.method(console, 'log', message => output.push(message));
  t.mock.method(console, 'error', message => errors.push(message));
  return { root, destination, queries, output, errors };
}

test('check-update force queries metadata but never creates an installation', async t => {
  const options = setup(t);
  await installer.main(['check-update', '--force', '--host', 'directory',
    '--home', options.destination, '--json']);
  assert.equal(options.queries[0].force, true);
  assert.equal(JSON.parse(options.output[0]).status, 'update-available');
  assert.equal(fs.existsSync(options.destination), false);
});

test('check-update normally allows cached metadata', async t => {
  const options = setup(t);
  await installer.main(['check-update', '--host', 'directory', '--json']);
  assert.equal(options.queries[0].force, false);
});

test('older update refuses before client writes and supplies an exact-version command', async t => {
  const options = setup(t);
  await assert.rejects(installer.main(['update', '--host', 'directory',
    '--home', options.destination, '--yes']), /No clients changed.*@99\.0\.0 update --yes/);
  assert.equal(fs.existsSync(options.destination), false);
  assert.equal(options.queries[0].force, true);
});

test('offline install continues with unknown latest, then doctor reports installed version truthfully', async t => {
  const options = setup(t, null);
  await installer.main(['install', '--host', 'directory', '--home', options.destination, '--json']);
  const installed = JSON.parse(options.output[0]);
  assert.equal(installed.installed, true);
  assert.equal(installed.update.status, 'unknown');
  assert.match(options.errors[0], /not claiming it is up to date/);
  await installer.main(['doctor', '--host', 'directory', '--home', options.destination, '--json']);
  const doctor = JSON.parse(options.output[1]);
  assert.equal(doctor.version, version);
  assert.equal(doctor.installerVersion, version);
  assert.equal(doctor.versions[0].installedVersion, version);
  assert.equal(doctor.versions[0].status, 'unknown');
});

test('current installer update preserves private configuration, workflow pins and retained payloads', async t => {
  const options = setup(t, version);
  const env = { ...process.env, HYPERBDR_WORKFLOW_CONFIG_HOME: path.join(options.root, 'private') };
  const settings = require('../payload/plugin/scripts/connection-settings');
  settings.writeConnection({ url: 'https://example.test', apiKey: `sl_agent_${'a'.repeat(64)}`, env });
  const file = settings.settingsFile(env);
  const original = fs.readFileSync(file);
  const pin = path.join(options.root, 'workflow.lock');
  fs.writeFileSync(pin, 'native-cli-version-pinned');
  await installer.main(['install', '--host', 'directory', '--home', options.destination, '--json']);
  const first = JSON.parse(options.output[0]);
  await installer.main(['update', '--host', 'directory', '--home', options.destination, '--yes', '--json']);
  const result = JSON.parse(options.output[1]);
  assert.equal(result.unchanged, true);
  assert.equal(fs.existsSync(first.plugin), true);
  assert.deepEqual(fs.readFileSync(file), original);
  assert.equal(fs.readFileSync(pin, 'utf8'), 'native-cli-version-pinned');
  assert.doesNotMatch(options.output.join(''), /sl_agent_/);
});

test('uninstall makes no registry request', async t => {
  const options = setup(t);
  await installer.main(['uninstall', '--host', 'directory', '--home', options.destination, '--yes', '--json']);
  assert.equal(options.queries.length, 0);
});

test('force and connection flags are rejected for inappropriate commands before registry queries', async t => {
  const options = setup(t);
  await assert.rejects(installer.main(['doctor', '--force']), /--force requires/);
  await assert.rejects(installer.main(['check-update', '--url', 'https://example.test']), /Connection options require/);
  assert.equal(options.queries.length, 0);
});

test('disabled check-update emits parseable JSON without credentials or installation side effects', t => {
  const options = setup(t);
  const cli = path.resolve(__dirname, '../bin/hyperbdr-workflow.js');
  const result = spawnSync(process.execPath,
    [cli, 'check-update', '--force', '--host', 'directory', '--json',
      '--home', options.destination], {
      encoding: 'utf8', shell: false, timeout: 5000,
      env: { ...process.env, HYPERBDR_UPDATE_CHECK: '0', HYPERBDR_API_KEY: 'do-not-print-this-key' },
    });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).status, 'unknown');
  assert.equal(JSON.parse(result.stdout).disabled, true);
  assert.doesNotMatch(result.stdout + result.stderr, /do-not-print-this-key/);
  assert.equal(fs.existsSync(options.destination), false);
});

test('check-update reads the installed manifest instead of assuming installer version, without host calls or lock writes', async t => {
  const options = setup(t);
  const payload = path.join(options.root, 'payload');
  fs.cpSync(path.resolve(__dirname, '../payload'), payload, { recursive: true });
  const sourceManifest = path.join(payload, 'plugin/.codex-plugin/plugin.json');
  const manifest = JSON.parse(fs.readFileSync(sourceManifest));
  manifest.version = '0.1.1';
  fs.writeFileSync(sourceManifest, JSON.stringify(manifest));
  fs.writeFileSync(path.join(payload, 'integrity.json'),
    JSON.stringify(installer.inventory(path.join(payload, 'plugin'))));
  const installed = installer.perform({ root: options.destination, host: 'directory', payload });
  const stateFile = path.join(options.destination, 'installation.json');
  const manifestFile = path.join(installed.plugin, '.codex-plugin/plugin.json');
  const before = fs.readFileSync(stateFile);
  await installer.main(['check-update', '--host', 'directory', '--home', options.destination, '--json']);
  const result = JSON.parse(options.output[0]);
  assert.equal(result.installerVersion, version);
  assert.equal(result.versions[0].installedVersion, '0.1.1');
  assert.equal(result.versions[0].status, 'update-available');
  assert.deepEqual(fs.readFileSync(stateFile), before);
  assert.equal(fs.existsSync(path.join(options.destination, 'install.lock')), false);
  fs.appendFileSync(manifestFile, 'corrupted');
  const corrupted = installer.inspectInstalled({ root: options.destination, host: 'directory' });
  assert.equal(corrupted[0].version, null);
  assert.match(corrupted[0].error, /Cannot verify/);
});
