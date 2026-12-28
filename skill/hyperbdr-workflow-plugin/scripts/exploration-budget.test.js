'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const { createSession, transition } = require('./workflow-state');
const { writeConnection } = require('./connection-settings');
const { restrictWindows } = require('./windows-permissions');
const { createBudget, exploration, failureDependency,
  MAX_DISPATCHES, MAX_ELAPSED_MS } = require('./exploration-budget');
const { CLI_DEFECT_MESSAGE } = require('./failure-diagnostics');

const PREVIEW = ['cloud-sync-gateway', 'create', '--cloud-account-id', 'account-one',
  '--zone-id', 'zone-one', '--preview-request', '-o', 'json'];
const QUERY = ['cloud-resource', 'fetch', '--cloud-account-id', 'account-one',
  '--zone-id', 'zone-one', '--fetch-res', 'images', '-o', 'json'];
const OK = { status: 0, stdout: '{"code":0,"error":{}}', stderr: '' };
const FAIL = { status: 1, stdout: '', stderr: 'boot-loader-image-id: no candidates available\n' };
function fixture(t, contents = 'synthetic CLI identity') {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-budget-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const cli = path.join(home, 'fake-cli');
  const session = path.join(home, 'session.json');
  fs.writeFileSync(cli, contents, { mode: 0o700 });
  const env = { ...process.env, HYPERBDR_WORKFLOW_CONFIG_HOME: home,
    HYPERBDR_WORKFLOW_CONTEXT_ROOT: home, HYPERBDR_WORKFLOW_CONTEXT: '',
    HYPERBDR_WORKFLOW_SESSION: session, HYPERBDR_WORKFLOW_CLI_LOCK: path.join(home, 'lock.json'),
    HYPERBDR_HOST: 'https://bdr.example.test', HYPERBDR_SCENE: 'dr',
    HYPERBDR_API_KEY: '', HYPERBDR_USERNAME: '', HYPERBDR_PASSWORD: '',
    HYPERBDR_WORKFLOW_EXPLORATION_BUDGET: '1', HYPERBDR_WORKFLOW_EXPLORATION_EVIDENCE: '',
    HYPERBDR_UPDATE_CHECK: '0' };
  let state = createSession();
  const apply = event => { state = transition(state, { ...event, expectedSequence: state.sequence }); };
  for (const [name, value] of Object.entries({ product: 'hyperbdr',
    environmentUrl: env.HYPERBDR_HOST, provider: 'huawei', storageMode: 'block' })) {
    apply({ type: 'field', name, value, origin: 'discovery', status: 'verified', evidenceRef: 'fixture' });
  }
  apply({ type: 'bind', cliDigest: crypto.createHash('sha256').update(fs.readFileSync(cli)).digest('hex'),
    lockRef: env.HYPERBDR_WORKFLOW_CLI_LOCK });
  const save = value => {
    fs.writeFileSync(session, JSON.stringify(value), { mode: 0o600 });
    restrictWindows(session);
  };
  save(state);
  return { home, cli, env, state, session, save, file: `${session}.exploration-budget.json`,
    budget: (args = PREVIEW, overrides = {}) => createBudget(cli, args, { ...env, ...overrides }) };
}

test('only gateway previews and discovery are budgeted; help, writes and readback remain available', () => {
  assert.equal(exploration(PREVIEW), 'preview');
  assert.equal(exploration(QUERY), 'discovery');
  for (const args of [['host', 'detail', '--id', 'original'], ['host', 'wait', '--id', 'original'],
    ['config', 'check'], ['cloud-sync-gateway', 'list'], ['cloud-sync-gateway', 'detail', '--id', 'one'],
    ['cloud-sync-gateway', 'wait', '--id', 'one'], [...PREVIEW, '--help'],
    PREVIEW.filter(value => value !== '--preview-request'),
    PREVIEW.map(value => value === '--preview-request' ? '--preview-request=false' : value)]) {
    assert.equal(exploration(args), null, JSON.stringify(args));
  }
});

test('only verified, bound Huawei block sessions participate', t => {
  const f = fixture(t);
  for (const overrides of [{ HYPERBDR_WORKFLOW_EXPLORATION_BUDGET: '0' },
    { HYPERBDR_WORKFLOW_SESSION: '' }, { HYPERBDR_SCENE: 'migration' },
    { HYPERBDR_HOST: 'https://other.example.test' }]) assert.equal(f.budget(PREVIEW, overrides), null);
  for (const state of [{ ...f.state, paused: true },
    { ...f.state, fields: { ...f.state.fields, provider: { value: 'aliyun', status: 'verified' } } },
    { ...f.state, fields: { ...f.state.fields, storageMode: { value: 'object', status: 'verified' } } }]) {
    f.save(state);
    assert.equal(f.budget(), null);
  }
});

test('pending operations retain exploration admission and accounting', t => {
  const f = fixture(t);
  for (const status of ['submitting', 'submitted', 'unknown']) {
    f.save({ ...f.state, attempts: { sync: { status } } });
    const budget = f.budget();
    assert.ok(budget);
    assert.deepEqual(budget.reserve(), { admitted: true });
    budget.complete(OK, 1);
    assert.equal(JSON.parse(fs.readFileSync(f.file)).dispatches, 1);
    const next = f.budget();
    assert.deepEqual(next.reserve(), { admitted: true });
    next.complete(OK, 1);
    assert.equal(JSON.parse(fs.readFileSync(f.file)).dispatches, 2);
  }
});

test('unchanged deterministic failure stops another preview, including unrelated flavor swaps', t => {
  const f = fixture(t);
  const first = f.budget();
  assert.deepEqual(first.reserve(), { admitted: true });
  first.complete(FAIL, 90000);
  assert.equal(f.budget().reserve().blocked, 'unchanged-preview-dependency');
  assert.equal(f.budget([...PREVIEW, '--flavor-id', 'different']).reserve().blocked,
    'unchanged-preview-dependency');
  assert.deepEqual(f.budget(QUERY).reserve(), { admitted: true }, 'diagnostic discovery remains possible');
  assert.deepEqual(f.budget([...PREVIEW, '--boot-loader-image-id', 'verified-image']).reserve(),
    { admitted: true }, 'a changed implicated input permits another preview');
  const row = JSON.parse(fs.readFileSync(f.file));
  assert.equal(row.dispatches, 3);
  assert.equal(row.elapsedMs, 90000);
  assert.equal(JSON.stringify(row).includes('verified-image'), false);
  assert.equal(JSON.stringify(row).includes(f.env.HYPERBDR_HOST), false);
});

test('transient failures and successful output quoting an error do not create deterministic blockers', t => {
  const f = fixture(t);
  assert.equal(failureDependency({ ...OK, stdout: JSON.stringify({ data: FAIL.stderr }) }), null);
  assert.equal(failureDependency({ ...FAIL, stderr: 'connection timed out' }), null);
  assert.equal(failureDependency({ ...FAIL, stderr: 'prefix-boot-loader-image-id: no candidates available' }), null);
  const first = f.budget();
  first.reserve();
  first.complete({ ...FAIL, stderr: 'HTTP 503' }, 10);
  assert.deepEqual(f.budget().reserve(), { admitted: true });
});

test('dispatch count and cumulative CLI time stop only the next exploratory command', t => {
  const f = fixture(t);
  for (let i = 0; i < MAX_DISPATCHES; i++) {
    const budget = f.budget(QUERY);
    assert.deepEqual(budget.reserve(), { admitted: true });
    budget.complete(OK, 1);
    budget.complete(OK, 1);
  }
  assert.equal(f.budget(QUERY).reserve().blocked, 'dispatch-limit');
  assert.equal(JSON.parse(fs.readFileSync(f.file)).elapsedMs, MAX_DISPATCHES,
    'completion cannot be counted twice');
  fs.unlinkSync(f.file);
  const long = f.budget(QUERY);
  long.reserve();
  long.complete(OK, MAX_ELAPSED_MS);
  assert.equal(f.budget(QUERY).reserve().blocked, 'elapsed-limit');
  assert.equal(f.budget(['config', 'check']), null);
});

test('changed scope or recorded evidence starts a new round; discovery refresh is not a budget reset', t => {
  const f = fixture(t);
  const first = f.budget();
  first.reserve();
  first.complete(FAIL, 10);
  assert.equal(f.budget(PREVIEW, { HYPERBDR_WORKFLOW_DISCOVERY_REFRESH: '1' }).reserve().blocked,
    'unchanged-preview-dependency');
  for (const overrides of [{ HYPERBDR_API_KEY: 'new-private-credential' },
    { HYPERBDR_WORKFLOW_EXPLORATION_EVIDENCE: 'new-help-or-resource-evidence' }]) {
    assert.deepEqual(f.budget(PREVIEW, overrides).reserve(), { admitted: true });
  }
  f.save({ ...f.state, sequence: f.state.sequence + 1 });
  assert.deepEqual(f.budget().reserve(), { admitted: true });
  assert.deepEqual(f.budget(PREVIEW.map(value => value === 'zone-one' ? 'zone-two' : value)).reserve(),
    { admitted: true });
});

test('obsolete in-flight evidence cannot overwrite a new session revision', t => {
  const f = fixture(t);
  const old = f.budget();
  old.reserve();
  f.save({ ...f.state, sequence: f.state.sequence + 1 });
  const current = f.budget();
  current.reserve();
  old.complete(FAIL, MAX_ELAPSED_MS);
  assert.equal(JSON.parse(fs.readFileSync(f.file)).dependency, null);
  assert.deepEqual(f.budget().reserve(), { admitted: true });
});

test('corrupt or unsafe budget evidence never replaces a live CLI result', t => {
  const f = fixture(t);
  fs.writeFileSync(f.file, '{broken', { mode: 0o600 });
  restrictWindows(f.file);
  assert.deepEqual(f.budget().reserve(), { unavailable: true });
  fs.unlinkSync(f.file);
  const target = path.join(f.home, 'original');
  fs.writeFileSync(target, 'unchanged', { mode: 0o600 });
  if (process.platform !== 'win32') {
    fs.symlinkSync(target, f.file);
    assert.deepEqual(f.budget().reserve(), { unavailable: true });
    assert.equal(fs.readFileSync(target, 'utf8'), 'unchanged');
  }
});

test('parallel processes cannot admit more resource dispatches than the configured limit', async t => {
  const f = fixture(t);
  const code = `const b=require(${JSON.stringify(path.join(__dirname, 'exploration-budget.js'))})` +
    `.createBudget(${JSON.stringify(f.cli)},${JSON.stringify(QUERY)},process.env);` +
    'console.log(JSON.stringify(b.reserve()));';
  const results = await Promise.all(Array.from({ length: MAX_DISPATCHES + 4 }, () =>
    new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ['-e', code], {
        env: f.env, stdio: ['ignore', 'pipe', 'pipe'], timeout: 15000,
      });
      let stdout = '';
      child.stdout.on('data', data => { stdout += data; });
      child.on('error', reject);
      child.on('close', exit => {
        try { assert.equal(exit, 0); resolve(JSON.parse(stdout)); } catch (error) { reject(error); }
      });
    })));
  const admitted = results.filter(row => row.admitted).length;
  assert.ok(admitted > 0 && admitted <= MAX_DISPATCHES);
  // Optional budget evidence may be unavailable under concurrent Windows ACL/file access.
  for (const row of results) {
    assert.ok(row.admitted === true || row.unavailable === true ||
      ['budget-busy', 'dispatch-limit'].includes(row.blocked), JSON.stringify(row));
  }
  assert.equal(JSON.parse(fs.readFileSync(f.file)).dispatches, admitted);
  const next = f.budget(QUERY).reserve();
  assert.deepEqual(next, admitted === MAX_DISPATCHES
    ? { blocked: 'dispatch-limit' } : { admitted: true });
  assert.equal(JSON.parse(fs.readFileSync(f.file)).dispatches,
    Math.min(admitted + 1, MAX_DISPATCHES));
});

test('wrapper stops the duplicate preview without replay and preserves ordinary readback', {
  skip: process.platform === 'win32',
}, t => {
  const f = fixture(t, '#!/usr/bin/env node\n' +
    'const fs=require("node:fs"),args=process.argv.slice(2);fs.appendFileSync(process.env.TEST_CALLS,JSON.stringify(args)+"\\n");\n' +
    'if(args[0]==="cloud-sync-gateway"&&args[1]==="create"){console.error("boot-loader-image-id: no candidates available");process.exit(1);}\n' +
    'console.log(JSON.stringify({code:0,error:{}}));\n');
  writeConnection({ url: f.env.HYPERBDR_HOST, env: f.env });
  const calls = path.join(f.home, 'calls');
  const run = args => spawnSync(process.execPath,
    [path.join(__dirname, 'connection-settings.js'), f.cli, ...args], {
      env: { ...f.env, TEST_CALLS: calls }, encoding: 'utf8', timeout: 30000,
    });
  const original = run(PREVIEW);
  assert.equal(original.status, 1);
  assert.equal(original.stderr.includes(CLI_DEFECT_MESSAGE), true);
  assert.doesNotMatch(original.stderr, /boot-loader-image-id: no candidates available/);
  const latest = path.join(f.home, 'diagnostics', 'latest.json');
  const originalReceipt = fs.readFileSync(latest, 'utf8');
  const stopped = run([...PREVIEW, '--flavor-id', 'unrelated']);
  assert.equal(stopped.status, 1);
  assert.match(stopped.stderr, /\[EXPLORATION_STOP\] reason=unchanged-preview-dependency/);
  assert.doesNotMatch(stopped.stderr, /unrelated|bdr\.example\.test/);
  assert.equal(fs.readFileSync(latest, 'utf8'), originalReceipt,
    'the stop preserves the original failure receipt instead of replacing it');
  const detail = run(['cloud-sync-gateway', 'detail', '--id', 'original', '-o', 'json']);
  assert.equal(detail.status, 0, detail.stderr);
  assert.equal(fs.readFileSync(calls, 'utf8').trim().split('\n').length, 2);
});
