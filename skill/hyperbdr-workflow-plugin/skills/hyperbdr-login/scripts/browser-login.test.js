'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { once } = require('node:events');
const http = require('node:http');
const browserLogin = require('./browser-login');

async function startCallback(token, onReturn = () => {}) {
  const server = browserLogin.createCallbackServer(token, onReturn);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  return {
    server,
    url: `http://127.0.0.1:${port}/return/${token}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

function getWithHost(url, host) {
  return new Promise((resolve, reject) => {
    const request = http.get(url, { headers: { host } }, (response) => {
      response.resume();
      response.on('end', () => resolve(response));
    });
    request.on('error', reject);
  });
}

test('browser callback only acknowledges the one-time local return and never claims authentication', async () => {
  let returned = 0;
  const callback = await startCallback('one-time-random-token', () => { returned += 1; });
  try {
    const response = await fetch(callback.url);
    const body = await response.text();
    assert.equal(response.status, 200);
    assert.match(body, /does not verify HyperBDR identity/);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(returned, 1);

    const replay = await fetch(callback.url);
    assert.equal(replay.status, 404);
    assert.equal(returned, 1);
  } finally {
    await callback.close();
  }
});

test('callback rejects wrong path, method, and Host header without consuming the nonce', async () => {
  let returned = 0;
  const callback = await startCallback('valid-token', () => { returned += 1; });
  try {
    const base = new URL(callback.url);
    const wrongPath = await fetch(new URL('/return/wrong-token', base));
    assert.equal(wrongPath.status, 404);

    const wrongMethod = await fetch(callback.url, { method: 'POST' });
    assert.equal(wrongMethod.status, 404);

    const wrongHost = await getWithHost(callback.url, 'attacker.example');
    assert.equal(wrongHost.statusCode, 421);
    assert.equal(returned, 0);

    const valid = await fetch(callback.url);
    assert.equal(valid.status, 200);
    assert.equal(returned, 1);
  } finally {
    await callback.close();
  }
});

test('saved return state is private and explicitly remains unverified', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-browser-login-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'private', 'browser-login-state.json');
  browserLogin.saveState(file, {
    status: 'browser_returned_unverified',
    endpoint: 'https://hyperbdr.com',
    identity_verified: false,
    api_verified: false,
  });
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(saved.status, 'browser_returned_unverified');
  assert.equal(saved.identity_verified, false);
  assert.equal(saved.api_verified, false);
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(path.dirname(file)).mode & 0o777, 0o700);
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  }
});

test('complete triggers only the private loopback callback after user confirmation', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-browser-complete-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let returned = 0;
  const callback = await startCallback('completion-token', () => { returned += 1; });
  const stateFile = path.join(dir, 'private', 'browser-login-state.json');
  browserLogin.saveState(stateFile, {
    status: 'waiting_for_browser_return',
    callback_url: callback.url,
    identity_verified: false,
    api_verified: false,
  });
  const originalLog = console.log;
  const output = [];
  console.log = (line) => output.push(JSON.parse(line));
  try {
    await browserLogin.complete(stateFile);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(returned, 1);
    assert.deepEqual(output[0], {
      status: 'callback_triggered',
      identity_verified: false,
      api_verified: false,
    });
  } finally {
    console.log = originalLog;
    await callback.close();
  }
});

test('complete rejects non-loopback or malformed callback URLs', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-browser-invalid-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const stateFile = path.join(dir, 'browser-login-state.json');
  assert.equal(browserLogin.isLocalCallbackUrl('http://127.0.0.1:1234/return/random_token'), true);
  for (const url of [
    'http://localhost:1234/return/token',
    'http://127.0.0.2:1234/return/token',
    'https://127.0.0.1:1234/return/token',
    'http://127.0.0.1:1234/return/token?next=https://attacker.example',
    'http://127.0.0.1:1234/other/token',
  ]) {
    assert.equal(browserLogin.isLocalCallbackUrl(url), false, url);
  }
  browserLogin.saveState(stateFile, {
    status: 'waiting_for_browser_return',
    callback_url: 'http://attacker.example/return/token',
  });
  await assert.rejects(browserLogin.complete(stateFile), /No valid local browser callback/);
});

test('environment endpoint must be a clean HTTP(S) URL', () => {
  assert.equal(browserLogin.validateEndpoint('https://bdr.example.test:10443/'), 'https://bdr.example.test:10443/');
  assert.equal(browserLogin.validateEndpoint('http://192.0.2.10:5000/v3'), 'http://192.0.2.10:5000/v3');
  for (const endpoint of [
    'not a URL',
    'ftp://bdr.example.test/',
    'https://user:pass@bdr.example.test/',
    'https://bdr.example.test/?token=secret',
    'https://bdr.example.test/#fragment',
  ]) {
    assert.throws(() => browserLogin.validateEndpoint(endpoint), undefined, endpoint);
  }
});

test('Orca browser launcher uses argv without a shell and never leaks command output', async () => {
  let invocation;
  const result = await browserLogin.openInOrca('https://hyperbdr.com/', {
    command: '/test/orca',
    execFileAsync: async (...args) => {
      invocation = args;
      return { stdout: '{"ok":true}', stderr: 'private runtime output' };
    },
  });
  assert.deepEqual(result, { opened: true, mode: 'orca_embedded_browser' });
  assert.deepEqual(invocation.slice(0, 2), [
    '/test/orca',
    ['goto', '--url', 'https://hyperbdr.com/', '--json'],
  ]);
  assert.equal(invocation[2].shell, undefined);
});

test('Orca browser launcher reports unavailable without claiming it opened', async () => {
  const result = await browserLogin.openInOrca('https://hyperbdr.com/', {
    execFileAsync: async () => { throw Object.assign(new Error('not found'), { code: 'ENOENT' }); },
  });
  assert.deepEqual(result, {
    opened: false,
    mode: 'not_opened',
    reason: 'orca_cli_unavailable',
  });
});

test('Orca browser_unavailable response does not claim navigation succeeded', async () => {
  const result = await browserLogin.openInOrca('https://hyperbdr.com/', {
    execFileAsync: async () => ({
      stdout: JSON.stringify({
        ok: false,
        error: { code: 'browser_unavailable', message: 'Browser automation is unavailable on this host.' },
      }),
      stderr: '',
    }),
  });
  assert.deepEqual(result, {
    opened: false,
    mode: 'not_opened',
    reason: 'orca_host_browser_unavailable',
  });
});

test('Orca browser launcher treats an unrecognized success response as unverified', async () => {
  const result = await browserLogin.openInOrca('https://hyperbdr.com/', {
    execFileAsync: async () => ({ stdout: 'unexpected output', stderr: '' }),
  });
  assert.equal(result.opened, false);
  assert.equal(result.reason, 'orca_response_unrecognized');
});

test('Orca orchestration-only terminal gets an actionable restart reason', async () => {
  const result = await browserLogin.openInOrca('https://hyperbdr.com/', {
    execFileAsync: async () => {
      throw Object.assign(new Error('older version of Orca'), {
        stderr: 'Run other orca commands in a new terminal on this host.',
      });
    },
  });
  assert.equal(result.opened, false);
  assert.equal(result.reason, 'orca_terminal_requires_restart');
});

test('system browser launcher uses platform commands and argument-safe execution', async () => {
  const calls = [];
  const launcher = require('./browser-launcher');
  const url = 'https://hyperbdr.com/path?a=one&b=two';
  const result = await launcher.openInSystemBrowser(url, {
    platform: 'linux',
    execFileAsync: async (...args) => { calls.push(args); return {}; },
  });
  assert.deepEqual(result, { opened: true, mode: 'system_browser' });
  assert.equal(calls[0][0], 'xdg-open');
  assert.deepEqual(calls[0][1], [url]);
  assert.equal(calls[0][2].shell, undefined);

  const windows = launcher.platformCommand('win32');
  assert.equal(windows.command, 'powershell.exe');
  assert.match(windows.args.join(' '), /Start-Process/);
});

test('login waits for host-native browser confirmation and persists an unverified return', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-browser-flow-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const stateFile = path.join(dir, 'browser-login-state.json');
  const endpoint = 'https://test-bdr.example.test:10443/';
  const originalLog = console.log;
  const output = [];
  console.log = (line) => output.push(JSON.parse(line));
  try {
    const pending = browserLogin.login({
      endpoint,
      stateFile,
      timeoutMs: 5000,
      openInOrca: async () => ({ opened: true, mode: 'orca_embedded_browser' }),
    });
    while (!output.length) await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(output[0].callback_url, undefined);
    assert.equal(output[0].endpoint, endpoint);
    assert.equal(output[0].opened, true);
    assert.equal(output[0].mode, 'orca_embedded_browser');
    await browserLogin.complete(stateFile);
    const result = await pending;
    assert.equal(result.status, 'browser_returned_unverified');
    assert.equal(result.endpoint, endpoint);
    assert.equal(result.identity_verified, false);
    assert.equal(result.api_verified, false);
    assert.equal(JSON.parse(fs.readFileSync(stateFile, 'utf8')).status, 'browser_returned_unverified');
  } finally {
    console.log = originalLog;
  }
});

test('login falls back to system browser when Orca browser is unavailable', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-browser-unavailable-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const stateFile = path.join(dir, 'browser-login-state.json');
  const originalLog = console.log;
  const output = [];
  console.log = (line) => output.push(JSON.parse(line));
  try {
    const pending = browserLogin.login({
      endpoint: 'https://test-bdr.example.test:10443/',
      stateFile,
      timeoutMs: 60000,
      openInOrca: async () => ({
        opened: false,
        mode: 'not_opened',
        reason: 'orca_host_browser_unavailable',
      }),
      openInSystemBrowser: async () => ({ opened: true, mode: 'system_browser' }),
    });
    while (!output.length) await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(output[0].mode, 'system_browser');
    assert.match(output[0].instructions, /system default browser/);
    await browserLogin.complete(stateFile);
    const result = await pending;
    assert.equal(result.status, 'browser_returned_unverified');
    assert.equal(result.identity_verified, false);
    assert.equal(result.api_verified, false);
    assert.equal(output[0].endpoint, 'https://test-bdr.example.test:10443/');
  } finally {
    console.log = originalLog;
  }
});
