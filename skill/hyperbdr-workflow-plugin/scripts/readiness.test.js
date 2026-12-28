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
  CHANNELS, CONFIG_ARGV, PAGE_SIZE, MAX_PAGES, MAX_ROWS, MAX_PAGE_BYTES,
  MAX_TOTAL_BYTES, COMMAND_TIMEOUT_MS, COMMAND_KILL_GRACE_MS,
  buildListArgv, parseConfigOutput, parsePageOutput, collectChannel,
  runReadiness, captureCommand, formatProgress,
} = require('./readiness');
const { writeConnection } = require('./connection-settings');

const CHANNEL_BY_NAME = new Map(CHANNELS.map(channel => [channel.name, channel]));
const connectionKey = 'sl_agent_' + 'a'.repeat(64);

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const row = (id, extra = {}) => ({ id, ...extra });
const commandResult = (value, extra = {}) => {
  const stdout = typeof value === 'string' ? value : JSON.stringify(value);
  return { status: 0, signal: null, stdout, ...extra };
};
const pageResponse = (channelName, rows, extra = {}) => ({
  code: '00000000',
  data: {
    [CHANNEL_BY_NAME.get(channelName).listKey]: rows,
    ...extra,
  },
});
const pageResult = (channelName, ids, extra = {}, pageExtra = {}) => commandResult(
  pageResponse(channelName, ids.map(id => typeof id === 'string' ? row(id) : id),
    pageExtra), extra);
const queuedRun = responses => {
  const calls = [];
  return {
    calls,
    run: async argv => {
      calls.push(argv);
      const next = responses.shift();
      if (next instanceof Error) throw next;
      return next;
    },
  };
};

function fakeChild({
  stdout = '', code = 0, signal = null, delay = 0, autoClose = true, onKill,
} = {}) {
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.kills = [];
  let closed = false;
  const close = (exitCode = code, exitSignal = signal) => {
    if (closed) return;
    closed = true;
    child.emit('close', exitCode, exitSignal);
  };
  const finish = () => {
    if (stdout) child.stdout.write(stdout);
    child.stdout.end();
    setImmediate(() => close(code, signal));
  };
  child.kill = killSignal => {
    child.kills.push(killSignal);
    if (onKill) onKill(child, killSignal, close);
    else process.nextTick(() => close(null, killSignal));
    return true;
  };
  if (autoClose) {
    if (delay) setTimeout(finish, delay);
    else process.nextTick(finish);
  }
  return child;
}

function fixtureCli(root, mode) {
  const capture = path.join(root, 'calls.jsonl');
  const prefix = `'use strict';
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const expectedApiKey = 'sl_agent_' + 'a'.repeat(64);
fs.appendFileSync(process.env.READINESS_CAPTURE, JSON.stringify({
  name: path.basename(process.argv[1]),
  args,
  config: process.env.XDG_CONFIG_HOME,
  cache: process.env.XDG_CACHE_HOME,
  debug: process.env.HYPERBDR_DEBUG,
  host: process.env.HYPERBDR_HOST || '',
  insecure: process.env.HYPERBDR_INSECURE || '',
  apiKeyConfigured: Boolean(process.env.HYPERBDR_API_KEY),
  apiKeyMatches: process.env.HYPERBDR_API_KEY === expectedApiKey
}) + '\\n');
`;
  fs.writeFileSync(path.join(root, 'config'), prefix + `
console.log(JSON.stringify({
  status: process.env.READINESS_MODE === 'failed' ? 'blocked' : 'ok',
  private: 'private-config'
}));
console.error('private-stderr');
`);
  fs.writeFileSync(path.join(root, 'host'), prefix + `
const page = Number(args[2]);
if (process.env.READINESS_MODE === 'incomplete' && page > 1) {
  console.log(JSON.stringify({code: '00000000', data: {
    hosts: [], total: 101, page_size: 100
  }}));
} else if (page === 1) {
  console.log(JSON.stringify({code: '00000000', data: {
    hosts: Array.from({length: 100}, (_, index) => ({
      id: 'private-host-' + index, name: 'private-name',
      address: '10.0.0.1', password: 'private-fixture'
    })),
    total: 101, page_size: 100
  }}));
} else {
  console.log(JSON.stringify({code: '00000000', data: {
    hosts: [{id: 'private-host-100', name: 'private-name'}],
    total: 101, page_size: 100
  }}));
}
console.error('private-stderr');
`);
  for (const [name, id] of [
    ['cloud-account', 'private-account-1'],
    ['cloud-sync-gateway', 'private-gateway-1'],
    ['oss', 'private-oss-1'],
  ]) {
    const key = CHANNEL_BY_NAME.get(name).listKey;
    fs.writeFileSync(path.join(root, name), prefix + `
console.log(JSON.stringify({code: '00000000', data: {
  ${key}: [{
    id: '${id}', name: 'private-name', address: '10.0.0.1',
    password: 'private-fixture'
  }],
  total: 1, page_size: 100
}}));
console.error('private-stderr');
`);
  }
  return capture;
}

test('inventory argv is fixed for every channel and rejects invalid pages', () => {
  for (const channel of CHANNELS) {
    assert.deepEqual(buildListArgv(channel.name, 2), [
      channel.group, 'list', '--page', '2', '--page-size', '100', '-o', 'json',
    ]);
  }
  for (const args of [['unknown', 1], ['host', 0], ['host', MAX_PAGES + 1],
    ['host', 1.5], ['host', '1']]) {
    assert.throws(() => buildListArgv(...args), /Invalid readiness query/);
  }
  assert.equal(COMMAND_TIMEOUT_MS, 180000);
  assert.equal(COMMAND_KILL_GRACE_MS, 2000);
});

test('configuration and inventory JSON accept only strict controlled shapes', () => {
  assert.equal(parseConfigOutput('{"status":"ok","private":"ignored"}'), true);
  for (const value of ['', ' ', '{', '[]', '{}', '{"status":"blocked"}']) {
    assert.throws(() => parseConfigOutput(value));
  }

  const parsed = parsePageOutput(JSON.stringify(pageResponse('host', [
    row('host.one:1'),
    { uuid: 'host-two' },
    { id: 'host-three', uuid: 'ignored-uuid', name: 'private-name' },
  ], { total: 5001, page_size: 100, pageSize: 100 })), 'host');
  assert.deepEqual(parsed, {
    ids: ['host.one:1', 'host-two', 'host-three'],
    total: 5001,
    pageSize: 100,
  });

  const invalid = [
    '',
    '[]',
    JSON.stringify({ code: '1', data: { hosts: [] } }),
    JSON.stringify({ code: '00000000' }),
    JSON.stringify({ code: '00000000', data: [] }),
    JSON.stringify({ code: '00000000', data: { storages: [] } }),
    JSON.stringify({ code: '00000000', data: { hosts: {} } }),
    JSON.stringify({ code: '00000000', data: { hosts: [row('one')], page_size: 0 } }),
    JSON.stringify({ code: '00000000', data: {
      hosts: [row('one'), row('two')], page_size: 1,
    } }),
    JSON.stringify({ code: '00000000', data: {
      hosts: [row('one')], page_size: 1, pageSize: 2,
    } }),
    JSON.stringify({ code: '00000000', data: {
      hosts: Array.from({ length: PAGE_SIZE + 1 }, (_, index) => row(`host-${index}`)),
    } }),
    JSON.stringify({ code: '00000000', data: { hosts: [], total: -1 } }),
    JSON.stringify({ code: '00000000', data: { hosts: [], total: 1.5 } }),
    JSON.stringify({ code: '00000000', data: {
      hosts: [], total: Number.MAX_SAFE_INTEGER + 1,
    } }),
  ];
  for (const value of invalid) {
    assert.throws(() => parsePageOutput(value, 'host'));
  }
  assert.throws(() => parsePageOutput('{}', 'unknown'), /Unsupported/);

  for (const value of [
    null, [], {}, 'private', { id: '-unsafe' }, { id: 'contains space' },
    { id: 'x'.repeat(161) }, { uuid: 42 },
  ]) {
    assert.throws(() => parsePageOutput(JSON.stringify(pageResponse('host', [value])), 'host'));
  }
});

test('same-page and cross-page duplicate inventory identifiers fail closed', async () => {
  const samePage = await collectChannel('host', {
    run: async () => pageResult('host', ['host-one', 'host-one'], {}, { total: 2 }),
  });
  assert.deepEqual(samePage, { status: 'failed', count: 0 });

  const queued = queuedRun([
    pageResult('host', ['host-one'], {}, { total: 2 }),
    pageResult('host', ['host-one'], {}, { total: 2 }),
  ]);
  assert.deepEqual(await collectChannel('host', { run: queued.run }),
    { status: 'failed', count: 1 });
  assert.equal(queued.calls.length, 2);
});

test('inventory totals must stay stable and agree with observed rows', async () => {
  let queued = queuedRun([
    pageResult('host', ['host-one'], {}, { total: 2 }),
    pageResult('host', ['host-two'], {}, { total: 3 }),
  ]);
  assert.deepEqual(await collectChannel('host', { run: queued.run }),
    { status: 'failed', count: 1 });

  queued = queuedRun([
    pageResult('host', ['host-one', 'host-two'], {}, { total: 1 }),
  ]);
  assert.deepEqual(await collectChannel('host', { run: queued.run }),
    { status: 'failed', count: 2 });

  queued = queuedRun([
    pageResult('host', ['host-one'], {}, { total: 2 }),
    pageResult('host', [], {}, { total: 2 }),
  ]);
  assert.deepEqual(await collectChannel('host', { run: queued.run }),
    { status: 'incomplete', count: 1 });

  queued = queuedRun([
    pageResult('host', Array.from({ length: PAGE_SIZE }, (_, index) =>
      `host-${index}`), {}, { total: MAX_ROWS + 1, page_size: PAGE_SIZE }),
  ]);
  assert.deepEqual(await collectChannel('host', { run: queued.run }),
    { status: 'incomplete', count: PAGE_SIZE });
  assert.equal(queued.calls.length, 1);
});

test('empty, short and full pages terminate or paginate without inventing completion', async () => {
  let queued = queuedRun([pageResult('host', [], {}, { total: 0 })]);
  assert.deepEqual(await collectChannel('host', { run: queued.run }),
    { status: 'complete', count: 0 });
  assert.equal(queued.calls.length, 1);

  queued = queuedRun([pageResult('host', [], {}, { total: 2 })]);
  assert.deepEqual(await collectChannel('host', { run: queued.run }),
    { status: 'incomplete', count: 0 });
  assert.equal(queued.calls.length, 1);

  queued = queuedRun([pageResult('host', ['host-one', 'host-two'])]);
  assert.deepEqual(await collectChannel('host', { run: queued.run }),
    { status: 'complete', count: 2 });
  assert.equal(queued.calls.length, 1);

  queued = queuedRun([
    pageResult('host', ['host-one', 'host-two'], {}, { total: 3 }),
    pageResult('host', [], {}, { total: 3 }),
  ]);
  assert.deepEqual(await collectChannel('host', { run: queued.run }),
    { status: 'incomplete', count: 2 });
  assert.equal(queued.calls.length, 2);

  const firstPage = Array.from({ length: PAGE_SIZE }, (_, index) => `host-a-${index}`);
  queued = queuedRun([
    pageResult('host', firstPage, {}, { total: PAGE_SIZE + 1, page_size: PAGE_SIZE }),
    pageResult('host', ['host-last'], {}, { total: PAGE_SIZE + 1, page_size: PAGE_SIZE }),
  ]);
  assert.deepEqual(await collectChannel('host', { run: queued.run }),
    { status: 'complete', count: PAGE_SIZE + 1 });
  assert.deepEqual(queued.calls.map(argv => argv[3]), ['1', '2']);
});

test('page, row and byte limits yield incomplete results while command faults fail', async () => {
  let queued = queuedRun([
    pageResult('host', Array.from({ length: 6 }, (_, index) => `host-${index}`)),
  ]);
  assert.deepEqual(await collectChannel('host', { run: queued.run, maxRows: 5 }),
    { status: 'incomplete', count: 5 });

  const firstFull = Array.from({ length: PAGE_SIZE }, (_, index) => `host-a-${index}`);
  const secondFull = Array.from({ length: PAGE_SIZE }, (_, index) => `host-b-${index}`);
  queued = queuedRun([
    pageResult('host', firstFull),
    pageResult('host', secondFull),
  ]);
  assert.deepEqual(await collectChannel('host', { run: queued.run, maxPages: 2 }),
    { status: 'incomplete', count: 2 * PAGE_SIZE });

  queued = queuedRun([
    pageResult('host', ['private-id'], { bytes: MAX_PAGE_BYTES + 1 }),
  ]);
  assert.deepEqual(await collectChannel('host', { run: queued.run }),
    { status: 'incomplete', count: 0 });

  queued = queuedRun([
    pageResult('host', ['host-one'], { bytes: 60 }, { total: 2 }),
    pageResult('host', ['host-two'], { bytes: 60 }, { total: 2 }),
  ]);
  assert.deepEqual(await collectChannel('host', {
    run: queued.run, maxTotalBytes: 100,
  }), { status: 'incomplete', count: 1 });
  assert.equal(queued.calls.length, 2);

  const remoteIncomplete = Object.assign(new Error('private-fixture'),
    { kind: 'incomplete' });
  queued = queuedRun([remoteIncomplete]);
  assert.deepEqual(await collectChannel('host', { run: queued.run }),
    { status: 'incomplete', count: 0 });

  queued = queuedRun([new Error('private-fixture')]);
  assert.deepEqual(await collectChannel('host', { run: queued.run }),
    { status: 'failed', count: 0 });

  for (const result of [
    { status: 1, signal: null, stdout: '{}' },
    { status: 0, signal: 'SIGTERM', stdout: '{}' },
    null,
  ]) {
    queued = queuedRun([result]);
    assert.deepEqual(await collectChannel('host', { run: queued.run }),
      { status: 'failed', count: 0 });
  }
});

test('configuration failures stop the inventory with no channel calls', async () => {
  const cases = [
    { thrown: true },
    { result: commandResult({ status: 'blocked' }) },
    { result: { status: 1, signal: null, stdout: '{"status":"ok"}' } },
    { result: { status: 0, signal: 'SIGTERM', stdout: '{"status":"ok"}' } },
    { result: { status: 0, signal: null, stdout: '' } },
    { result: { status: 0, signal: null, stdout: '{' } },
    { result: commandResult([]) },
    { result: { status: 0, signal: null, stdout: '{}', bytes: MAX_PAGE_BYTES + 1 } },
  ];
  for (const item of cases) {
    const calls = [];
    const result = await runReadiness({ run: async argv => {
      calls.push(argv);
      if (item.thrown) throw new Error('private-fixture');
      return item.result;
    } });
    assert.deepEqual(calls, [CONFIG_ARGV]);
    assert.deepEqual(result, {
      ready: false,
      counts: { host: 0, 'cloud-account': 0, 'cloud-sync-gateway': 0, oss: 0 },
      complete: [],
      incomplete: [],
      failed: ['configuration'],
    });
  }
});

test('inventory channels start together only after config and paginate serially', async () => {
  const channelCalls = Object.fromEntries(CHANNELS.map(channel => [channel.name, []]));
  const active = new Set();
  let maxActive = 0;
  let startedFirstPages = 0;
  let releaseFirstPages;
  const firstPagesReady = new Promise(resolve => { releaseFirstPages = resolve; });
  const configCalls = [];
  const run = async argv => {
    if (argv[0] === 'config') {
      assert.equal(startedFirstPages, 0);
      configCalls.push(argv);
      return commandResult({ status: 'ok' });
    }
    const channelName = argv[0];
    const page = Number(argv[3]);
    assert.equal(active.has(channelName), false, `${channelName} overlapped its own page`);
    active.add(channelName);
    maxActive = Math.max(maxActive, active.size);
    channelCalls[channelName].push([...argv]);
    try {
      if (page === 1) {
        startedFirstPages++;
        if (startedFirstPages === CHANNELS.length) releaseFirstPages();
        await firstPagesReady;
        await sleep(CHANNELS.length - CHANNELS.findIndex(item => item.name === channelName));
        return pageResult(channelName,
          Array.from({ length: PAGE_SIZE }, (_, index) => `${channelName}-one-${index}`),
          {}, { total: PAGE_SIZE + 1, page_size: PAGE_SIZE });
      }
      await sleep(CHANNELS.findIndex(item => item.name === channelName) + 1);
      return pageResult(channelName, [`${channelName}-last`], {},
        { total: PAGE_SIZE + 1, page_size: PAGE_SIZE });
    } finally {
      active.delete(channelName);
    }
  };

  const result = await runReadiness({ run });
  assert.deepEqual(configCalls, [CONFIG_ARGV]);
  assert.equal(startedFirstPages, CHANNELS.length);
  assert.equal(maxActive, CHANNELS.length);
  for (const channel of CHANNELS) {
    assert.deepEqual(channelCalls[channel.name], [
      buildListArgv(channel.name, 1),
      buildListArgv(channel.name, 2),
    ]);
  }
  assert.deepEqual(result, {
    ready: true,
    counts: { host: 101, 'cloud-account': 101, 'cloud-sync-gateway': 101, oss: 101 },
    complete: CHANNELS.map(channel => channel.name),
    incomplete: [],
    failed: [],
  });
});

test('channel failures stay isolated, preserve result order and expose no raw data', async () => {
  const run = async argv => {
    if (argv[0] === 'config') return commandResult({ status: 'ok' });
    const page = Number(argv[3]);
    await sleep({ host: 20, 'cloud-account': 5, 'cloud-sync-gateway': 10, oss: 1 }[argv[0]]);
    if (argv[0] === 'host') {
      return pageResult('host', [row('private-host-id', {
        name: 'private-name', address: '10.0.0.1', password: 'private-password',
      })], { stderr: 'private-stderr' });
    }
    if (argv[0] === 'cloud-account') {
      return { status: 1, signal: null, stdout: 'private-raw-json',
        stderr: 'private-stderr' };
    }
    if (argv[0] === 'cloud-sync-gateway') {
      return { status: 0, signal: null, stdout: '{private-invalid-json' };
    }
    assert.equal(page, 1);
    return pageResult('oss', [
      row('private-oss-one', { name: 'private-name' }),
      { uuid: 'private-oss-two', token: 'private-token' },
    ], { stderr: 'private-stderr' });
  };

  const result = await runReadiness({ run });
  assert.deepEqual(result, {
    ready: false,
    counts: { host: 1, 'cloud-account': 0, 'cloud-sync-gateway': 0, oss: 2 },
    complete: ['host', 'oss'],
    incomplete: [],
    failed: ['cloud-account', 'cloud-sync-gateway'],
  });
  const serialized = JSON.stringify(result);
  for (const secret of ['private-host-id', 'private-name', '10.0.0.1',
    'private-password', 'private-stderr', 'private-raw-json', 'private-invalid-json',
    'private-token', 'private-oss']) {
    assert.equal(serialized.includes(secret), false, secret);
  }
});

test('incomplete channels remain isolated and reported in stable channel order', async () => {
  const run = async argv => {
    if (argv[0] === 'config') return commandResult({ status: 'ok' });
    const page = Number(argv[3]);
    if (argv[0] === 'host') {
      if (page === 1) {
        return pageResult('host', Array.from({ length: PAGE_SIZE }, (_, index) =>
          `host-${index}`), {}, { total: PAGE_SIZE + 1, page_size: PAGE_SIZE });
      }
      return pageResult('host', [], {}, { total: PAGE_SIZE + 1, page_size: PAGE_SIZE });
    }
    if (argv[0] === 'cloud-account') {
      return { status: 0, signal: null, stdout: '{}', bytes: MAX_PAGE_BYTES + 1 };
    }
    if (argv[0] === 'cloud-sync-gateway') return pageResult('cloud-sync-gateway', ['gateway']);
    return pageResult('oss', []);
  };

  const result = await runReadiness({ run });
  assert.deepEqual(result, {
    ready: false,
    counts: {
      host: PAGE_SIZE, 'cloud-account': 0, 'cloud-sync-gateway': 1, oss: 0,
    },
    complete: ['cloud-sync-gateway', 'oss'],
    incomplete: ['host', 'cloud-account'],
    failed: [],
  });
});

test('captureCommand preserves exit details and fails closed on spawn and output errors', async () => {
  const success = await captureCommand('pinned-cli', [], {}, {
    spawnImpl: () => fakeChild({ stdout: '{"ok":true}', code: 7 }),
  });
  assert.deepEqual(success, { status: 7, signal: null, stdout: '{"ok":true}', bytes: 11 });

  const signaled = await captureCommand('pinned-cli', [], {}, {
    spawnImpl: () => fakeChild({ stdout: '', code: null, signal: 'SIGTERM' }),
  });
  assert.equal(signaled.status, 1);
  assert.equal(signaled.signal, 'SIGTERM');

  for (const stdout of ['', '{']) {
    const captured = await captureCommand('pinned-cli', [], {}, {
      spawnImpl: () => fakeChild({ stdout }),
    });
    assert.throws(() => parseConfigOutput(captured.stdout));
  }

  await assert.rejects(captureCommand('pinned-cli', [], {}, {
    spawnImpl: () => { throw new Error('private-fixture'); },
  }), error => error.kind === 'failed' &&
    error.message === 'Cannot start the workflow CLI.');

  const rawError = new EventEmitter();
  rawError.stdout = new PassThrough();
  rawError.kill = () => true;
  await assert.rejects(captureCommand('pinned-cli', [], {}, {
    spawnImpl: () => {
      process.nextTick(() => rawError.emit('error', new Error('private-fixture')));
      return rawError;
    },
  }), error => error.kind === 'failed' &&
    error.message === 'Cannot start the workflow CLI.');
});

test('captureCommand enforces output limits and escalates a timed-out child to SIGKILL', async () => {
  const overflow = fakeChild({ stdout: 'private-overflow' });
  await assert.rejects(captureCommand('pinned-cli', [], {}, {
    maxBytes: 3, timeoutMs: 1000, killGraceMs: 20,
    spawnImpl: () => overflow,
  }), error => error.kind === 'incomplete' &&
    error.message === 'Readiness output exceeds the limit.');
  assert.ok(overflow.kills.includes('SIGTERM'));

  const stubborn = fakeChild({ autoClose: false, onKill: () => {} });
  const startedAt = Date.now();
  const eventLoopGuard = setTimeout(() => {}, 500);
  try {
    await assert.rejects(captureCommand('pinned-cli', [], {}, {
      timeoutMs: 10, killGraceMs: 20,
      spawnImpl: () => stubborn,
    }), error => error.kind === 'incomplete' &&
      error.message === 'Readiness command timed out.');
  } finally {
    clearTimeout(eventLoopGuard);
  }
  assert.deepEqual(stubborn.kills, ['SIGTERM', 'SIGKILL']);
  assert.ok(Date.now() - startedAt < 1000);
});

test('progress text states local monitoring limits without claiming cancellation', () => {
  assert.match(formatProgress('running', 35), /^\[HyperBDR 35s\].*no changes will be submitted/);
  assert.match(formatProgress('ready', 90), /^\[HyperBDR 1m 30s\].*Readiness inventory complete/);
  assert.match(formatProgress('incomplete', 10), /Readiness inventory is incomplete/);
  assert.match(formatProgress('failed', 10), /Readiness check failed/);
});

function runEntrypoint(t, mode, { configure, env: extraEnv = {} } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-readiness-test-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const capture = fixtureCli(root, mode);
  const home = path.join(root, 'isolated config');
  if (configure) configure({ root, home, capture });
  const env = {
    ...process.env,
    READINESS_CAPTURE: capture,
    READINESS_MODE: mode,
    HYPERBDR_WORKFLOW_CONFIG_HOME: home,
    HYPERBDR_WORKFLOW_CLI: process.execPath,
    HYPERBDR_DEBUG: 'true',
    ...extraEnv,
  };
  delete env.NODE_OPTIONS;
  const result = spawnSync(process.execPath, [path.join(__dirname, 'readiness.js')], {
    cwd: root, encoding: 'utf8', timeout: 15000, env,
  });
  const calls = fs.existsSync(capture)
    ? fs.readFileSync(capture, 'utf8').trim().split('\n').map(line => JSON.parse(line))
    : [];
  return { result, calls, home };
}

test('real entrypoint exits 0 with fixed calls, isolated settings and redacted output', t => {
  const { result, calls, home } = runEntrypoint(t, 'ready');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    ready: true,
    counts: { host: 101, 'cloud-account': 1, 'cloud-sync-gateway': 1, oss: 1 },
    complete: ['host', 'cloud-account', 'cloud-sync-gateway', 'oss'],
    incomplete: [],
    failed: [],
  });
  assert.match(result.stderr, /Readiness inventory complete/);
  assert.doesNotMatch(result.stderr, /private-|Error:|stack/);
  assert.equal((result.stdout + result.stderr).includes('private-fixture'), false);

  assert.equal(calls[0].name, 'config');
  assert.deepEqual(calls[0].args, ['check', '-o', 'json']);
  const inventory = calls.slice(1);
  assert.equal(inventory.length, 5);
  for (const name of ['host', 'cloud-account', 'cloud-sync-gateway', 'oss']) {
    const expected = name === 'host'
      ? [[name, 'list', '--page', '1', '--page-size', '100', '-o', 'json'],
        [name, 'list', '--page', '2', '--page-size', '100', '-o', 'json']]
      : [[name, 'list', '--page', '1', '--page-size', '100', '-o', 'json']];
    assert.deepEqual(inventory.filter(call => call.name === name).map(call =>
      [call.name, ...call.args]), expected);
  }
  for (const call of calls) {
    assert.equal(call.config, home);
    assert.equal(call.cache, path.join(home, 'cache'));
    assert.equal(call.debug, 'false');
  }
  assert.equal(fs.existsSync(home), false);
});

test('real entrypoint applies saved connection settings to every child invocation', t => {
  const target = 'https://bdr.example.test:10443';
  const { result, calls, home } = runEntrypoint(t, 'ready', {
    configure: ({ home }) => writeConnection({
      url: target, apiKey: connectionKey, insecure: false,
      env: { ...process.env, HYPERBDR_WORKFLOW_CONFIG_HOME: home },
    }),
    env: { HYPERBDR_INSECURE: 'true', HYPERBDR_DEBUG: 'true' },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(calls.length, 6);
  for (const call of calls) {
    assert.equal(call.apiKeyConfigured, true);
    assert.equal(call.apiKeyMatches, true);
    assert.equal(call.host, target);
    assert.equal(call.insecure, 'false');
    assert.equal(call.debug, 'false');
    assert.equal(call.config, home);
    assert.equal(call.cache, path.join(home, 'cache'));
  }
  const captured = fs.readFileSync(
    path.join(path.dirname(home), 'calls.jsonl'), 'utf8');
  assert.equal(captured.includes(connectionKey), false);
  assert.equal(captured.includes('sl_agent_'), false);
  assert.equal(result.stdout.includes(connectionKey), false);
  assert.equal(result.stderr.includes(connectionKey), false);
});

test('real entrypoint rejects an ambient target mismatch before any child runs', t => {
  let capture;
  const { result } = runEntrypoint(t, 'ready', {
    configure: ({ home, capture: capturePath }) => {
      capture = capturePath;
      writeConnection({
        url: 'https://bdr.example.test', apiKey: connectionKey, insecure: false,
        env: { ...process.env, HYPERBDR_WORKFLOW_CONFIG_HOME: home },
      });
    },
    env: { HYPERBDR_HOST: 'https://other.example.test' },
  });
  assert.equal(result.status, 1);
  assert.deepEqual(JSON.parse(result.stdout), {
    ready: false,
    counts: { host: 0, 'cloud-account': 0, 'cloud-sync-gateway': 0, oss: 0 },
    complete: [],
    incomplete: [],
    failed: ['configuration'],
  });
  assert.equal(fs.existsSync(capture), false);
  assert.match(result.stderr, /Readiness check failed/);
  assert.doesNotMatch(result.stdout + result.stderr,
    /other\.example|sl_agent_|Error:|stack/);
});

test('real entrypoint exits 2 when an inventory channel is incomplete', t => {
  const { result, calls } = runEntrypoint(t, 'incomplete');
  assert.equal(result.status, 2, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    ready: false,
    counts: {
      host: PAGE_SIZE, 'cloud-account': 1, 'cloud-sync-gateway': 1, oss: 1,
    },
    complete: ['cloud-account', 'cloud-sync-gateway', 'oss'],
    incomplete: ['host'],
    failed: [],
  });
  assert.match(result.stderr, /Readiness inventory is incomplete/);
  assert.doesNotMatch(result.stderr, /private-|Error:|stack/);
  assert.equal(calls.filter(call => call.name === 'host').length, 2);
});

test('real entrypoint exits 1 on config failure without inventory calls', t => {
  const { result, calls } = runEntrypoint(t, 'failed');
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    ready: false,
    counts: { host: 0, 'cloud-account': 0, 'cloud-sync-gateway': 0, oss: 0 },
    complete: [],
    incomplete: [],
    failed: ['configuration'],
  });
  assert.match(result.stderr, /Readiness check failed/);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, 'config');
  assert.deepEqual(calls[0].args, ['check', '-o', 'json']);
  assert.doesNotMatch(result.stdout + result.stderr, /private-|Error:|stack/);
});
