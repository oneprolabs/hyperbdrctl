#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const oauth = require('./oauth-login');

const EXPIRY_SKEW_SECONDS = 60;
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
const SENSITIVE_KEY = /token|secret|password|authorization|cookie|credential|private.?key|access.?key|activation|auth[_:]?(?:key|cert)|signature|(?:^|[_:.-])(?:ak|sk|ddty|kkty)(?:$|[_:.-])|(?:install|setup).*(?:command|cmd)/i;

function sanitizeText(value) {
  return value.replace(/https?:\/\/[^\s"'<>]+/gi, (raw) => {
    try {
      const url = new URL(raw);
      url.username = '';
      url.password = '';
      if (url.search) url.search = '?REDACTED';
      url.hash = '';
      return url.toString();
    } catch (_) { return '[REDACTED URL]'; }
  }).replace(/(?:password|secret|token|authorization|cookie|credential|access[_-]?key(?:[_-]?(?:id|secret))?|auth[_-]?(?:key|cert)|ak|sk|ddty|kkty)\s*(?:=|:|\s)\s*\S+/gi, '[REDACTED]');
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
    if (key === 'allow-write') {
      args.allowWrite = true;
      continue;
    }
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) throw new Error(`Missing value for --${key}`);
    args[key.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())] = next;
    i += 1;
  }
  return args;
}

function readEnv(file) {
  if (!fs.existsSync(file)) return {};
  const values = {};
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!match || line.startsWith('#')) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    values[match[1]] = value;
  }
  return values;
}

function apiConfig(paths) {
  const env = readEnv(paths.env);
  const baseUrl = env.HYPERBDR_API_BASE_URL;
  if (!baseUrl) throw new Error('Set HYPERBDR_API_BASE_URL in the private environment file before using the API adapter');
  return {
    baseUrl: oauth.normalizeBaseUrl(baseUrl),
    verifyPath: env.HYPERBDR_API_VERIFY_PATH || '',
  };
}

function validateApiPath(apiPath) {
  if (typeof apiPath !== 'string' || !apiPath.startsWith('/') || apiPath.startsWith('//') || apiPath.includes('\\')) {
    throw new Error('API path must be an absolute /api/... or /hypermotion/... path on the configured endpoint');
  }
  if (apiPath.includes('#')) throw new Error('API path must not contain a fragment');
  const rawPath = apiPath.split('?', 1)[0];
  if (rawPath.split('/').some((part) => {
    try { return decodeURIComponent(part) === '..'; } catch (_) { return true; }
  })) {
    throw new Error('API path must not contain traversal segments');
  }
  const parsed = new URL(apiPath, 'https://adapter.invalid');
  if (!/^\/(api|hypermotion)\//.test(parsed.pathname)) {
    throw new Error('API path must start with /api/ or /hypermotion/');
  }
  return `${parsed.pathname}${parsed.search}`;
}

function sanitize(value) {
  if (typeof value === 'string') return sanitizeText(value);
  if (Array.isArray(value)) return value.map(sanitize);
  if (!value || typeof value !== 'object') return value;
  const output = Object.create(null);
  for (const [key, item] of Object.entries(value)) {
    output[key] = SENSITIVE_KEY.test(key) ? '[REDACTED]' : sanitize(item);
  }
  return output;
}

async function lockRefresh(paths, refreshFn, now = () => Date.now(), rejectedToken = null) {
  const lockPath = `${paths.session}.refresh.lock`;
  const deadline = now() + 75_000;
  while (true) {
    try {
      const fd = fs.openSync(lockPath, 'wx', 0o600);
      try {
        const current = oauth.loadSession(paths);
        if (!current) throw new Error('No OAuth session exists; log in again');
        const tokenWasRotated = rejectedToken && current.access_token !== rejectedToken;
        if (tokenWasRotated || (!rejectedToken
          && current.expires_at > Math.floor(now() / 1000) + EXPIRY_SKEW_SECONDS)) return current;
        return await refreshFn(paths, current);
      } finally {
        fs.closeSync(fd);
        fs.rmSync(lockPath, { force: true });
      }
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      try {
        const stat = fs.statSync(lockPath);
        if (now() - stat.mtimeMs > 120_000) {
          fs.rmSync(lockPath, { force: true });
          continue;
        }
      } catch (_) {
        continue;
      }
      if (now() >= deadline) throw new Error('Timed out waiting for another OAuth token refresh');
      await delay(100);
    }
  }
}

async function validSession(paths, refreshFn = oauth.refreshSession, now = () => Date.now()) {
  const session = oauth.loadSession(paths);
  if (!session) throw new Error('No OAuth session; run oauth-login.js login first');
  if (session.expires_at > Math.floor(now() / 1000) + EXPIRY_SKEW_SECONDS) return session;
  if (!session.refresh_token) throw new Error('OAuth access token expired and no refresh token is available; log in again');
  return lockRefresh(paths, refreshFn, now);
}

async function sendRequest({ fetchImpl, baseUrl, apiPath, method, body, token }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  try {
    const response = await fetchImpl(new URL(apiPath, `${baseUrl}/`), {
      method,
      headers: {
        accept: 'application/json',
        'X-Auth-Token': token,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      redirect: 'manual',
      signal: controller.signal,
    });
    if (response.status >= 300 && response.status < 400) {
      throw new Error(`API endpoint returned HTTP ${response.status}; redirects are not followed`);
    }
    let text;
    if (response.body && response.body[Symbol.asyncIterator]) {
      const chunks = [];
      let size = 0;
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > MAX_RESPONSE_BYTES) {
          controller.abort();
          throw new Error('API response exceeded the 8 MiB limit');
        }
        chunks.push(Buffer.from(chunk));
      }
      text = Buffer.concat(chunks).toString('utf8');
    } else {
      text = await response.text();
    }
    if (Buffer.byteLength(text) > MAX_RESPONSE_BYTES) throw new Error('API response exceeded the 8 MiB limit');
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (_) { /* non-JSON body is omitted */ }
    return { status: response.status, data: data === null ? null : sanitize(data) };
  } finally {
    clearTimeout(timer);
  }
}

async function requestApi(options) {
  const paths = options.paths || oauth.sessionPaths();
  const config = options.config || apiConfig(paths);
  const apiPath = validateApiPath(options.apiPath);
  const method = (options.method || 'GET').toUpperCase();
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    throw new Error('Supported methods are GET, POST, PUT, PATCH, and DELETE');
  }
  if (method !== 'GET' && !options.allowWrite) {
    throw new Error(`Refusing ${method}; obtain explicit user confirmation, then pass --allow-write`);
  }
  const baseUrl = config.baseUrl;
  const session = await validSession(paths, options.refreshFn, options.now);
  if (!session.api_base_url || oauth.normalizeBaseUrl(session.api_base_url) !== baseUrl) {
    throw new Error('OAuth session is not bound to the configured API base URL; log in again after setting HYPERBDR_API_BASE_URL');
  }

  const fetchImpl = options.fetchImpl || fetch;
  let result = await sendRequest({
    fetchImpl, baseUrl, apiPath, method, body: options.body, token: session.access_token,
  });
  if (result.status === 401 && method === 'GET') {
    if (!session.refresh_token) throw new Error('API returned HTTP 401 and no refresh token is available; log in again');
    const refreshed = await lockRefresh(
      paths,
      options.refreshFn || oauth.refreshSession,
      options.now,
      session.access_token,
    );
    result = await sendRequest({
      fetchImpl, baseUrl, apiPath, method, body: options.body, token: refreshed.access_token,
    });
  }
  return { endpoint: new URL(baseUrl).origin, path: new URL(apiPath, `${baseUrl}/`).pathname, method, ...result };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const command = args._[0] || 'request';
  const paths = oauth.sessionPaths();
  const config = apiConfig(paths);
  let apiPath = args.path;
  let method = args.method || 'GET';
  if (command === 'verify') {
    if (!config.verifyPath) throw new Error('Set HYPERBDR_API_VERIFY_PATH to a confirmed read-only API route before verification');
    apiPath = config.verifyPath;
    method = 'GET';
  } else if (command !== 'request') {
    throw new Error(`Unknown command: ${command}`);
  }
  if (!apiPath) throw new Error('Missing --path');
  let body;
  if (args.bodyFile) {
    const raw = args.bodyFile === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(path.resolve(args.bodyFile), 'utf8');
    body = JSON.parse(raw);
  }
  const result = await requestApi({
    paths,
    config,
    apiPath,
    method,
    body,
    allowWrite: Boolean(args.allowWrite),
  });
  console.log(JSON.stringify(result));
  if (result.status < 200 || result.status >= 300) process.exitCode = 1;
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`API adapter error: ${error instanceof SyntaxError ? 'Invalid JSON input' : sanitizeText(error.message)}`);
    process.exitCode = 1;
  });
}

module.exports = {
  apiConfig,
  requestApi,
  sanitize,
  validateApiPath,
};
