'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { createCache, eligible, TTL, COALESCE_WAIT_MS } = require('./discovery-cache');
const { createSession, transition } = require('./workflow-state');
const { writeConnection } = require('./connection-settings');
const { restrictWindows } = require('./windows-permissions');

const ARGS = ['cloud-resource', 'fetch', '--cloud-account-id', 'account-one',
  '--zone-id', 'zone-one', '--fetch-res', 'images,system_volume_types', '-o', 'json'];
const OK = { status: 0, stdout: '{"code":0,"data":{"images":[]},"error":{}}\n', stderr: '' };
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
function fixture(t, contents = 'synthetic CLI identity') {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-discovery-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const cli = path.join(home, 'fake-cli');
  fs.writeFileSync(cli, contents, { mode: 0o700 });
  const session = path.join(home, 'session.json');
  const env = { ...process.env, HYPERBDR_WORKFLOW_CONFIG_HOME: home,
    HYPERBDR_WORKFLOW_CONTEXT_ROOT: home, HYPERBDR_WORKFLOW_CONTEXT: '',
    HYPERBDR_WORKFLOW_SESSION: session, HYPERBDR_WORKFLOW_CLI_LOCK: path.join(home, 'cli-lock.json'),
    HYPERBDR_HOST: 'https://bdr.example.test', HYPERBDR_SCENE: 'dr',
    HYPERBDR_API_KEY: 'sl_agent_' + 'a'.repeat(64), HYPERBDR_USERNAME: '', HYPERBDR_PASSWORD: '',
    HYPERBDR_UPDATE_CHECK: '0', HYPERBDR_WORKFLOW_DISCOVERY_CACHE: '1',
    HYPERBDR_WORKFLOW_EXPLORATION_BUDGET: '1', HYPERBDR_WORKFLOW_EXPLORATION_EVIDENCE: '',
    HYPERBDR_WORKFLOW_DISCOVERY_REFRESH: '0' };
  let state = createSession();
  const apply = event => { state = transition(state, { ...event, expectedSequence: state.sequence }); };
  for (const [name, value] of Object.entries({ product: 'hyperbdr', environmentUrl: env.HYPERBDR_HOST,
    provider: 'huawei', storageMode: 'block' })) {
    apply({ type: 'field', name, value, origin: 'discovery', status: 'verified', evidenceRef: 'fixture' });
  }
  apply({ type: 'bind', cliDigest: hash(fs.readFileSync(cli)), lockRef: env.HYPERBDR_WORKFLOW_CLI_LOCK });
  const saveState = value => {
    fs.writeFileSync(session, JSON.stringify(value), { mode: 0o600 });
    restrictWindows(session);
  };
  saveState(state);
  let time = 1000;
  return { home, cli, env, state, session, file: session + '.discovery-cache.json', saveState,
    advance: ms => { time += ms; },
    cache: (args = ARGS, overrides = {}) => createCache(cli, args, { ...env, ...overrides }, () => time) };
}

test('only explicit account-scoped JSON resource discovery is eligible', () => {
  assert.equal(eligible(ARGS), true);
  for (const args of [
    ['cloud-sync-gateway', 'list', '-o', 'json'],
    ['cloud-sync-gateway', 'create', '--preview-request', '-o', 'json'],
    ['config', 'check', '-o', 'json'], ['host', 'detail', '--id', 'one', '-o', 'json'],
    [...ARGS, '--help'], [...ARGS, '--set', 'unknown=value'],
    [...ARGS, '--api-key', 'private-value'], [...ARGS, '--output', 'json'],
    [...ARGS, '--fetch-res', 'zones'], ARGS.slice(0, -2),
    ARGS.map(value => value === 'images,system_volume_types' ? 'unknown' : value),
    ARGS.map(value => value === '--cloud-account-id' ? '--cloud-type' : value),
  ]) assert.equal(eligible(args), false, JSON.stringify(args));
});

test('same workflow/query reuses exact JSON across handles until the fixed TTL', t => {
  const f = fixture(t);
  assert.equal(f.cache().load(), null);
  f.cache().save(OK);
  f.advance(1);
  assert.deepEqual(f.cache().load(), { ...OK, cacheAgeMs: 1 });
  f.advance(TTL - 1);
  assert.equal(f.cache().load(), null);
  f.cache().save(OK);
  f.advance(-1);
  assert.equal(f.cache().load(), null, 'future-dated records must not be reused');
  const text = fs.readFileSync(f.file, 'utf8');
  assert.equal(text.includes(f.env.HYPERBDR_API_KEY), false);
  assert.equal(text.includes(f.env.HYPERBDR_HOST), false);
  if (process.platform !== 'win32') assert.equal(fs.statSync(f.file).mode & 0o777, 0o600);
});

test('changes to query, credentials, effective environment and session never reuse prior evidence', t => {
  const f = fixture(t);
  f.cache().save(OK);
  for (const [from, to] of [['account-one', 'account-two'], ['zone-one', 'zone-two']]) {
    assert.equal(f.cache(ARGS.map(value => value === from ? to : value)).load(), null);
  }
  for (const [flag, value] of [['--flavor-id', 'flavor-two'], ['--purpose', 'make_hg'],
    ['--image_type', 'system'], ['--region-id', 'region-two']]) {
    assert.equal(f.cache([...ARGS, flag, value]).load(), null);
  }
  for (const overrides of [
    { HYPERBDR_API_KEY: 'sl_agent_' + 'b'.repeat(64) }, { HYPERBDR_INSECURE: 'false' },
    { HYPERBDR_LANG: 'en' },
  ]) assert.equal(f.cache(ARGS, overrides).load(), null);
  for (const overrides of [
    { HYPERBDR_WORKFLOW_DISCOVERY_CACHE: '0' }, { HYPERBDR_WORKFLOW_SESSION: '' },
    { HYPERBDR_API_KEY: '' }, { HYPERBDR_SCENE: 'migration' },
    { HYPERBDR_HOST: 'https://other.example.test' }, { HYPERBDR_WORKFLOW_CLI_LOCK: 'other-lock' },
  ]) assert.equal(f.cache(ARGS, overrides), null);
  f.saveState({ ...f.state, sequence: f.state.sequence + 1 });
  assert.equal(f.cache().load(), null);
});

test('pending writes retain discovery while pauses, CLI changes and stale revisions disable reuse', t => {
  const f = fixture(t);
  const original = f.cache();
  original.save(OK);
  for (const status of ['submitting', 'submitted', 'unknown']) {
    f.saveState({ ...f.state, attempts: { create: { status } } });
    const cache = f.cache();
    assert.ok(cache);
    cache.save(OK);
    assert.deepEqual(cache.load(), { ...OK, cacheAgeMs: 0 });
  }
  f.saveState({ ...f.state, paused: true });
  assert.equal(f.cache(), null);
  fs.unlinkSync(f.file);
  assert.equal(original.load(), null);
  original.save(OK);
  assert.equal(fs.existsSync(f.file), false, 'do not publish a result from an obsolete revision');
  f.saveState(f.state);
  fs.appendFileSync(f.cli, '-changed');
  assert.equal(f.cache(), null);
});

test('force refresh discards old evidence even if the subsequent live query fails', t => {
  const f = fixture(t);
  f.cache().save(OK);
  const refresh = f.cache(ARGS, { HYPERBDR_WORKFLOW_DISCOVERY_REFRESH: '1' });
  assert.equal(refresh.load(), null);
  assert.equal(f.cache().load(), null);
  refresh.save({ ...OK, status: 1 });
  assert.equal(f.cache().load(), null);
  refresh.save(OK);
  assert.deepEqual(f.cache().load(), { ...OK, cacheAgeMs: 0 });
});

test('ineligible session state skips executable hashing entirely', t => {
  const f = fixture(t);
  const open = fs.openSync;
  let reads = 0;
  t.after(() => { fs.openSync = open; });
  fs.openSync = (file, ...args) => {
    if (file === f.cli) reads++;
    return open(file, ...args);
  };
  for (const state of [
    { ...f.state, paused: true },
  ]) {
    f.saveState(state);
    assert.equal(f.cache(), null);
  }
  assert.equal(reads, 0);
});

test('errors, signals, warnings, invalid JSON and oversized results are never cached', t => {
  const f = fixture(t);
  for (const result of [
    { ...OK, status: 2 }, { ...OK, status: null, signal: 'SIGTERM' },
    { ...OK, error: { code: 'ENOENT' } }, { ...OK, stderr: 'warning' },
    { ...OK, stdout: '{"success":false}' }, { ...OK, stdout: '{"error":{"code":500}}' },
    { ...OK, stdout: 'not-json' }, { ...OK, stdout: 'null' },
    { ...OK, stdout: JSON.stringify({ data: 'x'.repeat(400 * 1024) }) },
  ]) {
    f.cache().save(OK);
    f.cache().save(result);
    assert.equal(f.cache().load(), null);
  }
});

test('cache files are bounded and invalid data falls back to a live-query miss', t => {
  const f = fixture(t);
  for (let i = 0; i < 20; i++) f.cache([...ARGS, '--flavor-id', `flavor-${i}`]).save(OK);
  assert.equal(JSON.parse(fs.readFileSync(f.file)).entries.length, 16);
  assert.equal(f.cache([...ARGS, '--flavor-id', 'flavor-0']).load(), null);
  fs.writeFileSync(f.file, '{broken');
  assert.equal(f.cache().load(), null);
  f.cache().save(OK);
  assert.equal(f.cache().load().stdout, OK.stdout);
  if (process.platform !== 'win32') {
    fs.chmodSync(f.file, 0o644);
    assert.equal(f.cache().load(), null);
  }
});

test('oversized output is rejected before JSON parsing', t => {
  const f = fixture(t);
  const cache = f.cache();
  const stdout = JSON.stringify({ data: 'x'.repeat(2 * 1024 * 1024) });
  const parse = JSON.parse;
  let parsedOutput = false;
  t.after(() => { JSON.parse = parse; });
  JSON.parse = (text, ...args) => {
    if (text === stdout) parsedOutput = true;
    return parse(text, ...args);
  };
  cache.save({ ...OK, stdout });
  assert.equal(parsedOutput, false);
  assert.equal(cache.load(), null);
});

test('unchanged flights avoid repeated private state and cache reads while polling', async t => {
  const f = fixture(t);
  const owner = f.cache();
  const held = await owner.acquire();
  const peer = f.cache();
  const read = fs.readFileSync;
  let privateReads = 0;
  t.after(() => { fs.readFileSync = read; });
  fs.readFileSync = (file, ...args) => {
    if (file === f.session || file === f.file) privateReads++;
    const result = read(file, ...args);
    if (file === f.file) {
      // Simulate metadata mutation caused by private-read ACL enforcement.
      const stat = fs.statSync(file);
      fs.utimesSync(file, stat.atime, new Date(stat.mtimeMs + 1000));
    }
    return result;
  };
  try {
    const fallback = await peer.acquire();
    fallback.release();
  } finally { held.release(); }
  assert.ok(privateReads <= 3, `unchanged flight performed ${privateReads} private reads`);
});

test('symlink cache paths are not followed or overwritten', { skip: process.platform === 'win32' }, t => {
  const f = fixture(t);
  const target = path.join(f.home, 'original');
  fs.writeFileSync(target, 'unchanged');
  fs.symlinkSync(target, f.file);
  assert.equal(f.cache().load(), null);
  f.cache().save(OK);
  assert.equal(fs.readFileSync(target, 'utf8'), 'unchanged');
  assert.equal(fs.lstatSync(f.file).isSymbolicLink(), true);
});

test('identical in-flight reads join the redacted result; unrelated queries retain parallel admission', async t => {
  const f = fixture(t);
  const owner = f.cache();
  assert.equal(owner.load(), null);
  const held = await owner.acquire();
  const different = f.cache(ARGS.map(value => value === 'zone-one' ? 'zone-two' : value));
  const independent = await different.acquire();
  assert.equal(independent.result, undefined);
  independent.release();
  const peer = f.cache();
  // Exercise joining independently of synchronous Windows ACL setup latency.
  // The busy-flight test below separately verifies the real two-second bound.
  const waiting = peer.acquire(() => 0);
  try {
    await delay(100);
    owner.save(OK);
  } finally {
    held.release();
    held.release();
  }
  const joined = await waiting;
  try { assert.equal(joined.result.stdout, OK.stdout); } finally { joined.release(); }
  assert.equal(fs.readdirSync(f.home).some(name => name.endsWith('.flight')), false);
});

test('failed owners are not shared and a waiting reader may perform its own live read', async t => {
  const f = fixture(t);
  const owner = f.cache();
  owner.load();
  const held = await owner.acquire();
  const peer = f.cache();
  const waiting = peer.acquire();
  await delay(100);
  owner.save({ ...OK, status: 1 });
  held.release();
  const next = await waiting;
  assert.equal(next.result, undefined);
  peer.save(OK);
  next.release();
  assert.equal(f.cache().load().stdout, OK.stdout);
});

test('refresh invalidation prevents an older in-flight success from resurrecting failed evidence', async t => {
  const f = fixture(t);
  const owner = f.cache();
  owner.load();
  const held = await owner.acquire();
  const refresh = f.cache(ARGS, { HYPERBDR_WORKFLOW_DISCOVERY_REFRESH: '1' });
  refresh.load();
  const waiting = refresh.acquire();
  owner.save(OK);
  held.release();
  const fresh = await waiting;
  assert.equal(fresh.result, undefined, 'refresh must execute live, not join the original flight');
  refresh.save({ ...OK, status: 1 });
  owner.save(OK);
  fresh.release();
  assert.equal(f.cache().load(), null);
  refresh.save(OK);
  assert.equal(f.cache().load().stdout, OK.stdout);
  const text = fs.readFileSync(f.file, 'utf8');
  assert.equal(text.includes(f.env.HYPERBDR_API_KEY), false);
  assert.equal(text.includes('account-one'), false);
});

test('busy flights have a bounded fallback that never steals locks or overwrites the owner', async t => {
  const f = fixture(t);
  const owner = f.cache();
  owner.load();
  const held = await owner.acquire();
  const locks = fs.readdirSync(f.home).filter(name => name.endsWith('.flight'));
  assert.equal(locks.length, 1);
  const peer = f.cache();
  const started = performance.now();
  const fallback = await peer.acquire();
  assert.ok(performance.now() - started >= COALESCE_WAIT_MS);
  assert.equal(fallback.result, undefined);
  fallback.release();
  assert.equal(fs.existsSync(path.join(f.home, locks[0])), true);
  owner.save(OK);
  peer.save({ ...OK, status: 1 });
  assert.equal(f.cache().load().stdout, OK.stdout);
  held.release();
});

test('session changes during a wait bypass coalescing without reusing old results', async t => {
  const f = fixture(t);
  const owner = f.cache();
  owner.load();
  const held = await owner.acquire();
  const peer = f.cache();
  const waiting = peer.acquire();
  f.saveState({ ...f.state, sequence: f.state.sequence + 1 });
  const fallback = await waiting;
  assert.equal(fallback.result, undefined);
  owner.save(OK);
  peer.save(OK);
  fallback.release();
  held.release();
  assert.equal(f.cache().load(), null);
});

test('private metadata locks fail open without deleting the original lock', async t => {
  const f = fixture(t);
  const lock = f.file + '.lock';
  fs.writeFileSync(lock, '', { mode: 0o600 });
  const cache = f.cache();
  const lease = await cache.acquire();
  assert.equal(lease.result, undefined);
  lease.release();
  cache.save(OK);
  assert.equal(fs.existsSync(lock), true);
  assert.equal(fs.existsSync(f.file), false);
  assert.equal(fs.readdirSync(f.home).some(name => name.endsWith('.flight')), false);
});

test('separate wrapper processes coalesce discovery but retain capability checks and budget accounting', {
  skip: process.platform === 'win32',
}, async t => {
  const f = fixture(t, '#!/usr/bin/env node\n' +
    'if(process.argv.slice(2).join(" ")==="config set --help"){console.log("--api-key string");process.exit(0);}\n' +
    'require("node:fs").appendFileSync(process.env.TEST_CALLS,"called\\n");\n' +
    'setTimeout(()=>console.log(JSON.stringify({code:0,data:{images:[],api_key:process.env.HYPERBDR_API_KEY},error:{}})),600);\n');
  writeConnection({ url: f.env.HYPERBDR_HOST, apiKey: f.env.HYPERBDR_API_KEY, env: f.env });
  const calls = path.join(f.home, 'calls');
  const run = (args = ARGS) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, 'connection-settings.js'), f.cli, ...args], {
      env: { ...f.env, TEST_CALLS: calls }, stdio: ['ignore', 'pipe', 'pipe'], timeout: 10000,
    });
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', status => resolve({ status, stdout, stderr }));
  });
  const results = await Promise.all([run(), run(), run()]);
  for (const result of results) {
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, results[0].stdout);
    assert.equal((result.stdout + result.stderr).includes(f.env.HYPERBDR_API_KEY), false);
  }
  assert.equal(fs.readFileSync(calls, 'utf8'), 'called\n');
  assert.equal(results.filter(result => result.stderr.includes('[DISCOVERY_CACHE] hit')).length, 2);
  assert.equal(JSON.parse(fs.readFileSync(f.session + '.exploration-budget.json')).dispatches, 1);
  const different = ['zone-two', 'zone-three'].map(zone =>
    ARGS.map(value => value === 'zone-one' ? zone : value));
  for (const result of await Promise.all(different.map(run))) {
    assert.equal(result.status, 0, result.stderr);
  }
  assert.equal(fs.readFileSync(calls, 'utf8'), 'called\ncalled\ncalled\n');
  for (const result of await Promise.all(different.map(run))) {
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /\[DISCOVERY_CACHE\] hit/,
      'parallel saves must remain reusable with the effective wrapper environment and real clock');
  }
  assert.equal(fs.readFileSync(calls, 'utf8'), 'called\ncalled\ncalled\n');
  assert.equal(fs.readdirSync(f.home).some(name => name.endsWith('.flight')), false);
});

test('wrapper cache hits avoid CLI resource dispatch, redact before persisting, and refresh live', {
  skip: process.platform === 'win32',
}, t => {
  const f = fixture(t, '#!/usr/bin/env node\n' +
    'if(process.argv.slice(2).join(" ")==="config set --help"){console.log("--api-key string");process.exit(0);}\n' +
    'require("node:fs").appendFileSync(process.env.TEST_CALLS,"called\\n");\n' +
    'console.log(JSON.stringify({code:0,data:{images:[],api_key:process.env.HYPERBDR_API_KEY},error:{}}));\n');
  writeConnection({ url: f.env.HYPERBDR_HOST, apiKey: f.env.HYPERBDR_API_KEY, env: f.env });
  const calls = path.join(f.home, 'calls');
  const run = overrides => spawnSync(process.execPath,
    [path.join(__dirname, 'connection-settings.js'), f.cli, ...ARGS], {
      env: { ...f.env, TEST_CALLS: calls, ...overrides }, encoding: 'utf8', timeout: 30000,
    });
  const first = run({});
  const second = run({});
  for (const result of [first, second]) {
    assert.equal(result.status, 0, result.stderr);
    assert.equal((result.stdout + result.stderr).includes(f.env.HYPERBDR_API_KEY), false);
  }
  assert.equal(first.stdout, second.stdout);
  assert.doesNotMatch(first.stderr, /\[DISCOVERY_CACHE\]/);
  assert.match(second.stderr, /\[DISCOVERY_CACHE\] hit age_ms=\d+/);
  assert.equal(fs.readFileSync(calls, 'utf8'), 'called\n');
  const budgetFile = f.session + '.exploration-budget.json';
  assert.equal(JSON.parse(fs.readFileSync(budgetFile)).dispatches, 1,
    'a cache hit does not consume another live exploration dispatch');
  assert.equal(fs.readFileSync(f.file, 'utf8').includes(f.env.HYPERBDR_API_KEY), false);
  const refreshed = run({ HYPERBDR_WORKFLOW_DISCOVERY_REFRESH: '1' });
  assert.equal(refreshed.status, 0, refreshed.stderr);
  assert.doesNotMatch(refreshed.stderr, /\[DISCOVERY_CACHE\]/);
  assert.equal(fs.readFileSync(calls, 'utf8'), 'called\ncalled\n');
  const disabled = run({ HYPERBDR_WORKFLOW_DISCOVERY_CACHE: '0' });
  assert.equal(disabled.status, 0, disabled.stderr);
  assert.equal(fs.readFileSync(calls, 'utf8'), 'called\ncalled\ncalled\n');
  assert.equal(JSON.parse(fs.readFileSync(budgetFile)).dispatches, 3,
    'cache refresh/disable neither bypass nor reset live exploration accounting');
  const exhausted = JSON.parse(fs.readFileSync(budgetFile));
  fs.writeFileSync(budgetFile, JSON.stringify({ ...exhausted, dispatches: 12 }));
  const stopped = run({ HYPERBDR_WORKFLOW_DISCOVERY_REFRESH: '1' });
  assert.equal(stopped.status, 1);
  assert.match(stopped.stderr, /EXPLORATION_STOP.*dispatch-limit/);
  assert.equal(fs.readFileSync(calls, 'utf8'), 'called\ncalled\ncalled\n');
  assert.equal(fs.readdirSync(f.home).some(name => name.endsWith('.flight')), false,
    'an exploration stop must release the read-coordination lock');
});
