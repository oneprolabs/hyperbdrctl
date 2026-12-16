'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createContext, selectedContext, activateContext, contextEnvironment, snapshot,
  listContexts, writeJSON } = require('./product-context');
const { connectionEnvironment, writeConnection } = require('./connection-settings');

const key = 'sl_agent_' + 'a'.repeat(64);
function fixture(t) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'product-context-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const env = { ...process.env, HYPERBDR_WORKFLOW_CONFIG_HOME: home,
    HYPERBDR_WORKFLOW_CONTEXT_ROOT: '', HYPERBDR_WORKFLOW_CONTEXT: '', HYPERBDR_WORKFLOW_SESSION: '',
    HYPERBDR_HOST: '', HYPERBDR_SCENE: '', HYPERBDR_API_KEY: '', HYPERBDR_INSECURE: '' };
  return { home, env };
}
const input = (product = 'hyperbdr', url = 'https://platform.example.test') =>
  ({ name: product + '-test', product, url, apiKey: key });
function verifier(calls = [], overrides = {}) {
  return (cli, args, options) => {
    calls.push({ args, env: options.env });
    const env = options.env;
    if (args.includes('--help')) return { status: 0, stdout: '--scene string --api-key string' };
    const value = args[1] === 'get' ? { host: env.HYPERBDR_HOST, scene: env.HYPERBDR_SCENE,
      insecure: env.HYPERBDR_INSECURE === 'true', debug: false }
      : { status: 'ok' };
    return { status: 0, stdout: JSON.stringify({ ...value, ...overrides }) };
  };
}
const activate = (ctx, env, run = verifier()) =>
  activateContext(ctx.contextFile, process.execPath, env, run);

test('separate product configurations can use the same address without sharing files or activation', t => {
  const { env } = fixture(t);
  const dr = createContext(input(), env);
  const migration = createContext(input('HyperMotion'), env);
  assert.notEqual(dr.configHome, migration.configHome);
  assert.equal(migration.scene, 'migration');
  assert.equal(dr.scene, 'dr');
  assert.equal(selectedContext(env), null);
  assert.throws(() => snapshot(dr.contextFile));
  assert.equal(listContexts(env).length, 2);
  assert.equal(JSON.stringify(listContexts(env)).includes(key), false);
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(dr.contextFile).mode & 0o777, 0o600);
  }
});

test('failed verification leaves previous connection, active pointer and legacy settings unchanged', t => {
  const { home, env } = fixture(t);
  writeConnection({ url: 'https://legacy.example.test', apiKey: key, env });
  const legacy = fs.readFileSync(path.join(home, 'installer-connection.json'));
  const dr = activate(createContext(input(), env), env);
  const pointer = fs.readFileSync(path.join(home, 'active-context.json'));
  const migration = createContext(input('hypermotion', 'https://migration.example.test'), env);
  for (const run of [
    () => ({ status: 1, stdout: 'private-untrusted-error' }),
    verifier([], { status: 'failed' }),
    verifier([], { scene: 'dr' }),
    (cli, args, options) => args[0] === 'host'
      ? { status: 1, stdout: 'permission-denied-private' } : verifier()(cli, args, options),
    () => ({ status: 0, stdout: 'invalid-json-private' }),
    () => { throw new Error('private-transport-error'); },
  ]) {
    assert.throws(() => activate(migration, env, run));
    assert.deepEqual(fs.readFileSync(path.join(home, 'active-context.json')), pointer);
    assert.deepEqual(fs.readFileSync(path.join(home, 'installer-connection.json')), legacy);
    assert.equal(selectedContext(env).id, dr.id);
  }
});

test('explicit scene and endpoint are fixed for all commands; ambient credentials cannot change context', t => {
  const { env } = fixture(t);
  const migration = activate(createContext(input('hypermotion'), env), env);
  const polluted = { ...env, HYPERBDR_HOST: 'https://global.example.test',
    HYPERBDR_SCENE: 'dr', HYPERBDR_USERNAME: 'wrong', HYPERBDR_PASSWORD: 'wrong',
    HYPERBDR_API_KEY: 'wrong', HYPERBDR_INSECURE: 'false' };
  for (const args of [['host', 'list'], ['agent', 'install'], ['cloud-account', 'list'],
    ['license', 'list'], ['host', 'sync'], ['config', 'get']]) {
    const result = connectionEnvironment(args, polluted);
    assert.equal(result.HYPERBDR_SCENE, 'migration');
    assert.equal(result.HYPERBDR_HOST, migration.endpoint);
    assert.equal(result.HYPERBDR_API_KEY, key);
    assert.equal(result.HYPERBDR_PASSWORD, '');
    assert.equal(result.XDG_CONFIG_HOME, migration.configHome);
  }
  for (const args of [['--scene=dr', 'host', 'list'], ['host', 'list', '--scene', 'dr'],
    ['--host=https://other.example.test'], ['--password=private'], ['--debug'],
    ['config', 'set'], ['host', 'boot'], ['host', 'clean'],
    ['--output', 'json', 'host', 'boot'], ['host', '--output', 'json', 'boot']]) {
    assert.throws(() => connectionEnvironment(args, polluted));
  }
  assert.equal(connectionEnvironment(['host', 'boot', '--help'], env).HYPERBDR_SCENE, 'migration');
});

test('password and ApiKey login never fall back or place credentials in verification arguments', t => {
  const { env } = fixture(t);
  const ctx = createContext({ name: 'migration', product: 'hypermotion',
    url: 'https://migration.example.test', username: 'user', password: 'private-password' }, env);
  const calls = [];
  activate(ctx, env, verifier(calls));
  assert.equal(calls[0].env.HYPERBDR_PASSWORD, '');
  assert.equal(calls[1].env.HYPERBDR_PASSWORD, 'private-password');
  assert.equal(calls[1].env.HYPERBDR_API_KEY, '');
  assert.equal(JSON.stringify(calls.map(row => row.args)).includes('private-password'), false);
  assert.equal(JSON.stringify(listContexts(env)).includes('private-password'), false);
  assert.throws(() => createContext({ ...input(), username: 'user', password: 'private' }, env));
});

test('known credentials can be explicitly reused for the same address but never a different target', t => {
  const { env } = fixture(t);
  writeConnection({ url: 'https://platform.example.test', apiKey: key, insecure: false, env });
  const fromInstaller = createContext({ name: 'saved', product: 'hyperbdr',
    url: 'https://platform.example.test', credentialsFrom: 'installer' }, env);
  assert.equal(fromInstaller.insecure, false);
  const original = activate(fromInstaller, env);
  const migration = createContext({ name: 'migration', product: 'hypermotion',
    url: original.endpoint, credentialsFrom: original.contextFile }, env);
  activate(migration, env);
  assert.equal(connectionEnvironment([], env).HYPERBDR_API_KEY, key);
  assert.throws(() => createContext({ name: 'wrong', product: 'hypermotion',
    url: 'https://other.example.test', credentialsFrom: original.contextFile }, env));
  assert.throws(() => createContext({ name: 'wrong', product: 'hypermotion',
    url: 'https://other.example.test', credentialsFrom: 'installer' }, env));
});

test('explicit task pin and workflow session preserve original scene after active switch', t => {
  const { home, env } = fixture(t);
  const dr = activate(createContext(input(), env), env);
  const session = path.join(home, 'session.json');
  const { connectionVerified, ...pin } = dr;
  writeJSON(session, { schema: 1, executionContext: pin });
  activate(createContext(input('hypermotion'), env), env);
  assert.equal(connectionEnvironment([], env).HYPERBDR_SCENE, 'migration');
  const pinned = connectionEnvironment([], { ...env, HYPERBDR_WORKFLOW_SESSION: session });
  assert.equal(pinned.HYPERBDR_SCENE, 'dr');
  assert.equal(pinned.HYPERBDR_WORKFLOW_CONTEXT, dr.contextFile);
  const explicit = connectionEnvironment([], { ...env, HYPERBDR_WORKFLOW_CONTEXT: dr.contextFile });
  assert.equal(explicit.HYPERBDR_SCENE, 'dr');
  assert.throws(() => connectionEnvironment([], { ...env, HYPERBDR_WORKFLOW_SESSION: session,
    HYPERBDR_WORKFLOW_CONTEXT: selectedContext(env).contextFile }));
  fs.unlinkSync(dr.contextFile);
  assert.throws(() => connectionEnvironment([], { ...env, HYPERBDR_WORKFLOW_SESSION: session }));
});

test('held activation locks and malformed/symlinked state cannot replace the active context', t => {
  const { home, env } = fixture(t);
  const dr = activate(createContext(input(), env), env);
  const other = createContext(input('hypermotion'), env);
  fs.writeFileSync(path.join(home, 'active-context.lock'), 'held', { mode: 0o600 });
  assert.throws(() => activate(other, env));
  assert.equal(selectedContext(env).id, dr.id);
  assert.equal(fs.readFileSync(path.join(home, 'active-context.lock'), 'utf8'), 'held');
  if (process.platform !== 'win32') {
    const linked = path.join(home, 'linked.json');
    fs.symlinkSync(dr.contextFile, linked);
    assert.throws(() => snapshot(linked));
  }
});

test('native process verification receives scene through environment and only returns sanitized context', t => {
  const { home, env } = fixture(t);
  const script = path.join(home, 'fake-cli.js');
  fs.writeFileSync(script, `
const args = process.argv.slice(2);
if(args.includes('--help')) console.log('--scene string --api-key string');
else if(args[1] === 'get') console.log(JSON.stringify({
  host:process.env.HYPERBDR_HOST, scene:process.env.HYPERBDR_SCENE,
  insecure:process.env.HYPERBDR_INSECURE === 'true', debug:false
}));
else console.log(JSON.stringify({status:process.env.HYPERBDR_API_KEY ? 'ok' : 'failed'}));
`);
  const run = (cli, args, options) => spawnSync(process.execPath, [script, ...args], options);
  const ctx = activate(createContext(input('hypermotion'), env), env, run);
  assert.equal(ctx.connectionVerified, true);
  assert.equal(ctx.scene, 'migration');
  assert.equal(JSON.stringify(ctx).includes(key), false);
  const result = spawnSync(process.execPath, [path.join(__dirname, 'product-context.js'), 'resolve'],
    { env, encoding: 'utf8', timeout: 30000 });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).id, ctx.id);
  assert.equal((result.stdout + result.stderr).includes(key), false);
  const initialized = spawnSync(process.execPath, [
    path.join(__dirname, 'workflow-state.js'), 'init', path.join(home, 'new-session.json'),
  ], { env, encoding: 'utf8', timeout: 30000 });
  assert.equal(initialized.status, 0, initialized.stderr);
  const state = JSON.parse(initialized.stdout);
  assert.equal(state.executionContext.id, ctx.id);
  assert.equal(state.fields.product.value, 'hypermotion');
  assert.equal(state.fields.environmentUrl.value, ctx.endpoint);
});

test('Bash wrapper uses the active context and honors original session after switching', { skip: process.platform === 'win32' }, t => {
  const { home, env } = fixture(t);
  const dr = activate(createContext(input(), env), env);
  const { connectionVerified, ...pin } = dr;
  const session = path.join(home, 'session.json');
  writeJSON(session, { schema: 1, executionContext: pin });
  activate(createContext(input('hypermotion'), env), env);
  const fake = path.join(home, 'fake-cli');
  fs.writeFileSync(fake, '#!/usr/bin/env node\n' +
    'if(process.argv.includes("--help")) console.log("--api-key string --scene string");\n' +
    'else console.log(JSON.stringify({scene:process.env.HYPERBDR_SCENE,host:process.env.HYPERBDR_HOST,' +
    'keyMatches:process.env.HYPERBDR_API_KEY === ' + JSON.stringify(key) + '}));\n', { mode: 0o700 });
  const wrapper = path.resolve(__dirname, '../skills/hyperbdr-workflow/scripts/hyperbdrctl');
  for (const [sessionFile, expected] of [['', 'migration'], [session, 'dr']]) {
    const result = spawnSync('bash', [wrapper, 'host', 'list'], {
      env: { ...env, HYPERBDR_WORKFLOW_CLI: fake, HYPERBDR_WORKFLOW_SESSION: sessionFile,
        HYPERBDR_NPM_UPDATE_CHECK: 'false', HYPERBDR_HOST: 'https://unrelated.example.test' },
      encoding: 'utf8', timeout: 30000,
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).scene, expected);
    assert.equal(JSON.parse(result.stdout).keyMatches, true);
    assert.equal((result.stdout + result.stderr).includes(key), false);
  }
});

test('native PowerShell wrapper binds scene and isolated Go paths without cmd.exe', { skip: process.platform !== 'win32' }, t => {
  const { home, env } = fixture(t);
  const ctx = activate(createContext(input('hypermotion'), env), env);
  fs.writeFileSync(path.join(home, 'config'), 'console.log("--api-key string --scene string");\n');
  fs.writeFileSync(path.join(home, 'host'),
    'console.log(JSON.stringify({scene:process.env.HYPERBDR_SCENE,' +
    'app:process.env.APPDATA,cache:process.env.LOCALAPPDATA}));\n');
  const wrapper = path.resolve(__dirname, '../skills/hyperbdr-workflow/scripts/hyperbdrctl.ps1');
  const result = spawnSync('pwsh', ['-NoProfile', '-File', wrapper, 'host', 'list'], {
    cwd: home, env: { ...env, HYPERBDR_WORKFLOW_CLI: process.execPath },
    encoding: 'utf8', timeout: 30000,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    scene: 'migration', app: ctx.configHome, cache: path.join(ctx.configHome, 'cache'),
  });
});
