'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createSession, transition } = require('./workflow-state');
const { createCache, MAX_RESULT_BYTES } = require('./discovery-cache');
const { createBudget } = require('./exploration-budget');

const enabled = process.env.HYPERBDR_PERFORMANCE_TEST === '1' && typeof global.gc === 'function';
test('offline resource soak (opt-in, requires --expose-gc)', { skip: !enabled }, async t => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-performance-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const cli = path.join(home, 'synthetic-cli');
  const fd = fs.openSync(cli, 'wx', 0o700);
  try { fs.ftruncateSync(fd, 64 * 1024 * 1024); } finally { fs.closeSync(fd); }
  const block = Buffer.alloc(64 * 1024);
  const hash = crypto.createHash('sha256');
  for (let i = 0; i < 1024; i++) hash.update(block);
  const session = path.join(home, 'session.json');
  const env = { HYPERBDR_WORKFLOW_SESSION: session, HYPERBDR_WORKFLOW_CLI_LOCK: 'synthetic-lock',
    HYPERBDR_HOST: 'https://bdr.example.test', HYPERBDR_SCENE: 'dr',
    HYPERBDR_API_KEY: 'sl_agent_' + 'a'.repeat(64) };
  let state = createSession();
  const apply = event => {
    state = transition(state, { ...event, expectedSequence: state.sequence });
  };
  for (const [name, value] of Object.entries({ product: 'hyperbdr',
    environmentUrl: env.HYPERBDR_HOST, provider: 'huawei', storageMode: 'block' })) {
    apply({ type: 'field', name, value, origin: 'discovery', status: 'verified', evidenceRef: 'synthetic' });
  }
  apply({ type: 'bind', cliDigest: hash.digest('hex'), lockRef: env.HYPERBDR_WORKFLOW_CLI_LOCK });
  fs.writeFileSync(session, JSON.stringify(state), { mode: 0o600 });
  require('./windows-permissions').restrictWindows(session);
  const args = ['cloud-resource', 'fetch', '--cloud-account-id', 'synthetic',
    '--fetch-res', 'images', '-o', 'json'];
  const result = { status: 0, stdout: JSON.stringify({ code: 0, data: 'x'.repeat(300 * 1024) }), stderr: '' };
  const snapshot = () => ({ ...process.memoryUsage(),
    fds: process.platform === 'linux' ? fs.readdirSync('/proc/self/fd').length : null,
    resources: process.getActiveResourcesInfo().sort() });
  const collect = async () => {
    global.gc();
    await new Promise(resolve => setImmediate(resolve));
    global.gc();
    return snapshot();
  };
  createCache(cli, args, env).save(result);
  const baseline = await collect();
  const samples = [];
  let peakExternal = 0;
  let peakRss = 0;
  const cpu = process.cpuUsage();
  const start = performance.now();
  for (let batch = 0; batch < 5; batch++) {
    for (let i = 0; i < 20; i++) {
      const cache = createCache(cli, args, env);
      assert.equal(cache.load().stdout, result.stdout);
      assert.ok(createBudget(cli, args, env));
      if (i % 5 === 0) cache.save(result);
      const sample = snapshot();
      peakExternal = Math.max(peakExternal, sample.external);
      peakRss = Math.max(peakRss, sample.rss);
    }
    samples.push(await collect());
  }
  // Exercise eviction and a stalled owner, including the follower timeout path.
  for (let i = 0; i < 40; i++) {
    createCache(cli, [...args, '--zone-id', `synthetic-${i}`], env).save(result);
  }
  const owner = createCache(cli, args, env);
  const lease = await owner.acquire();
  try { (await createCache(cli, args, env).acquire()).release(); } finally { lease.release(); }
  const final = await collect();
  const usage = process.cpuUsage(cpu);
  const report = { platform: process.platform, node: process.version, cliMiB: 64,
    iterations: 100, elapsedMs: Math.round(performance.now() - start),
    cpuMs: Math.round((usage.user + usage.system) / 1000), peakExternal, peakRss,
    baseline, samples, final, maxResultBytes: MAX_RESULT_BYTES };
  console.log('RESOURCE_PERFORMANCE ' + JSON.stringify(report));
  assert.ok(samples.at(-1).heapUsed - samples[0].heapUsed < 8 * 1024 * 1024,
    'retained heap must remain bounded after warm-up');
  assert.ok(final.arrayBuffers - baseline.arrayBuffers < 2 * 1024 * 1024,
    'native input buffers must not be retained');
  if (baseline.fds !== null) assert.equal(final.fds, baseline.fds);
  assert.deepEqual(final.resources, baseline.resources);
  assert.equal(fs.readdirSync(home).some(name => /\.(flight|lock|tmp)$/.test(name)), false);
  assert.ok(fs.statSync(session + '.discovery-cache.json').size <= 768 * 1024 + 1024);
});
