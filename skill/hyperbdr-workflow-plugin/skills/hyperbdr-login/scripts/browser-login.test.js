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

test('browser launcher module and public launch helpers are removed', () => {
  assert.equal(fs.existsSync(path.join(__dirname, 'browser-launcher.js')), false);
  assert.equal(browserLogin.openInOrca, undefined);
  assert.equal(browserLogin.openInSystemBrowser, undefined);
});

test('manual login never invokes launch hooks and persists an unverified return', async (t) => {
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
      openInOrca: async () => { assert.fail('Orca must not be invoked'); },
      openInSystemBrowser: async () => { assert.fail('System browser must not be invoked'); },
    });
    while (!output.length) await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(output[0].callback_url, undefined);
    assert.equal(output[0].endpoint, endpoint);
    assert.equal(output[0].opened, false);
    assert.equal(output[0].mode, 'manual_browser');
    assert.equal(output[0].identity_verified, false);
    assert.equal(output[0].api_verified, false);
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

test('manual login times out without claiming completion or exposing callback URLs', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-browser-timeout-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const stateFile = path.join(dir, 'browser-login-state.json');
  const originalLog = console.log;
  const output = [];
  console.log = (line) => output.push(JSON.parse(line));
  try {
    await assert.rejects(browserLogin.login({
      endpoint: 'https://test-bdr.example.test:10443/',
      stateFile,
      timeoutMs: 25,
    }), /Timed out/);
    const saved = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    assert.equal(saved.status, 'browser_return_timeout');
    assert.equal(saved.identity_verified, false);
    assert.equal(saved.api_verified, false);
    assert.equal(saved.callback_url, undefined);
    assert.equal(output[0].opened, false);
    assert.equal(output[0].mode, 'manual_browser');
    assert.equal(output[0].callback_url, undefined);
  } finally {
    console.log = originalLog;
  }
});
