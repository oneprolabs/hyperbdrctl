#!/usr/bin/env node
'use strict';

/*
 * HyperBDR OAuth foundation:
 * - Authorization Code + PKCE
 * - loopback callback bound to 127.0.0.1
 * - state validation and one-shot callback
 * - encrypted local session persistence
 * - shared session helpers for the OAuth API adapter
 *
 * The bundled hyperbdrctl has no public token-injection command. API access is
 * provided by the separate adapter, not by modifying the CLI token cache.
 */

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const http = require('node:http');
const { restrictWindows } = require('../../../scripts/windows-permissions');

const DEFAULT_SCOPE = 'openid profile offline_access';
const CALLBACK_HOST = '127.0.0.1';
const CALLBACK_TIMEOUT_MS = 5 * 60 * 1000;

function fail(message) {
  console.error(`OAuth error: ${message}`);
  process.exitCode = 1;
}

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const value = argv[i];
    if (!value.startsWith('--')) {
      args._.push(value);
      continue;
    }
    const key = value.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) throw new Error(`Missing value for --${key}`);
    args[key.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())] = next;
    i += 1;
  }
  return args;
}

function configHome() {
  return process.env.HYPERBDR_WORKFLOW_CONFIG_HOME
    || process.env.XDG_CONFIG_HOME && path.join(process.env.XDG_CONFIG_HOME, 'hyperbdr-tool')
    || path.join(os.homedir(), '.config', 'hyperbdr-tool');
}

function sessionPaths() {
  const home = configHome();
  return {
    home,
    env: path.join(home, 'environment.env'),
    session: path.join(home, 'oauth-session.json.enc'),
    key: path.join(home, 'oauth-session.key'),
  };
}

function readEnv(file) {
  if (!fs.existsSync(file)) return {};
  const result = {};
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    result[match[1]] = value;
  }
  return result;
}

function ensurePrivateDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stat = fs.lstatSync(dir);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('OAuth directory must not be a symlink');
  restrictWindows(dir, { directory: true });
  fs.chmodSync(dir, 0o700);
}

function protectPrivateFile(file) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) {
    throw new Error('OAuth file must be a regular, unlinked private file');
  }
  restrictWindows(file);
  fs.chmodSync(file, 0o600);
}

function writePrivate(file, contents) {
  const temp = `${file}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  try {
    fs.closeSync(fs.openSync(temp, 'wx', 0o600));
    protectPrivateFile(temp);
    fs.writeFileSync(temp, contents, { flag: 'r+' });
    if (fs.existsSync(file)) protectPrivateFile(file);
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

function getKey(paths) {
  if (process.env.HYPERBDR_OAUTH_TOKEN_KEY) {
    const raw = Buffer.from(process.env.HYPERBDR_OAUTH_TOKEN_KEY, 'base64');
    if (raw.length !== 32) throw new Error('HYPERBDR_OAUTH_TOKEN_KEY must be a base64-encoded 32-byte key');
    return raw;
  }
  ensurePrivateDir(paths.home);
  if (fs.existsSync(paths.key)) {
    protectPrivateFile(paths.key);
    const raw = fs.readFileSync(paths.key);
    if (raw.length !== 32) throw new Error(`Invalid OAuth key file: ${paths.key}`);
    return raw;
  }
  const key = crypto.randomBytes(32);
  // Exclusive creation prevents concurrent sessions from replacing each other's key.
  try {
    fs.closeSync(fs.openSync(paths.key, 'wx', 0o600));
    protectPrivateFile(paths.key);
    fs.writeFileSync(paths.key, key, { flag: 'r+' });
    return key;
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    protectPrivateFile(paths.key);
    const existing = fs.readFileSync(paths.key);
    if (existing.length !== 32) throw new Error('OAuth key initialization is incomplete; retry login');
    return existing;
  }
}

function encrypt(value, key) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return JSON.stringify({
    version: 1,
    algorithm: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  });
}

function decrypt(raw, key) {
  const envelope = JSON.parse(raw);
  if (envelope.version !== 1 || envelope.algorithm !== 'aes-256-gcm') {
    throw new Error('Unsupported OAuth session format');
  }
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(envelope.iv, 'base64'),
  );
  decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
  return JSON.parse(Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8'));
}

function saveSession(paths, session) {
  ensurePrivateDir(paths.home);
  writePrivate(paths.session, encrypt(session, getKey(paths)));
}

function loadSession(paths) {
  if (!fs.existsSync(paths.session)) return null;
  ensurePrivateDir(paths.home);
  protectPrivateFile(paths.session);
  return decrypt(fs.readFileSync(paths.session, 'utf8'), getKey(paths));
}

function httpRequest(url, options = {}, body = null) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const transport = target.protocol === 'https:' ? require('node:https') : http;
    const request = transport.request(target, {
      method: options.method || 'GET',
      headers: options.headers || {},
      timeout: 30_000,
    }, (response) => {
      const chunks = [];
      let size = 0;
      response.on('error', reject);
      response.on('data', (chunk) => {
        size += chunk.length;
        if (size > 1024 * 1024) response.destroy(new Error('OAuth response exceeds 1 MiB'));
        else chunks.push(chunk);
      });
      response.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = text ? JSON.parse(text) : null; } catch (_) { /* non-JSON response */ }
        if (response.statusCode < 200 || response.statusCode >= 300) {
          reject(new Error(`HTTP ${response.statusCode} from ${target.origin}${target.pathname}`));
          return;
        }
        resolve({ statusCode: response.statusCode, headers: response.headers, text, json });
      });
    });
    request.on('timeout', () => request.destroy(new Error('OAuth request timed out')));
    request.on('error', reject);
    if (body) request.write(body);
    request.end();
  });
}

function formBody(values) {
  return new URLSearchParams(values).toString();
}

function validateHttpsUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('OAuth endpoints must use HTTPS without credentials, query, or fragment');
  }
  return url.toString().replace(/\/+$/, '');
}

async function discover(issuer) {
  const normalized = validateHttpsUrl(issuer);
  const response = await httpRequest(`${normalized}/.well-known/openid-configuration`);
  if (!response.json || !response.json.authorization_endpoint || !response.json.token_endpoint) {
    throw new Error('OIDC discovery response lacks authorization_endpoint or token_endpoint');
  }
  if (response.json.issuer !== normalized) throw new Error('OIDC issuer mismatch');
  for (const key of ['authorization_endpoint', 'token_endpoint', 'revocation_endpoint']) {
    if (response.json[key]) validateHttpsUrl(response.json[key]);
  }
  return { ...response.json, issuer: normalized };
}

function callbackPage(message, success) {
  const color = success ? '#166534' : '#991b1b';
  const safe = message.replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[char]));
  return `<!doctype html><meta charset="utf-8"><title>HyperBDR OAuth</title>
    <body style="font-family:sans-serif"><h2 style="color:${color}">${safe}</h2>
    <p>You can close this window.</p></body>`;
}

function waitForCallback(server, state) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      server.close();
      reject(new Error('OAuth callback timed out'));
    }, CALLBACK_TIMEOUT_MS);
    server.once('cancel-callback', () => {
      clearTimeout(timer);
      server.close();
      reject(new Error('OAuth authorization cancelled'));
    });
    server.on('request', (request, response) => {
      try {
        if (request.method !== 'GET'
            || request.headers.host !== `${CALLBACK_HOST}:${server.address().port}`) {
          response.writeHead(400);
          response.end('Invalid callback request');
          return;
        }
        const requestUrl = new URL(request.url, `http://${CALLBACK_HOST}`);
        if (requestUrl.pathname !== '/oauth/callback') {
          response.writeHead(404);
          response.end('Not found');
          return;
        }
        if (requestUrl.searchParams.get('state') !== state) {
          response.writeHead(400, { 'content-type': 'text/html; charset=utf-8' });
          response.end(callbackPage('OAuth state validation failed.', false));
          clearTimeout(timer);
          server.close();
          reject(new Error('OAuth state validation failed'));
          return;
        }
        const error = requestUrl.searchParams.get('error');
        if (error) {
          response.writeHead(400, { 'content-type': 'text/html; charset=utf-8' });
          response.end(callbackPage('OAuth authorization failed.', false));
          clearTimeout(timer);
          server.close();
          reject(new Error('OAuth authorization failed'));
          return;
        }
        const code = requestUrl.searchParams.get('code');
        if (!code) throw new Error('OAuth callback did not contain an authorization code');
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        response.end(callbackPage('HyperBDR login completed.', true));
        clearTimeout(timer);
        server.close();
        resolve(code);
      } catch (error) {
        response.writeHead(400, { 'content-type': 'text/html; charset=utf-8' });
        response.end(callbackPage('OAuth callback was invalid.', false));
        clearTimeout(timer);
        server.close();
        reject(error);
      }
    });
  });
}

async function listenLoopback(server) {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, CALLBACK_HOST, resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Unable to determine callback port');
  return address.port;
}

async function login(args, options = {}) {
  const paths = options.paths || sessionPaths();
  const env = readEnv(args.config || paths.env);
  const issuer = args.issuer || env.HYPERBDR_OAUTH_ISSUER || env.HYPERBDR_HOST;
  const apiBaseUrl = env.HYPERBDR_API_BASE_URL || '';
  const clientId = args.clientId || env.HYPERBDR_OAUTH_CLIENT_ID;
  const scope = args.scope || env.HYPERBDR_OAUTH_SCOPE || DEFAULT_SCOPE;
  if (!issuer) throw new Error('Missing OAuth issuer; use --issuer or HYPERBDR_OAUTH_ISSUER');
  if (!clientId) throw new Error('Missing OAuth client ID; use --client-id or HYPERBDR_OAUTH_CLIENT_ID');

  const metadata = await (options.discover || discover)(issuer);
  const state = crypto.randomBytes(32).toString('base64url');
  const codeVerifier = crypto.randomBytes(48).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  const server = http.createServer();
  const port = await listenLoopback(server);
  const redirectUri = `http://${CALLBACK_HOST}:${port}/oauth/callback`;
  const authorizationUrl = new URL(metadata.authorization_endpoint);
  authorizationUrl.search = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    scope,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  }).toString();

  const pendingCallback = waitForCallback(server, state);
  // Private-file preparation can fail before the callback is awaited.
  pendingCallback.catch(() => {});
  const authorizationFile = path.join(paths.home, `oauth-authorization-${crypto.randomBytes(8).toString('hex')}.json`);
  let code;
  try {
    ensurePrivateDir(paths.home);
    writePrivate(authorizationFile, `${JSON.stringify({
      authorization_url: authorizationUrl.toString(),
      expires_at: new Date(Date.now() + CALLBACK_TIMEOUT_MS).toISOString(),
    }, null, 2)}\n`);
    console.log(JSON.stringify({
      status: 'waiting_for_browser_authorization',
      issuer: metadata.issuer,
      browser_mode: 'manual_browser',
      opened: false,
      authorization_file: authorizationFile,
      instructions: 'Read the private authorization file locally and open its authorization_url yourself on this machine. Do not paste the file contents into chat or logs. The plugin does not launch or navigate browsers.',
      timeout_seconds: CALLBACK_TIMEOUT_MS / 1000,
      identity_verified: false,
      api_verified: false,
    }));
    code = await pendingCallback;
  } finally {
    server.emit('cancel-callback');
    fs.rmSync(authorizationFile, { force: true });
  }
  const response = await (options.httpRequest || httpRequest)(metadata.token_endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
  }, formBody({
    grant_type: 'authorization_code',
    client_id: clientId,
    code,
    redirect_uri: redirectUri,
    code_verifier: codeVerifier,
  }));
  if (!response.json || !response.json.access_token) {
    throw new Error('OAuth token response did not contain access_token');
  }
  const token = response.json;
  const now = Math.floor(Date.now() / 1000);
  saveSession(paths, {
    issuer: metadata.issuer,
    api_base_url: apiBaseUrl ? normalizeBaseUrl(apiBaseUrl) : null,
    client_id: clientId,
    scope,
    token_type: token.token_type || 'Bearer',
    access_token: token.access_token,
    refresh_token: token.refresh_token || null,
    id_token: token.id_token || null,
    expires_at: now + Number(token.expires_in || 3600),
    saved_at: now,
  });
  console.log(JSON.stringify({
    status: 'authenticated',
    issuer: metadata.issuer,
    session_file: paths.session,
    refresh_supported: Boolean(token.refresh_token),
    expires_at: now + Number(token.expires_in || 3600),
  }));
}

function normalizeBaseUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('API base URL must be HTTPS and must not contain credentials, query, or fragment');
  }
  return url.toString().replace(/\/+$/, '');
}

async function refreshSession(paths, currentSession) {
  const session = currentSession || loadSession(paths);
  if (!session || !session.refresh_token) throw new Error('No refreshable OAuth session exists');
  const metadata = await discover(session.issuer);
  const response = await httpRequest(metadata.token_endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
  }, formBody({
    grant_type: 'refresh_token',
    client_id: session.client_id,
    refresh_token: session.refresh_token,
  }));
  if (!response.json || !response.json.access_token) throw new Error('Refresh response did not contain access_token');
  const token = response.json;
  const now = Math.floor(Date.now() / 1000);
  saveSession(paths, {
    ...session,
    token_type: token.token_type || session.token_type || 'Bearer',
    access_token: token.access_token,
    refresh_token: token.refresh_token || session.refresh_token,
    id_token: token.id_token || session.id_token || null,
    expires_at: now + Number(token.expires_in || 3600),
    saved_at: now,
  });
  return loadSession(paths);
}

async function refresh() {
  const paths = sessionPaths();
  const session = await refreshSession(paths);
  console.log(JSON.stringify({ status: 'refreshed', issuer: session.issuer, expires_at: session.expires_at }));
}

function status() {
  const paths = sessionPaths();
  const session = loadSession(paths);
  if (!session) {
    console.log(JSON.stringify({ status: 'logged_out', session_file: paths.session }));
    return;
  }
  const now = Math.floor(Date.now() / 1000);
  console.log(JSON.stringify({
    status: session.expires_at > now ? 'authenticated' : 'access_token_expired',
    issuer: session.issuer,
    session_file: paths.session,
    expires_at: session.expires_at,
    refresh_supported: Boolean(session.refresh_token),
  }));
}

async function logout() {
  const paths = sessionPaths();
  const session = loadSession(paths);
  if (session && session.issuer) {
    try {
      const metadata = await discover(session.issuer);
      if (metadata.revocation_endpoint && session.refresh_token) {
        await httpRequest(metadata.revocation_endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
        }, formBody({
          token: session.refresh_token,
          token_type_hint: 'refresh_token',
          client_id: session.client_id,
        }));
      }
    } catch (_) {
      // Local deletion still proceeds; the server-side token may expire or be revoked later.
    }
  }
  for (const file of [paths.session, paths.key]) {
    try { fs.rmSync(file, { force: true }); } catch (_) { /* best effort */ }
  }
  console.log(JSON.stringify({ status: 'logged_out', session_file: paths.session }));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const command = args._[0] || 'status';
  if (command === 'login') return login(args);
  if (command === 'refresh') return refresh();
  if (command === 'status') return status();
  if (command === 'logout') return logout();
  throw new Error(`Unknown command: ${command}`);
}

if (require.main === module) {
  main().catch((error) => fail(error.message));
}

module.exports = {
  discover,
  login,
  loadSession,
  normalizeBaseUrl,
  refreshSession,
  saveSession,
  sessionPaths,
  validateHttpsUrl,
};
