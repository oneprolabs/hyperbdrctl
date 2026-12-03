#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const http = require('node:http');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { openInSystemBrowser } = require('./browser-launcher');
const { restrictWindows } = require('../../../scripts/windows-permissions');

const CALLBACK_HOST = '127.0.0.1';
const CALLBACK_TIMEOUT_MS = 10 * 60 * 1000;
const execFileAsync = promisify(execFile);

function validateEndpoint(value) {
  let url;
  try {
    url = new URL(value);
  } catch (_) {
    throw new Error('A valid HyperBDR environment URL is required');
  }
  if (!['http:', 'https:'].includes(url.protocol)
      || url.username || url.password || url.search || url.hash) {
    throw new Error('Environment URL must use HTTP(S) and must not contain credentials, query, or fragment');
  }
  return url.href;
}

function configHome() {
  return process.env.HYPERBDR_WORKFLOW_CONFIG_HOME
    || (process.env.XDG_CONFIG_HOME && path.join(process.env.XDG_CONFIG_HOME, 'hyperbdr-tool'))
    || path.join(os.homedir(), '.config', 'hyperbdr-tool');
}

function statePath() {
  return path.join(configHome(), 'browser-login-state.json');
}

function ensurePrivateDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (process.platform === 'win32') restrictWindows(dir, { directory: true });
  else fs.chmodSync(dir, 0o700);
}

function saveState(file, state) {
  ensurePrivateDir(path.dirname(file));
  const temp = `${file}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  const fd = fs.openSync(temp, 'wx', 0o600);
  try {
    // Apply the Windows ACL before writing the one-time callback URL.
    restrictWindows(temp);
    fs.writeFileSync(fd, `${JSON.stringify(state, null, 2)}\n`);
  } catch (error) {
    fs.closeSync(fd);
    fs.unlinkSync(temp);
    throw error;
  }
  fs.closeSync(fd);
  fs.renameSync(temp, file);
}

async function openInOrca(endpoint, options = {}) {
  try {
    const result = await (options.execFileAsync || execFileAsync)(
      options.command || process.env.ORCA_CLI || 'orca',
      ['goto', '--url', endpoint, '--json'],
      { timeout: 15000, maxBuffer: 16 * 1024, windowsHide: true },
    );
    let response;
    try {
      response = JSON.parse(String(result && result.stdout || '').trim());
    } catch (_) {
      return {
        opened: false,
        mode: 'not_opened',
        reason: 'orca_response_unrecognized',
      };
    }
    if (response.ok === true) {
      return { opened: true, mode: 'orca_embedded_browser' };
    }
    return {
      opened: false,
      mode: 'not_opened',
      reason: response.error && response.error.code === 'browser_unavailable'
        ? 'orca_host_browser_unavailable'
        : 'orca_navigation_failed',
    };
  } catch (error) {
    const detail = `${error && error.message || ''}\n${error && error.stderr || ''}`;
    const oldTerminal = /older version of Orca|new terminal on this host/i.test(detail);
    return {
      opened: false,
      mode: 'not_opened',
      reason: oldTerminal
        ? 'orca_terminal_requires_restart'
        : error && error.code === 'ENOENT' ? 'orca_cli_unavailable' : 'orca_browser_unavailable',
    };
  }
}

function callbackHtml() {
  return `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="referrer" content="no-referrer"><meta name="robots" content="noindex">
<title>HyperBDR Browser Return</title>
<body style="font:16px system-ui,sans-serif;max-width:42rem;margin:4rem auto;padding:0 1rem">
<h1>Returned to the local tool</h1>
<p>The browser round trip is complete. This step does not verify HyperBDR identity, API permissions or login status.</p>
<p>You may close this page and return to the tool conversation.</p></body></html>`;
}

function createCallbackServer(token, onReturn) {
  const expectedPath = `/return/${token}`;
  let consumed = false;
  const server = http.createServer((request, response) => {
    const address = server.address();
    const expectedHost = `${CALLBACK_HOST}:${address.port}`;
    if (request.headers.host !== expectedHost) {
      response.writeHead(421, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
      response.end('Invalid host');
      return;
    }
    if (request.method !== 'GET' || request.url !== expectedPath || consumed) {
      response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
      response.end('Not found');
      return;
    }
    consumed = true;
    response.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
    });
    response.end(callbackHtml());
    onReturn();
  });
  return server;
}

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, CALLBACK_HOST, () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('Unable to determine local callback port'));
        return;
      }
      resolve(address.port);
    });
  });
}

function waitForReturn(server, timeoutMs = CALLBACK_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      server.close();
      reject(new Error('Timed out waiting for the browser return link'));
    }, timeoutMs);
    server.once('browser-return', () => {
      clearTimeout(timer);
      server.close(() => resolve());
    });
  });
}

function isLocalCallbackUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:'
      && url.hostname === CALLBACK_HOST
      && !url.username
      && !url.password
      && !url.search
      && !url.hash
      && /^\/return\/[A-Za-z0-9_-]+$/.test(url.pathname)
      && Number(url.port) > 0
      && Number(url.port) <= 65535;
  } catch (_) {
    return false;
  }
}

async function complete(file = statePath()) {
  if (!fs.existsSync(file)) {
    throw new Error('No browser login is waiting for completion');
  }
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (saved.status !== 'waiting_for_browser_return' || !isLocalCallbackUrl(saved.callback_url)) {
    throw new Error('No valid local browser callback is waiting');
  }

  const response = await fetch(saved.callback_url, {
    signal: AbortSignal.timeout(5000),
    redirect: 'error',
  });
  if (!response.ok) {
    throw new Error(`Local browser callback returned HTTP ${response.status}`);
  }
  await response.arrayBuffer();
  console.log(JSON.stringify({
    status: 'callback_triggered',
    identity_verified: false,
    api_verified: false,
  }));
}

async function login(options = {}) {
  const file = options.stateFile || statePath();
  const endpoint = validateEndpoint(options.endpoint);
  const token = crypto.randomBytes(32).toString('base64url');
  const server = createCallbackServer(token, () => server.emit('browser-return'));
  const port = await listen(server);
  const callbackUrl = `http://${CALLBACK_HOST}:${port}/return/${token}`;
  const startedAt = new Date().toISOString();
  saveState(file, {
    status: 'waiting_for_browser_return',
    endpoint,
    started_at: startedAt,
    callback_url: callbackUrl,
    identity_verified: false,
    api_verified: false,
  });

  let browser = await (options.openInOrca || openInOrca)(endpoint, options.orcaOptions);
  if (!browser.opened) {
    const systemBrowser = await (options.openInSystemBrowser || openInSystemBrowser)(
      endpoint,
      options.systemBrowserOptions,
    );
    browser = {
      ...systemBrowser,
      ...(systemBrowser.opened ? { fallback_from: browser.reason } : {}),
    };
  }
  if (!browser.opened) {
    server.close();
    const failedState = {
      status: 'browser_open_failed',
      endpoint,
      reason: browser.reason,
      completed_at: new Date().toISOString(),
      identity_verified: false,
      api_verified: false,
    };
    saveState(file, failedState);
    console.log(JSON.stringify({
      ...failedState,
      mode: browser.mode,
      instructions: 'Neither Orca nor the system browser could be launched. Login has stopped. Confirm that this runtime has a desktop browser before retrying.',
    }));
    return failedState;
  }

  console.log(JSON.stringify({
    status: 'waiting_for_browser_return',
    endpoint,
    ...browser,
    instructions: browser.mode === 'orca_embedded_browser'
      ? 'Orca was asked to open its built-in browser. Complete the page operation manually.'
      : 'The system default browser was asked to open the page. Complete the operation manually, then return to the conversation and confirm completion.',
    timeout_seconds: Math.floor((options.timeoutMs || CALLBACK_TIMEOUT_MS) / 1000),
    identity_verified: false,
    api_verified: false,
  }));

  try {
    await waitForReturn(server, options.timeoutMs || CALLBACK_TIMEOUT_MS);
  } catch (error) {
    saveState(file, {
      status: 'browser_return_timeout',
      endpoint,
      started_at: startedAt,
      completed_at: new Date().toISOString(),
      identity_verified: false,
      api_verified: false,
    });
    throw error;
  }

  const state = {
    status: 'browser_returned_unverified',
    endpoint,
    started_at: startedAt,
    completed_at: new Date().toISOString(),
    identity_verified: false,
    api_verified: false,
  };
  saveState(file, state);
  console.log(JSON.stringify({ ...state, state_file: file }));
  return state;
}

function status(file = statePath()) {
  if (!fs.existsSync(file)) {
    console.log(JSON.stringify({ status: 'not_started', identity_verified: false, api_verified: false }));
    return;
  }
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  const { callback_url, ...safe } = saved;
  console.log(JSON.stringify({ ...safe, state_file: file }));
}

function clear(file = statePath()) {
  try { fs.rmSync(file, { force: true }); } catch (_) { /* Best effort. */ }
  console.log(JSON.stringify({ status: 'cleared', state_file: file }));
}

async function main() {
  const [command = 'status', ...argv] = process.argv.slice(2);
  if (command === 'login') {
    const urlIndex = argv.indexOf('--url');
    const endpoint = urlIndex >= 0 ? argv[urlIndex + 1] : undefined;
    if (!endpoint) throw new Error('Usage: browser-login.js login --url <environment-url>');
    return login({ endpoint });
  }
  if (command === 'complete') return complete();
  if (command === 'status') return status();
  if (command === 'clear') return clear();
  throw new Error(`Unknown command: ${command}`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`Browser login error: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = {
  CALLBACK_TIMEOUT_MS,
  complete,
  createCallbackServer,
  isLocalCallbackUrl,
  login,
  openInOrca,
  openInSystemBrowser,
  saveState,
  statePath,
  validateEndpoint,
  waitForReturn,
};
