'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { checkUpdate, compareLatest, fetchLatest, upgradeCommand, remind, TTL, FAILURE_TTL } = require('./npm-update');

function fixture(t) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-npm-update-')));
  t.after(() => fs.rmSync(home, { force: true, recursive: true }));
  return { env: { HYPERBDR_WORKFLOW_CONFIG_HOME: home }, currentVersion: '0.1.2',
    now: 1800000000000 };
}

test('compares stable versions numerically and handles prerelease installers', () => {
  for (const [current, latest, expected] of [
    ['0.1.9', '0.1.10', 'update-available'],
    ['1.0.0', '0.9.99', 'ahead'],
    ['0.1.2', '0.1.2', 'up-to-date'],
    ['1.0.0-rc.1', '1.0.0', 'update-available'],
    ['1.0.0+build.5', '1.0.0', 'up-to-date'],
    ['0.1.2', '1.0.0-next.1', 'unknown'],
    ['invalid', '0.1.3', 'unknown'],
    ['0.1.2', null, 'unknown'],
    ['0.1.2', '1.02.3', 'unknown'],
    ['0.1.2', '999999999999999999999.0.0', 'unknown'],
  ]) assert.equal(compareLatest(current, latest), expected);
  assert.equal(upgradeCommand('$(secret)'), null);
  assert.equal(upgradeCommand('0.1.3'), 'npx --prefer-online @oneprolabs/hyperbdr-workflow@0.1.3 update --yes');
});

test('24-hour cache, forced refresh and comparison use the running version, not cached identity', async t => {
  const options = fixture(t);
  let calls = 0;
  const query = async () => { calls++; return '0.1.10'; };
  const first = await checkUpdate({ ...options, query });
  assert.equal(first.status, 'update-available');
  assert.equal(first.cached, false);
  const second = await checkUpdate({ ...options, currentVersion: '0.1.10', query });
  assert.equal(second.status, 'up-to-date');
  assert.equal(second.cached, true);
  assert.equal(second.upgradeCommand, null);
  const ahead = await checkUpdate({ ...options, currentVersion: '99.0.0', query });
  assert.equal(ahead.status, 'ahead');
  assert.equal(ahead.upgradeCommand, null);
  assert.equal(calls, 1);
  await checkUpdate({ ...options, query, force: true });
  await checkUpdate({ ...options, query, now: options.now + TTL });
  assert.equal(calls, 3);
});

test('offline checks are unknown with a short cooldown; expired success is not up-to-date', async t => {
  const options = fixture(t);
  await checkUpdate({ ...options, query: async () => '0.1.2' });
  let calls = 0;
  const query = async () => { calls++; throw new Error('secret APIKEY'); };
  const now = options.now + TTL;
  const first = await checkUpdate({ ...options, now, query });
  assert.equal(first.status, 'unknown');
  assert.equal(first.latestVersion, null);
  assert.equal(first.reason, 'registry-unavailable');
  assert.doesNotMatch(JSON.stringify(first), /secret|APIKEY/);
  await checkUpdate({ ...options, now, query });
  assert.equal(calls, 1);
  await checkUpdate({ ...options, now: now + FAILURE_TTL, query });
  assert.equal(calls, 2);
});

test('disabled checks do not read, query or write configuration', async t => {
  const options = fixture(t);
  const result = await checkUpdate({ ...options,
    env: { ...options.env, HYPERBDR_UPDATE_CHECK: '0' },
    query: () => assert.fail('disabled query') });
  assert.equal(result.disabled, true);
  assert.deepEqual(fs.readdirSync(options.env.HYPERBDR_WORKFLOW_CONFIG_HOME), []);
});

test('invalid and future cache entries are ignored; private configuration and CLI pins remain unchanged', async t => {
  const options = fixture(t);
  const home = options.env.HYPERBDR_WORKFLOW_CONFIG_HOME;
  const cache = path.join(home, 'npm-update-cache.json');
  const privateFile = path.join(home, 'installer-connection.json');
  const pin = path.join(home, 'workflow.lock');
  fs.writeFileSync(privateFile, 'private credentials');
  fs.writeFileSync(pin, 'pinned native CLI');
  for (const value of [
    '{invalid',
    JSON.stringify({ schema: 1, checkedAt: options.now + 1, latest: '0.1.2' }),
    JSON.stringify({ schema: 1, checkedAt: options.now, latest: '0.1.2;secret' }),
  ]) {
    fs.writeFileSync(cache, value, { mode: 0o600 });
    assert.equal((await checkUpdate({ ...options, query: async () => '0.1.3' })).latestVersion, '0.1.3');
  }
  assert.equal(fs.readFileSync(privateFile, 'utf8'), 'private credentials');
  assert.equal(fs.readFileSync(pin, 'utf8'), 'pinned native CLI');
});

test('symlink cache cannot be read or overwritten', { skip: process.platform === 'win32' }, async t => {
  const options = fixture(t);
  const home = options.env.HYPERBDR_WORKFLOW_CONFIG_HOME;
  const target = path.join(home, 'untouched');
  fs.writeFileSync(target, 'unchanged');
  fs.symlinkSync(target, path.join(home, 'npm-update-cache.json'));
  const result = await checkUpdate({ ...options, query: () => assert.fail('unsafe query') });
  assert.equal(result.reason, 'unsafe-cache');
  assert.equal(fs.readFileSync(target, 'utf8'), 'unchanged');
});

test('relative and in-payload cache paths are refused', async () => {
  for (const home of ['relative', path.resolve(__dirname, '..')]) {
    const result = await checkUpdate({ env: { HYPERBDR_WORKFLOW_CONFIG_HOME: home },
      query: () => assert.fail('unsafe query') });
    assert.equal(result.reason, 'unsafe-cache');
  }
});

function transportFor(t, { status = 200, body, headers = {}, silent = false } = {}) {
  return (url, options, callback) => {
    assert.equal(url, 'https://registry.npmjs.org/@oneprolabs%2fhyperbdr-workflow/latest');
    assert.deepEqual(options.headers, { accept: 'application/json', 'accept-encoding': 'identity' });
    assert.equal(options.agent, false);
    const request = new EventEmitter();
    request.destroy = () => {};
    if (!silent) process.nextTick(() => {
      const response = new PassThrough();
      response.statusCode = status;
      response.headers = headers;
      callback(response);
      response.end(body);
    });
    return request;
  };
}

test('HTTPS request uses only fixed public latest endpoint and validates package identity', async t => {
  const body = JSON.stringify({ name: '@oneprolabs/hyperbdr-workflow', version: '0.1.3' });
  assert.equal(await fetchLatest({ transport: transportFor(t, { body }) }), '0.1.3');
});

test('redirect, bad JSON, wrong package, next version, compressed and oversized responses fail closed', async t => {
  for (const options of [
    { status: 302, headers: { location: 'https://attacker.test' } },
    { body: 'secret invalid json' },
    { body: JSON.stringify({ name: 'wrong', version: '0.1.3' }) },
    { body: JSON.stringify({ name: '@oneprolabs/hyperbdr-workflow', version: '0.1.3-next.1' }) },
    { headers: { 'content-encoding': 'gzip' } },
    { headers: { 'content-length': '99999999' } },
    { body: 'x'.repeat(65537) },
  ]) {
    await assert.rejects(fetchLatest({ transport: transportFor(t, options) }), /query unavailable/);
  }
});

test('wall-clock timeout also bounds a silent DNS/connect attempt', async t => {
  const start = Date.now();
  await assert.rejects(fetchLatest({ transport: transportFor(t, { silent: true }), timeout: 20 }), /query unavailable/);
  assert.ok(Date.now() - start < 1000);
});

test('runtime reminder is stderr-only, once per freshness window, and does not execute updates', async t => {
  const options = fixture(t);
  const messages = [];
  const original = console.error;
  console.error = message => messages.push(message);
  try {
    await remind({ ...options, query: async () => '99.0.0' });
    await remind({ ...options, query: () => assert.fail('cached reminder queried') });
  } finally { console.error = original; }
  assert.equal(messages.length, 1);
  assert.match(messages[0], /After active conversations finish/);
  assert.match(messages[0], /@99.0.0 update --yes/);
});
