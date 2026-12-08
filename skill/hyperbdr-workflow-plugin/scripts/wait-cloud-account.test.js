'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { snapshot, outcome, createReporter, monitorAccount, createReader,
  formatProgress } = require('./wait-cloud-account');

const id = 'account-fixture';
const taskId = 'task-fixture';
const account = (extra = {}) => ({
  uuid: id, task_uuid: taskId, status: 'available', task_status: 'running',
  image_uploaded_count: '0', storage_num: 0, ...extra,
});

test('allowlisted snapshots distinguish available account from unfinished or unreported task', () => {
  for (const task_status of ['running', 'queued', 'active', 'ready', 'available',
    null, '', 'unknown', 'not successful']) {
    assert.equal(outcome(snapshot(account({ task_status }), id)), 'pending');
  }
  for (const task_status of ['done', 'succeeded', 'success', 'completed', 'successful']) {
    assert.equal(outcome(snapshot(account({ task_status }), id, taskId)), 'succeeded');
  }
  assert.equal(outcome(snapshot(account({ task_uuid: null, task_status: 'done' }), id)), 'pending');
  assert.equal(outcome(snapshot(account({ status: 'creating', task_status: 'done' }), id)), 'pending');
  assert.equal(outcome(snapshot(account({ task_status: 'failed' }), id)), 'failed');
  assert.equal(outcome(snapshot(account({ status: 'unavailable', task_status: 'done' }), id)), 'failed');
  assert.equal(outcome(snapshot(account({ task_status: 'cancelled' }), id)), 'stopped');
});

test('snapshots reject foreign IDs and omit credentials, raw errors, names and unknown status text', () => {
  assert.throws(() => snapshot(account({ uuid: 'foreign' }), id), /identity/);
  assert.throws(() => snapshot(account({ task_uuid: 'foreign' }), id, taskId), /identity/);
  assert.throws(() => snapshot(account({ task_uuid: null }), id, taskId), /identity/);
  const safe = snapshot(account({
    access_id: 'private-fixture', password: 'private-fixture', message: 'private-fixture',
    status: 'private-fixture', task_status: 'private-fixture', custom_name: 'private-fixture',
    image_uploaded_count: 'private-fixture', storage_num: -1,
  }), id);
  assert.equal(safe.accountStatus, 'unknown');
  assert.equal(safe.taskStatus, 'unknown');
  assert.equal(safe.imageCount, null);
  assert.equal(safe.storageCount, null);
  assert.doesNotMatch(JSON.stringify(safe), /private-fixture/);
});

test('reporter emits state/count changes immediately, steady heartbeats and one no-change notice', () => {
  let time = 10000;
  const events = [];
  const reporter = createReporter({ id, startedAt: 0, now: () => time, emit: e => events.push(e) });
  reporter.report('started');
  reporter.observe(snapshot(account(), id));
  time = 40000;
  reporter.observe(snapshot(account(), id));
  assert.equal(events.length, 2, 'Identical polls do not spam state-change messages');
  reporter.heartbeat({ checking: false, nextCheckSeconds: 10 });
  assert.equal(events.at(-1).elapsedSeconds, 40);
  assert.equal(events.at(-1).lastCheckedAt, new Date(40000).toISOString());
  time = 130000;
  reporter.heartbeat({ checking: true });
  assert.equal(events.at(-1).kind, 'unchanged');
  assert.match(formatProgress(events.at(-1)), /does not prove.*stuck/);
  time = 160000;
  reporter.heartbeat({ checking: true });
  assert.equal(events.at(-1).kind, 'heartbeat');
  reporter.observe(snapshot(account({ image_uploaded_count: '1' }), id));
  assert.equal(events.at(-1).kind, 'changed');
  assert.equal(events.at(-1).unchangedSeconds, 0);
  assert.equal(events.at(-1).snapshot.imageCount, 1);
});

test('monitor pins the original task and succeeds only after a reported task terminal state', async () => {
  const events = [];
  let calls = 0;
  const result = await monitorAccount({
    id, timeoutMs: 1000, intervalMs: 1, heartbeatMs: 1000,
    fetchAccount: async () => account({ task_status: ++calls === 1 ? 'running' : 'done' }),
    emit: event => events.push(event),
  });
  assert.equal(calls, 2);
  assert.equal(result.kind, 'succeeded');
  assert.equal(result.snapshot.taskId, taskId);
  assert.deepEqual(events.map(event => event.kind), ['started', 'changed', 'changed', 'succeeded']);
});

test('monitor never follows a replacement task even when it reports success', async () => {
  let calls = 0;
  const result = await monitorAccount({
    id, timeoutMs: 1000, intervalMs: 1, heartbeatMs: 1000, emit: () => {},
    fetchAccount: async () => ++calls === 1 ? account() :
      account({ task_uuid: 'replacement', task_status: 'done' }),
  });
  assert.equal(result.kind, 'pending');
  assert.equal(result.reason, 'identity_unverified');
  assert.equal(result.snapshot.taskId, taskId);
});

test('failure and stopped states return promptly without additional reads or mutations', async () => {
  for (const [task_status, expected] of [['failed', 'failed'], ['stopped', 'stopped']]) {
    let calls = 0;
    const result = await monitorAccount({
      id, timeoutMs: 1000, intervalMs: 1, heartbeatMs: 1000, emit: () => {},
      fetchAccount: async () => { calls++; return account({ task_status }); },
    });
    assert.equal(result.kind, expected);
    assert.equal(calls, 1);
  }
});

test('read failures are bounded, keep last verified state and never expose exception text', async () => {
  const events = [];
  let calls = 0;
  const result = await monitorAccount({
    id, timeoutMs: 1000, intervalMs: 1, heartbeatMs: 1000,
    emit: event => events.push(event),
    fetchAccount: async () => {
      if (++calls === 1) return account();
      throw new Error('private-fixture-output');
    },
  });
  assert.equal(calls, 4);
  assert.equal(result.reason, 'read_errors');
  assert.equal(result.snapshot.taskStatus, 'running');
  assert.equal(events.filter(event => event.kind === 'read_error').length, 3);
  assert.doesNotMatch(events.map(formatProgress).join('\n'), /private-fixture/);
  assert.match(formatProgress(result), /not cancelled.*original account\/task IDs/);
});

test('heartbeat continues during a slow read and interruption aborts only local monitoring', async () => {
  const stop = new AbortController();
  const events = [];
  let readAborted = false;
  const result = await monitorAccount({
    id, timeoutMs: 1000, intervalMs: 1, heartbeatMs: 10, signal: stop.signal,
    emit: event => {
      events.push(event);
      if (event.kind === 'heartbeat') stop.abort();
    },
    fetchAccount: signal => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => {
        readAborted = true;
        reject(new Error('private-fixture'));
      }, { once: true });
    }),
  });
  assert.equal(result.kind, 'pending');
  assert.equal(result.reason, 'interrupted');
  assert.equal(readAborted, true);
  assert.equal(events.some(event => event.kind === 'heartbeat'), true);
  assert.equal(events.at(-1).kind, 'pending');
});

test('timeout preserves pending state, original elapsed time and no false completion', async () => {
  const result = await monitorAccount({
    id, startedAt: Date.now() - 120000, timeoutMs: 15,
    intervalMs: 1000, heartbeatMs: 1000, emit: () => {}, fetchAccount: async () => account(),
  });
  assert.equal(result.kind, 'pending');
  assert.equal(result.reason, 'timeout');
  assert(result.elapsedSeconds >= 120, 'Resume preserves elapsed age, not a new submission');
  assert.equal(result.snapshot.taskStatus, 'running');
});

test('pre-aborted monitor performs no reads; invalid inputs are rejected', async () => {
  const stop = new AbortController();
  stop.abort();
  const result = await monitorAccount({
    id, taskId, signal: stop.signal, fetchAccount: () => assert.fail('Unexpected read'), emit: () => {},
  });
  assert.equal(result.reason, 'interrupted');
  assert.equal(result.taskId, taskId, 'Preserve original task ID even before the first successful read');
  for (const options of [{ id: '--bad' }, { taskId: 'bad/task' }, { timeoutMs: 0 },
    { intervalMs: -1 }, { heartbeatMs: NaN }, { startedAt: Infinity }]) {
    await assert.rejects(monitorAccount({ id, ...options }), /Invalid monitoring options/);
  }
});

test('reader only invokes exact-ID detail with abort/timeout and accepts both known envelopes', async () => {
  for (const payload of [{ cloud_account: account() },
    { code: '00000000', data: { cloud_account: account() } }]) {
    const signal = new AbortController().signal;
    const env = { XDG_CONFIG_HOME: 'isolated' };
    const reader = createReader('pinned-cli', env, id, (binary, args, options, callback) => {
      assert.equal(binary, 'pinned-cli');
      assert.deepEqual(args, ['cloud-account', 'detail', '--id', id, '-o', 'json']);
      assert.equal(options.env, env);
      assert.equal(options.shell, false);
      assert.equal(options.signal, signal);
      assert.equal(options.timeout, 5000);
      callback(null, JSON.stringify(payload));
    });
    assert.deepEqual(await reader(signal, 5000), account());
  }
});

test('reader discards raw child errors and rejects unrecognized or failed responses', async () => {
  for (const payload of ['private-fixture', '{}', '{"code":"denied","cloud_account":{}}']) {
    const reader = createReader('pinned-cli', {}, id, (_bin, _args, _options, callback) =>
      callback(null, payload));
    await assert.rejects(reader(new AbortController().signal, 5000), error =>
      /unverified/.test(error.message) && !error.message.includes('private-fixture'));
  }
  const reader = createReader('pinned-cli', {}, id, (_bin, _args, _options, callback) =>
    callback(new Error('private-fixture'), '', 'private-fixture'));
  await assert.rejects(reader(new AbortController().signal, 5000), /Read-only detail query failed/);
});

test('CLI rejects unsafe IDs and timing before resolving CLI or private configuration', () => {
  for (const args of [[], ['--id', '../foreign'], ['--id', id, '--timeout-seconds', '0'],
    ['--id', id, '--started-at', 'not-a-date'], ['--id', id, '--debug']]) {
    const result = spawnSync(process.execPath, [path.join(__dirname, 'wait-cloud-account.js'), ...args],
      { encoding: 'utf8', timeout: 10000 });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /no create, cancel or cleanup/);
    assert.doesNotMatch(result.stderr, /stack|Error:|private-fixture/);
  }
});

test('real CLI entrypoint uses isolated paths, fixed read-only argv and credential-free output', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-progress-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, 'isolated config');
  const capture = path.join(root, 'captured.json');
  const preload = path.join(root, 'cli-preload.cjs');
  fs.writeFileSync(preload, `
    if (process.argv.includes('detail')) {
      require('node:fs').writeFileSync(process.env.PROGRESS_FIXTURE_CAPTURE, JSON.stringify({
        args: process.argv.slice(2),
        config: process.env.XDG_CONFIG_HOME, cache: process.env.XDG_CACHE_HOME,
        home: process.env.HOME, appData: process.env.APPDATA, localData: process.env.LOCALAPPDATA,
        debug: process.env.HYPERBDR_DEBUG
      }));
      console.log(JSON.stringify({cloud_account: {
        uuid: 'account-fixture', task_uuid: 'task-fixture', status: 'available',
        task_status: 'done', image_uploaded_count: '0', storage_num: 0,
        access_id: 'private-fixture', access_secret: 'private-fixture'
      }}));
      process.exit(0);
    }
  `);
  const result = spawnSync(process.execPath, [
    path.join(__dirname, 'wait-cloud-account.js'), '--id', id, '--task-id', taskId,
  ], {
    encoding: 'utf8', timeout: 10000,
    env: {
      ...process.env, NODE_OPTIONS: `--require ${JSON.stringify(preload)}`,
      PROGRESS_FIXTURE_CAPTURE: capture, HYPERBDR_WORKFLOW_CONFIG_HOME: home,
      HYPERBDR_WORKFLOW_CLI: process.execPath, HYPERBDR_DEBUG: 'true',
    },
  });
  assert.equal(result.status, 0, result.stderr);
  const final = JSON.parse(result.stdout);
  assert.equal(final.kind, 'succeeded');
  assert.equal(final.snapshot.storageCount, 0);
  assert.doesNotMatch(result.stdout + result.stderr, /private-fixture/);
  const invoked = JSON.parse(fs.readFileSync(capture, 'utf8'));
  assert.deepEqual(invoked.args, ['detail', '--id', id, '-o', 'json']);
  assert.equal(invoked.config, home);
  assert.equal(invoked.cache, path.join(home, 'cache'));
  assert.equal(invoked.debug, 'false');
  if (process.platform === 'win32') {
    assert.equal(invoked.appData, home);
    assert.equal(invoked.localData, path.join(home, 'cache'));
  } else if (process.platform === 'darwin') {
    assert.equal(invoked.home, path.join(home, 'cli-home'));
  }
  assert.equal(fs.existsSync(home), false, 'Read-only override does not initialize or rewrite config');
});
