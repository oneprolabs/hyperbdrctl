'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { writeConnection, readConnection, connectionEnvironment, settingsFile } = require('./connection-settings');
const { createSession, transition } = require('./workflow-state');
const { CLI_DEFECT_MESSAGE } = require('./failure-diagnostics');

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
  assert.equal(connectionEnvironment([], { ...env, HYPERBDR_INSECURE: 'false' }).HYPERBDR_INSECURE, 'true');
});

test('saved credentials and policy override unrelated ambient authentication without mutating it', t => {
  const { env } = fixture(t);
  writeConnection({ url: 'https://bdr.example.test', apiKey: key, insecure: false, env });
  const ambient = { ...env, HYPERBDR_API_KEY: 'unrelated-key', HYPERBDR_USERNAME: 'other-user',
    HYPERBDR_PASSWORD: 'other-password', HYPERBDR_INSECURE: 'true', HYPERBDR_DEBUG: 'true' };
  const effective = connectionEnvironment(['host', 'list'], ambient);
  assert.equal(effective.HYPERBDR_API_KEY, key);
  assert.equal(effective.HYPERBDR_USERNAME, '');
  assert.equal(effective.HYPERBDR_PASSWORD, '');
  assert.equal(effective.HYPERBDR_INSECURE, 'false');
  assert.equal(effective.HYPERBDR_DEBUG, 'false');
  assert.equal(ambient.HYPERBDR_API_KEY, 'unrelated-key');
  for (const flag of ['--api-key', '--clear-api-key', '--insecure', '--debug', '--show-secret']) {
    assert.throws(() => connectionEnvironment([flag], env), /cannot be overridden/);
    assert.throws(() => connectionEnvironment([`${flag}=secret`], env), /cannot be overridden/);
  }
  // Cloud account credentials are not platform authentication flags.
  assert.doesNotThrow(() => connectionEnvironment(
    ['cloud-account', 'create', '--username', 'cloud-user', '--password', 'cloud-password'], env));
});

test('legacy presets without an ApiKey preserve explicitly configured password authentication', t => {
  const { env } = fixture(t);
  writeConnection({ url: 'https://bdr.example.test', env });
  const effective = connectionEnvironment(['host', 'list'], {
    ...env, HYPERBDR_USERNAME: 'operator', HYPERBDR_PASSWORD: 'private-password',
  });
  assert.equal(effective.HYPERBDR_USERNAME, 'operator');
  assert.equal(effective.HYPERBDR_PASSWORD, 'private-password');
});

test('wrapper failures identify safe local stages without printing input or secret values', t => {
  const { home, env } = fixture(t);
  const script = path.join(__dirname, 'connection-settings.js');
  const run = args => spawnSync(process.execPath, [script, ...args], {
    env, encoding: 'utf8', timeout: 30000,
  });
  const badPath = run(['relative-secret']);
  assert.equal(badPath.status, 1);
  assert.match(badPath.stderr, /\[CLI_PATH\]/);
  assert.doesNotMatch(badPath.stderr, /relative-secret/);
  writeConnection({ url: 'https://bdr.example.test', apiKey: key, env });
  const invalidTarget = run([process.execPath, '--host=https://user:private-password@other.test']);
  assert.equal(invalidTarget.status, 1);
  assert.match(invalidTarget.stderr, /\[CONNECTION_CONTEXT\]/);
  assert.doesNotMatch(invalidTarget.stderr, /private-password/);
  const missing = run([path.join(home, 'missing-cli'), 'host', 'list']);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /\[API_KEY_CAPABILITY\]/);
  assert.equal(missing.stderr.includes(key), false);
  writeConnection({ url: 'https://bdr.example.test', env: {
    ...env, HYPERBDR_WORKFLOW_CONFIG_HOME: path.join(home, 'password-context'),
  } });
  const start = spawnSync(process.execPath, [script, path.join(home, 'missing-cli')], {
    env: { ...env, HYPERBDR_WORKFLOW_CONFIG_HOME: path.join(home, 'password-context') },
    encoding: 'utf8', timeout: 30000,
  });
  assert.equal(start.status, 1);
  assert.match(start.stderr, /\[CLI_START\]/);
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
    ',passwordSet:Boolean(process.env.HYPERBDR_PASSWORD),debug:process.env.HYPERBDR_DEBUG' +
    ',host:process.env.HYPERBDR_HOST,tls:process.env.HYPERBDR_INSECURE,args:process.argv.slice(2)}));\n', { mode: 0o700 });
  const wrapper = path.resolve(__dirname, '../skills/hyperbdr-workflow/scripts/hyperbdrctl');
  const result = spawnSync('bash', [wrapper, 'host', 'list'], {
    env: { ...env, HYPERBDR_WORKFLOW_CLI: fake, HYPERBDR_API_KEY: 'unrelated-key',
      HYPERBDR_PASSWORD: 'unrelated-password', HYPERBDR_DEBUG: 'true' },
    encoding: 'utf8', timeout: 30000,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal((result.stdout + result.stderr).includes(key), false);
  assert.deepEqual(JSON.parse(result.stdout), { keyMatches: true, passwordSet: false, debug: 'false',
    host: 'https://bdr.example.test',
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
  assert.match(result.stderr, /\[API_KEY_CAPABILITY\]/);
  assert.equal((result.stdout + result.stderr).includes(key), false);
  const calls = fs.readFileSync(record, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(calls, [{ args: ['config', 'set', '--help'], keySet: false }]);
});

test('wrapper timing is opt-in, preserves output and exit codes, and never replays the CLI', t => {
  const { home, env } = fixture(t);
  const calls = path.join(home, 'timing-calls');
  const code = `require('node:fs').appendFileSync(${JSON.stringify(calls)}, 'called\\n');` +
    `console.log('{"status":"ok"}');process.exit(Number(process.env.TEST_EXIT));`;
  const run = (timing, exit) => spawnSync(process.execPath,
    [path.join(__dirname, 'connection-settings.js'), process.execPath, '-e', code, '--', '--help'], {
      env: { ...env, HYPERBDR_WORKFLOW_TIMING: timing, TEST_EXIT: String(exit) },
      encoding: 'utf8', timeout: 30000,
    });
  for (const [timing, exit] of [['0', 0], ['1', 0], ['1', 7]]) {
    const result = run(timing, exit);
    assert.equal(result.status, exit, result.stderr);
    assert.equal(result.stdout, '{"status":"ok"}\n');
    const lines = result.stderr.split(/\r?\n/).filter(line => line.startsWith('WORKFLOW_TIMING'));
    if (timing === '0') assert.deepEqual(lines, []);
    else {
      for (const line of lines) {
        assert.match(line, /^WORKFLOW_TIMING stage=[a-z-]+ status=(success|failed) elapsed_ms=\d+$/);
        assert.equal(line.includes(home), false);
      }
      assert.equal(lines.filter(line => line.includes('stage=cli-execution ')).length, 1);
      assert.match(lines.find(line => line.includes('stage=cli-execution ')),
        new RegExp(`status=${exit ? 'failed' : 'success'} `));
      assert.match(lines.at(-1), new RegExp(`stage=wrapper-total status=${exit ? 'failed' : 'success'} `));
    }
  }
  assert.equal(fs.readFileSync(calls, 'utf8'), 'called\n'.repeat(3));
});

test('timing records failed context without exposing credentials or launching CLI', t => {
  const { env } = fixture(t);
  writeConnection({ url: 'https://bdr.example.test', apiKey: key, env });
  const result = spawnSync(process.execPath,
    [path.join(__dirname, 'connection-settings.js'), process.execPath, '--debug'], {
      env: { ...env, HYPERBDR_WORKFLOW_TIMING: '1' }, encoding: 'utf8', timeout: 30000,
    });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /stage=connection-context status=failed elapsed_ms=\d+/);
  assert.match(result.stderr, /stage=wrapper-total status=failed elapsed_ms=\d+/);
  assert.doesNotMatch(result.stderr, /stage=cli-execution /);
  assert.equal((result.stdout + result.stderr).includes(key), false);
  assert.doesNotMatch(result.stderr, /bdr\.example\.test/);
  assert.match(result.stderr, /\[CONNECTION_CONTEXT\]/);
});

test('timing distinguishes a zero-exit child from a backend rejection', t => {
  const { env } = fixture(t);
  const output = '{"success":false,"error":{}}';
  const result = spawnSync(process.execPath,
    [path.join(__dirname, 'connection-settings.js'), process.execPath,
      '-e', `console.log(${JSON.stringify(output)})`, '--', '--help'], {
      env: { ...env, HYPERBDR_WORKFLOW_TIMING: '1' }, encoding: 'utf8', timeout: 30000,
    });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, output + '\n');
  assert.match(result.stderr, /stage=cli-execution status=success /);
  assert.match(result.stderr, /stage=wrapper-total status=failed /);
  assert.match(result.stderr, /\[DIAGNOSTIC\]/);
});

test('known CLI defect exits with a fixed message and never stores raw output in discovery cache', {
  skip: process.platform === 'win32',
}, t => {
  const { home, env } = fixture(t);
  const cli = path.join(home, 'defect-cli');
  const session = path.join(home, 'session.json');
  const lock = path.join(home, 'cli-lock.json');
  const raw = `boot-loader-image-id: no candidates available ${key}`;
  fs.writeFileSync(cli, '#!/usr/bin/env node\n' +
    'const args=process.argv.slice(2);\n' +
    'if(args.join("===")==="config===set===--help"){console.log("--api-key string");process.exit(0);}\n' +
    `console.error(${JSON.stringify(`private-value ${raw}`)});process.exit(1);\n`, { mode: 0o700 });
  let state = createSession();
  const apply = event => { state = transition(state, { ...event, expectedSequence: state.sequence }); };
  for (const [name, value] of Object.entries({
    product: 'hyperbdr', environmentUrl: 'https://bdr.example.test',
  })) apply({ type: 'field', name, value, origin: 'discovery', status: 'verified', evidenceRef: 'fixture' });
  apply({ type: 'bind', cliDigest: crypto.createHash('sha256').update(fs.readFileSync(cli)).digest('hex'),
    lockRef: lock });
  fs.writeFileSync(session, JSON.stringify(state), { mode: 0o600 });
  writeConnection({ url: 'https://bdr.example.test', apiKey: key, env });
  const result = spawnSync(process.execPath, [path.join(__dirname, 'connection-settings.js'), cli,
    'cloud-resource', 'fetch', '--cloud-account-id', 'account-one', '--fetch-res', 'images', '-o', 'json'], {
    env: { ...env, HYPERBDR_WORKFLOW_CONFIG_HOME: home, HYPERBDR_WORKFLOW_SESSION: session,
      HYPERBDR_WORKFLOW_CLI_LOCK: lock, HYPERBDR_HOST: 'https://bdr.example.test',
      HYPERBDR_SCENE: 'dr', HYPERBDR_API_KEY: key, HYPERBDR_UPDATE_CHECK: '0' },
    encoding: 'utf8', timeout: 30000,
  });
  assert.equal(result.status, 1);
  assert.equal(result.stderr.includes(CLI_DEFECT_MESSAGE), true);
  for (const privateText of ['no candidates available', 'private-value', key]) {
    assert.equal((result.stdout + result.stderr).includes(privateText), false);
  }
  const cache = JSON.parse(fs.readFileSync(`${session}.discovery-cache.json`, 'utf8'));
  assert.equal(cache.entries.some(entry => Object.hasOwn(entry, 'result')), false);
  const serialized = JSON.stringify(cache);
  assert.equal(serialized.includes('no candidates available'), false);
  assert.equal(serialized.includes('private-value'), false);
});
