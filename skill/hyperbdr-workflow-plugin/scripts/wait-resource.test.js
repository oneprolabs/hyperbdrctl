'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  validateOptions, buildArgv, normalizeStatus, normalizeResult, normalizeRows,
  parseWaitOutput, aggregateExitCode, formatProgress, observeWait,
} = require('./wait-resource');
const { writeConnection } = require('./connection-settings');
const { commandPolicy } = require('./command-policy');

const id = 'resource-fixture';
const connectionKey = 'sl_agent_' + 'a'.repeat(64);
const options = (extra = {}) => validateOptions({
  resource: 'host', id, operation: 'sync',
  'timeout-seconds': '120', 'interval-seconds': '15', ...extra,
});
const row = (extra = {}) => ({
  id, operation: 'sync', result: 'success', status: 'available',
  display_status: 'Available', task_id: 'task-fixture', elapsed_seconds: 12,
  error: 'private-fixture', ...extra,
});

function fakeChild({ stdout = '', code = 0, delay = 0, onKill } = {}) {
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.kills = [];
  child.kill = signal => {
    child.kills.push(signal);
    if (onKill) onKill(child, signal);
    else process.nextTick(() => child.emit('close', null, signal));
    return true;
  };
  const finish = () => {
    if (stdout) child.stdout.write(stdout);
    child.stdout.end();
    process.nextTick(() => child.emit('close', code, null));
  };
  if (delay) setTimeout(finish, delay);
  else process.nextTick(finish);
  return child;
}

test('validated wait options build exact argv for all supported resources', () => {
  assert.deepEqual(buildArgv(options()), [
    'host', 'wait', '--id', id, '--operation', 'sync',
    '--interval-seconds', '15', '--timeout-seconds', '120', '-o', 'json',
  ]);
  assert.deepEqual(buildArgv(validateOptions({
    resource: 'cloud-sync-gateway', id,
    'timeout-seconds': '1800', 'interval-seconds': '30',
  })), [
    'cloud-sync-gateway', 'wait', '--id', id,
    '--interval-seconds', '30', '--timeout-seconds', '1800', '-o', 'json',
  ]);
  assert.deepEqual(buildArgv(validateOptions({
    resource: 'oss', id, 'timeout-seconds': '1800', 'interval-seconds': '30',
  })), [
    'oss', 'wait', '--id', id,
    '--interval-seconds', '30', '--timeout-seconds', '1800', '-o', 'json',
  ]);
  assert.deepEqual(buildArgv(validateOptions({
    resource: 'transition-host', id, 'storage-type': 'block',
    'timeout-seconds': '1800', 'interval-seconds': '30',
  })), [
    'transition-host', 'wait', '--id', id, '--storage-type', 'block',
    '--interval-seconds', '30', '--timeout-seconds', '1800', '-o', 'json',
  ]);
});

test('host accepts at most 50 unique IDs in requested order and never adds include-steps', () => {
  const ids = Array.from({ length: 50 }, (_, index) => `host-${index}`);
  const parsed = options({ id: undefined, ids: ids.join(',') });
  const argv = buildArgv(parsed);
  assert.deepEqual(argv.slice(0, 4), ['host', 'wait', '--ids', ids.join(',')]);
  assert.equal(argv.includes('--include-steps'), false);
  for (const values of [
    { id: undefined, ids: '' },
    { id: undefined, ids: Array.from({ length: 51 }, (_, index) => `host-${index}`).join(',') },
    { id: undefined, ids: 'host-1,host-1' },
    { id: '../foreign' },
    { id: '--foreign' },
    { id, operation: 'create' },
    { id, 'storage-type': 'block' },
    { id, 'timeout-seconds': '0' },
    { id, 'timeout-seconds': '3601' },
    { id, 'interval-seconds': '61' },
  ]) assert.throws(() => validateOptions({
    resource: 'host', operation: 'sync',
    'timeout-seconds': '120', 'interval-seconds': '15', ...values,
  }));
  assert.throws(() => validateOptions({
    resource: 'transition-host', id, 'timeout-seconds': '120', 'interval-seconds': '15',
  }));
  assert.throws(() => validateOptions({
    resource: 'oss', id: undefined, ids: 'one,two',
    'timeout-seconds': '120', 'interval-seconds': '15',
  }));
});

test('host wait for stop-sync stays read-only and never requests task steps', () => {
  const argv = buildArgv(options({ operation: 'stop-sync' }));
  assert.deepEqual(argv, [
    'host', 'wait', '--id', id, '--operation', 'stop-sync',
    '--interval-seconds', '15', '--timeout-seconds', '120', '-o', 'json',
  ]);
  assert.equal(argv.includes('--include-steps'), false);
  assert.equal(commandPolicy(argv).kind, 'read');
  assert.equal(commandPolicy(argv).route, 'host wait');
});

test('status and result normalization preserve only recognized values', () => {
  assert.equal(normalizeStatus(' Available '), 'available');
  assert.equal(normalizeStatus('private-fixture'), 'unknown');
  assert.equal(normalizeResult('timeout'), 'pending');
  assert.equal(normalizeResult('pending'), 'pending');
  assert.equal(normalizeResult('private-fixture'), 'unknown');
  assert.deepEqual(normalizeRows([row({
    status: 'private-fixture', display_status: 'also-private', elapsed_seconds: -1,
    password: 'private-fixture', task_id: 'bad/task',
  })], options()), [{
    id, operation: 'sync', result: 'success', status: 'unknown',
    display_status: 'unknown', elapsed_seconds: null, task_id: null,
  }]);
});

test('wait output rejects malformed rows and fails closed on an unknown result', () => {
  for (const value of [null, {}, [], [row(), row()]]) {
    assert.throws(() => normalizeRows(value, options()), /incomplete/);
  }
  assert.throws(() => normalizeRows([row({ id: 'foreign' })], options()), /unverified/);
  assert.throws(() => normalizeRows([row({ operation: 'boot' })], options()),
    /unexpected operation/);
  const unknown = normalizeRows([row({ result: 'private-fixture' })], options());
  assert.equal(unknown[0].result, 'unknown');
  assert.equal(aggregateExitCode(unknown, 0), 1);
  const duplicateIds = ['host-1', 'host-2'];
  const duplicateBatch = options({ id: undefined, ids: duplicateIds.join(',') });
  assert.throws(() => normalizeRows([
    row({ id: 'host-1' }), row({ id: 'host-1' }),
  ], duplicateBatch), /unverified/);
  assert.throws(() => normalizeRows([
    row({ id: 'host-1' }),
  ], duplicateBatch), /incomplete/);
  assert.throws(() => parseWaitOutput('', options()), /unavailable/);
  assert.throws(() => parseWaitOutput('{"id":"foreign"}', options()), /JSON|incomplete/);
  assert.throws(() => parseWaitOutput('x'.repeat(8 * 1024 * 1024 + 1), options()), /too large/);
});

test('batch rows normalize to request order and child errors are never surfaced', () => {
  const ids = ['host-1', 'host-2', 'host-3'];
  const batch = options({ id: undefined, ids: ids.join(',') });
  const parsed = parseWaitOutput(JSON.stringify([
    row({ id: 'host-3', error: 'private-fixture' }),
    row({ id: 'host-1', result: 'timeout', task_id: null }),
    row({ id: 'host-2', result: 'failed', error: 'private-fixture' }),
  ]), batch);
  assert.deepEqual(parsed.map(item => item.id), ids);
  assert.deepEqual(parsed.map(item => item.result), ['pending', 'failed', 'success']);
  assert.equal(JSON.stringify(parsed).includes('private-fixture'), false);
});

test('aggregate exit codes fail closed on partial states or a failing child', () => {
  const pending = { result: 'pending' };
  const success = { result: 'success' };
  const failed = { result: 'failed' };
  assert.equal(aggregateExitCode([success], 0), 0);
  assert.equal(aggregateExitCode([pending], 1), 2);
  assert.equal(aggregateExitCode([pending, pending], 1), 2);
  assert.equal(aggregateExitCode([success, pending], 0), 1);
  assert.equal(aggregateExitCode([success], 1), 1);
  assert.equal(aggregateExitCode([failed], 0), 1);
  assert.equal(aggregateExitCode([{ result: 'unknown' }], 0), 1);
  assert.equal(aggregateExitCode([], 0), 1);
});

test('observeWait parses pending output even when the CLI exits non-zero', async () => {
  const argv = buildArgv(options());
  const result = await observeWait({
    binary: 'pinned-cli', env: {}, argv, options: options(),
    spawnImpl: () => fakeChild({
      code: 1,
      stdout: JSON.stringify([row({ result: 'timeout', error: 'private-fixture' })]),
    }),
  });
  assert.equal(result.exitCode, 2);
  assert.equal(result.interrupted, false);
  assert.equal(result.rows[0].result, 'pending');
  assert.equal(JSON.stringify(result).includes('private-fixture'), false);
});

test('observeWait fails closed on truncated output, overflow, invalid JSON and spawn errors', async () => {
  const children = [
    () => fakeChild({ code: 0, stdout: '[]' }),
    () => fakeChild({ code: 0, stdout: '{"private":"fixture"}' }),
    () => fakeChild({ code: 0, stdout: 'x'.repeat(8 * 1024 * 1024 + 1) }),
  ];
  for (const makeChild of children) {
    const result = await observeWait({
      binary: 'pinned-cli', env: {}, argv: [], options: options(),
      spawnImpl: makeChild, heartbeatMs: 100000,
    });
    assert.equal(result.exitCode, 1);
    assert.deepEqual(result.rows, []);
  }
  const throwing = await observeWait({
    binary: 'pinned-cli', env: {}, argv: [], options: options(),
    spawnImpl: () => { throw new Error('private-fixture'); }, heartbeatMs: 100000,
  });
  assert.equal(throwing.exitCode, 1);
  assert.equal(JSON.stringify(throwing).includes('private-fixture'), false);
  const rawError = new EventEmitter();
  rawError.stdout = new PassThrough();
  rawError.kill = () => true;
  const errored = await observeWait({
    binary: 'pinned-cli', env: {}, argv: [], options: options(),
    spawnImpl: () => { process.nextTick(() => rawError.emit('error', new Error('private-fixture'))); return rawError; },
    heartbeatMs: 100000,
  });
  assert.equal(errored.exitCode, 1);
  assert.equal(JSON.stringify(errored).includes('private-fixture'), false);
});

test('observeWait emits 30-second-safe heartbeats while the child is active', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const events = [];
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.kill = () => true;
  let time = 0;
  const pending = observeWait({
    binary: 'pinned-cli', env: {}, argv: [], options: options(),
    emit: event => events.push(event), now: () => time,
    spawnImpl: () => child,
  });
  time = 30000;
  t.mock.timers.tick(30000);
  time = 60000;
  t.mock.timers.tick(30000);
  child.stdout.write(JSON.stringify([row()]));
  child.emit('close', 0);
  const result = await pending;
  assert.equal(result.exitCode, 0);
  assert.equal(events[0].kind, 'started');
  assert.deepEqual(events.filter(event => event.kind === 'heartbeat')
    .map(event => event.elapsedSeconds), [30, 60]);
  const count = events.length;
  t.mock.timers.tick(30000);
  assert.equal(events.length, count, 'completion clears the heartbeat timer');
  assert.match(formatProgress({ kind: 'pending', elapsedSeconds: 30, label: 'host operation' }),
    /not cancelled.*reuse the original resource ID/);
  assert.match(formatProgress({ kind: 'heartbeat', elapsedSeconds: 30, label: 'host operation' }),
    /backend work continues if local monitoring stops/);
});

test('local interruption only terminates the observer and never emits partial rows', async () => {
  const controller = new AbortController();
  let spawned = 0;
  const onStartedAbort = await observeWait({
    binary: 'pinned-cli', env: {}, argv: [], options: options(),
    signal: controller.signal, spawnImpl: () => { spawned++; return fakeChild(); },
    emit: event => {
      if (event.kind === 'started') controller.abort();
    },
  });
  assert.equal(spawned, 0);
  assert.equal(onStartedAbort.interrupted, true);
  assert.equal(onStartedAbort.exitCode, 1);

  const stop = new AbortController();
  stop.abort();
  let called = false;
  const result = await observeWait({
    binary: 'pinned-cli', env: {}, argv: [], options: options(), signal: stop.signal,
    spawnImpl: () => { called = true; return fakeChild(); },
  });
  assert.equal(called, false);
  assert.equal(result.interrupted, true);
  assert.equal(result.exitCode, 1);
  assert.deepEqual(result.rows, []);

  const active = new AbortController();
  const running = observeWait({
    binary: 'pinned-cli', env: {}, argv: [], options: options(),
    signal: active.signal, heartbeatMs: 100000,
    spawnImpl: () => fakeChild({ delay: 1000 }),
  });
  active.abort();
  const interrupted = await running;
  assert.equal(interrupted.interrupted, true);
  assert.equal(interrupted.exitCode, 1);
  assert.deepEqual(interrupted.rows, []);
});

test('real CLI entrypoint uses fixed read-only argv, isolated configuration and controlled output', t => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-wait-test-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, 'isolated config');
  const capture = path.join(root, 'captured.json');
  const cliMock = path.join(root, 'host');
  fs.writeFileSync(cliMock, `
    'use strict';
    const path = require('node:path');
    require('node:fs').writeFileSync(process.env.WAIT_FIXTURE_CAPTURE, JSON.stringify({
      argv: [path.basename(process.argv[1]), ...process.argv.slice(2)],
      config: process.env.XDG_CONFIG_HOME,
      cache: process.env.XDG_CACHE_HOME,
      debug: process.env.HYPERBDR_DEBUG
    }));
    console.log(JSON.stringify([{
      id: '${id}', operation: 'sync', result: 'success',
      status: 'available', display_status: 'Available',
      task_id: 'task-fixture', elapsed_seconds: 3,
      error: 'private-fixture', secret: 'private-fixture'
    }]));
  `);
  const env = {
    ...process.env, WAIT_FIXTURE_CAPTURE: capture,
    HYPERBDR_WORKFLOW_CONFIG_HOME: home, HYPERBDR_WORKFLOW_CLI: process.execPath,
    HYPERBDR_DEBUG: 'true',
  };
  delete env.NODE_OPTIONS;
  const result = spawnSync(process.execPath, [
    path.join(__dirname, 'wait-resource.js'), '--resource', 'host',
    '--id', id, '--operation', 'sync',
    '--timeout-seconds', '120', '--interval-seconds', '15',
  ], {
    cwd: root, encoding: 'utf8', timeout: 10000, env,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), [{
    id, operation: 'sync', result: 'success', status: 'available',
    display_status: 'available', elapsed_seconds: 3, task_id: 'task-fixture',
  }]);
  assert.doesNotMatch(result.stdout + result.stderr, /private-fixture/);
  const invoked = JSON.parse(fs.readFileSync(capture, 'utf8'));
  assert.deepEqual(invoked.argv, [
    'host', 'wait', '--id', id, '--operation', 'sync',
    '--interval-seconds', '15', '--timeout-seconds', '120', '-o', 'json',
  ]);
  assert.equal(invoked.config, home);
  assert.equal(invoked.cache, path.join(home, 'cache'));
  assert.equal(invoked.debug, 'false');
  assert.equal(fs.existsSync(home), false);
});

test('real CLI entrypoint applies saved connection settings to the child', t => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-wait-connection-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, 'isolated config');
  const capture = path.join(root, 'captured.json');
  const target = 'https://bdr.example.test:10443';
  const settingsEnv = {
    ...process.env, HYPERBDR_WORKFLOW_CONFIG_HOME: home,
    HYPERBDR_HOST: '', HYPERBDR_API_KEY: '', HYPERBDR_INSECURE: '',
  };
  writeConnection({
    url: target, apiKey: connectionKey, insecure: false, env: settingsEnv,
  });
  const cliMock = path.join(root, 'host');
  fs.writeFileSync(cliMock, `
    'use strict';
    const expectedApiKey = 'sl_agent_' + 'a'.repeat(64);
    require('node:fs').writeFileSync(process.env.WAIT_FIXTURE_CAPTURE, JSON.stringify({
      config: process.env.XDG_CONFIG_HOME,
      cache: process.env.XDG_CACHE_HOME,
      debug: process.env.HYPERBDR_DEBUG,
      host: process.env.HYPERBDR_HOST || '',
      insecure: process.env.HYPERBDR_INSECURE || '',
      apiKeyConfigured: Boolean(process.env.HYPERBDR_API_KEY),
      apiKeyMatches: process.env.HYPERBDR_API_KEY === expectedApiKey
    }));
    console.log(JSON.stringify([{
      id: '${id}', operation: 'sync', result: 'success',
      status: 'available', display_status: 'Available',
      task_id: 'task-fixture', elapsed_seconds: 3
    }]));
  `);
  const env = {
    ...settingsEnv, WAIT_FIXTURE_CAPTURE: capture,
    HYPERBDR_WORKFLOW_CLI: process.execPath,
    HYPERBDR_DEBUG: 'true', HYPERBDR_INSECURE: 'true',
  };
  delete env.NODE_OPTIONS;
  const result = spawnSync(process.execPath, [
    path.join(__dirname, 'wait-resource.js'), '--resource', 'host',
    '--id', id, '--operation', 'sync',
    '--timeout-seconds', '120', '--interval-seconds', '15',
  ], {
    cwd: root, encoding: 'utf8', timeout: 10000, env,
  });
  assert.equal(result.status, 0, result.stderr);
  const invoked = JSON.parse(fs.readFileSync(capture, 'utf8'));
  assert.equal(invoked.apiKeyConfigured, true);
  assert.equal(invoked.apiKeyMatches, true);
  assert.equal(invoked.host, target);
  assert.equal(invoked.insecure, 'false');
  assert.equal(invoked.debug, 'false');
  assert.equal(invoked.config, home);
  assert.equal(invoked.cache, path.join(home, 'cache'));
  const captured = fs.readFileSync(capture, 'utf8');
  assert.equal(captured.includes(connectionKey), false);
  assert.equal(captured.includes('sl_agent_'), false);
  assert.equal(result.stdout.includes(connectionKey), false);
  assert.equal(result.stderr.includes(connectionKey), false);
});

test('real CLI entrypoint rejects an ambient target mismatch before spawning', t => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-wait-mismatch-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, 'isolated config');
  const capture = path.join(root, 'captured.json');
  const settingsEnv = {
    ...process.env, HYPERBDR_WORKFLOW_CONFIG_HOME: home,
    HYPERBDR_HOST: '', HYPERBDR_API_KEY: '', HYPERBDR_INSECURE: '',
  };
  writeConnection({
    url: 'https://bdr.example.test', apiKey: connectionKey, insecure: false,
    env: settingsEnv,
  });
  const env = {
    ...settingsEnv, WAIT_FIXTURE_CAPTURE: capture,
    HYPERBDR_WORKFLOW_CLI: process.execPath,
    HYPERBDR_HOST: 'https://other.example.test',
  };
  delete env.NODE_OPTIONS;
  const result = spawnSync(process.execPath, [
    path.join(__dirname, 'wait-resource.js'), '--resource', 'host',
    '--id', id, '--operation', 'sync',
  ], {
    cwd: root, encoding: 'utf8', timeout: 10000, env,
  });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.equal(fs.existsSync(capture), false);
  assert.match(result.stderr, /no retry, cancellation or cleanup/);
  assert.doesNotMatch(result.stderr,
    /other\.example|sl_agent_|Error:|stack/);
});

test('CLI rejects invalid pins and unsafe arguments before invoking a child', t => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-wait-invalid-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const args of [
    [],
    ['--resource', 'host', '--id', '../foreign', '--operation', 'sync'],
    ['--resource', 'transition-host', '--id', id],
    ['--resource', 'oss', '--id', id, '--include-steps'],
  ]) {
    const result = spawnSync(process.execPath,
      [path.join(__dirname, 'wait-resource.js'), ...args], {
        encoding: 'utf8', timeout: 10000,
        env: { ...process.env, HYPERBDR_WORKFLOW_CLI: '', HYPERBDR_WORKFLOW_CLI_LOCK: '' },
      });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /no retry, cancellation or cleanup/);
    assert.doesNotMatch(result.stderr, /stack|Error:|private-fixture/);
  }
});
