'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { writeConnection, readConnection, connectionEnvironment, settingsFile } = require('./connection-settings');

const key = 'sl_agent_' + 'a'.repeat(64);
function fixture(t) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-connection-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return { home, env: { ...process.env, HYPERBDR_WORKFLOW_CONFIG_HOME: home,
    HYPERBDR_HOST: '', HYPERBDR_API_KEY: '', HYPERBDR_INSECURE: '' } };
}

test('connection settings default to insecure, remain private and never return the ApiKey', t => {
  const { env } = fixture(t);
  const summary = writeConnection({ url: 'https://bdr.example.test:10443/', apiKey: key, env });
  assert.equal(summary.insecure, true);
  assert.equal(summary.connectionVerified, false);
  assert.equal(JSON.stringify(summary).includes(key), false);
  assert.equal(readConnection(env).apiKey, key);
  if (process.platform !== 'win32') assert.equal(fs.statSync(summary.file).mode & 0o777, 0o600);
  assert.equal(writeConnection({ insecure: false, env }).insecure, false);
  assert.equal(writeConnection({ url: 'https://bdr.example.test:10443', env }).insecure, false);
  assert.equal(readConnection(env).apiKey, key);
});

test('target switches never reuse a saved ApiKey and invalid values never replace settings', t => {
  const { env } = fixture(t);
  writeConnection({ url: 'https://bdr.example.test', apiKey: key, env });
  const before = fs.readFileSync(settingsFile(env));
  assert.throws(() => writeConnection({ url: 'https://other.example.test', env }), /new ApiKey/);
  for (const url of ['file:///tmp/test', 'https://user:secret@example.test', 'https://example.test/?token=secret',
    'https://example.test/#secret', 'https://example.test/private-path', 'bad-secret']) {
    assert.throws(() => writeConnection({ url, apiKey: key, env }));
    assert.deepEqual(fs.readFileSync(settingsFile(env)), before);
  }
  assert.throws(() => writeConnection({ apiKey: 'private-invalid-key', env }), error => {
    assert.equal(error.message.includes('private-invalid-key'), false);
    return true;
  });
  assert.deepEqual(fs.readFileSync(settingsFile(env)), before);
  for (const apiKey of [key + '\n', [key], { toString: () => key }]) {
    assert.throws(() => writeConnection({ apiKey, env }));
    assert.deepEqual(fs.readFileSync(settingsFile(env)), before);
  }
});

test('runtime injects credentials only into the child environment for the same target', t => {
  const { env } = fixture(t);
  writeConnection({ url: 'https://bdr.example.test', apiKey: key, env });
  const effective = connectionEnvironment(['host', 'list'], env);
  assert.equal(effective.HYPERBDR_API_KEY, key);
  assert.equal(effective.HYPERBDR_HOST, 'https://bdr.example.test');
  assert.equal(effective.HYPERBDR_INSECURE, 'true');
  assert.equal(env.HYPERBDR_API_KEY, '');
  assert.throws(() => connectionEnvironment(['--host', 'https://other.example.test'], env), /differs/);
  assert.throws(() => connectionEnvironment(['--host=https://other.example.test'], env), /differs/);
  assert.throws(() => connectionEnvironment([], { ...env, HYPERBDR_HOST: 'https://other.example.test' }), /differs/);
  assert.equal(connectionEnvironment([], { ...env, HYPERBDR_INSECURE: 'false' }).HYPERBDR_INSECURE, 'false');
});

test('invalid private JSON is not printed and hardlinked settings are refused', t => {
  const { home, env } = fixture(t);
  const file = settingsFile(env);
  fs.writeFileSync(file, '{"apiKey":"private-broken-json', { mode: 0o600 });
  assert.throws(() => readConnection(env), error => !error.message.includes('private-broken-json'));
  fs.unlinkSync(file);
  const other = path.join(home, 'other');
  fs.writeFileSync(other, 'private', { mode: 0o600 });
  fs.linkSync(other, file);
  assert.throws(() => readConnection(env), /regular file/);
});

test('symlink connection paths and broad POSIX permissions are refused', { skip: process.platform === 'win32' }, t => {
  const { home, env } = fixture(t);
  const other = path.join(home, 'other');
  const file = settingsFile(env);
  fs.writeFileSync(other, 'unchanged');
  fs.symlinkSync(other, file);
  assert.throws(() => writeConnection({ url: 'https://bdr.example.test', env }), /symlink/);
  assert.equal(fs.readFileSync(other, 'utf8'), 'unchanged');
  fs.unlinkSync(file);
  fs.writeFileSync(file, '{}', { mode: 0o644 });
  assert.throws(() => readConnection(env), /owner-only/);
});

test('POSIX workflow wrapper consumes saved settings without exposing credentials in argv', { skip: process.platform === 'win32' }, t => {
  const { home, env } = fixture(t);
  writeConnection({ url: 'https://bdr.example.test', apiKey: key, insecure: false, env });
  const fake = path.join(home, 'fake-cli');
  fs.writeFileSync(fake, '#!/usr/bin/env node\n' +
    'if(process.argv.slice(2).join(" ")==="config set --help"){console.log("--api-key string");process.exit(0);}\n' +
    'console.log(JSON.stringify({keyMatches:process.env.HYPERBDR_API_KEY === ' + JSON.stringify(key) +
    ',host:process.env.HYPERBDR_HOST,tls:process.env.HYPERBDR_INSECURE,args:process.argv.slice(2)}));\n', { mode: 0o700 });
  const wrapper = path.resolve(__dirname, '../skills/hyperbdr-workflow/scripts/hyperbdrctl');
  const result = spawnSync('bash', [wrapper, 'host', 'list'], {
    env: { ...env, HYPERBDR_WORKFLOW_CLI: fake }, encoding: 'utf8', timeout: 30000,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal((result.stdout + result.stderr).includes(key), false);
  assert.deepEqual(JSON.parse(result.stdout), { keyMatches: true, host: 'https://bdr.example.test',
    tls: 'false', args: ['host', 'list'] });
});

test('unsupported CLI stops before a business command and without receiving the saved key', { skip: process.platform === 'win32' }, t => {
  const { home, env } = fixture(t);
  writeConnection({ url: 'https://bdr.example.test', apiKey: key, env });
  const fake = path.join(home, 'old-cli');
  const record = path.join(home, 'calls');
  fs.writeFileSync(fake, '#!/usr/bin/env node\n' +
    'require("node:fs").appendFileSync(' + JSON.stringify(record) +
    ',JSON.stringify({args:process.argv.slice(2),keySet:Boolean(process.env.HYPERBDR_API_KEY)})+"\\n");\n' +
    'console.log("Usage: old-cli");\n', { mode: 0o700 });
  const result = spawnSync(process.execPath, [path.join(__dirname, 'connection-settings.js'), fake, 'host', 'list'], {
    env, encoding: 'utf8', timeout: 30000,
  });
  assert.equal(result.status, 1);
  assert.equal((result.stdout + result.stderr).includes(key), false);
  const calls = fs.readFileSync(record, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(calls, [{ args: ['config', 'set', '--help'], keySet: false }]);
});
