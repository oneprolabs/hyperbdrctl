'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const oauth = require('./oauth-login');
const adapter = require('./hyperbdr-api-adapter');

test('redacts credential aliases, signed URLs and embedded commands', () => {
  const safe = adapter.sanitize({
    ak: 'alias-access', sk: 'alias-secret', DDTY: 'license-secret',
    nested: [{ 'target:SK': 'nested-secret' }],
    install_url: 'https://user:pass@example.test/install?X-Amz-Signature=url-secret',
    message: 'curl https://example.test/install?token=command-secret --password inline-secret',
    install_command: 'arbitrary-sensitive-command',
    name: 'keep-name', status: 200,
  });
  const text = JSON.stringify(safe);
  for (const value of ['alias-access', 'alias-secret', 'license-secret', 'nested-secret',
    'user:pass', 'url-secret', 'command-secret', 'inline-secret', 'arbitrary-sensitive-command']) {
    assert.equal(text.includes(value), false, value);
  }
  assert.equal(safe.name, 'keep-name');
  assert.equal(safe.status, 200);
});

test('response size is bounded while streaming rather than after buffering', async t => {
  const { paths } = fixture(t);
  let chunks = 0;
  let aborted = false;
  await assert.rejects(adapter.requestApi({
    paths, apiPath: '/api/v2/large',
    fetchImpl: async (_url, options) => {
      options.signal.addEventListener('abort', () => { aborted = true; });
      return {
        status: 200,
        body: (async function* () {
          for (let i = 0; i < 100; i++) {
            chunks++;
            yield Buffer.alloc(1024 * 1024);
          }
        }()),
        text() { throw new Error('unbounded text() must not be used'); },
      };
    },
  }), /8 MiB/);
  assert.equal(chunks, 9);
  assert.equal(aborted, true);
});

function fixture(t, overrides = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-api-adapter-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const paths = {
    home,
    env: path.join(home, 'environment.env'),
    session: path.join(home, 'oauth-session.json.enc'),
    key: path.join(home, 'oauth-session.key'),
  };
  fs.writeFileSync(paths.env, [
    'HYPERBDR_API_BASE_URL="https://api.example.test"',
    'HYPERBDR_API_VERIFY_PATH="/api/v2/confirmedReadRoute"',
  ].join('\n'));
  const session = {
    issuer: 'https://login.example.test',
    api_base_url: 'https://api.example.test',
    client_id: 'public-client',
    scope: 'openid offline_access',
    token_type: 'Bearer',
    access_token: 'access-secret-value',
    refresh_token: 'refresh-secret-value',
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    ...overrides,
  };
  oauth.saveSession(paths, session);
  return { paths, session };
}

test('GET uses the CLI-confirmed X-Auth-Token header and redacts sensitive response fields', async (t) => {
  const { paths } = fixture(t);
  let request;
  const result = await adapter.requestApi({
    paths,
    apiPath: '/api/v2/confirmedReadRoute?page=1',
    fetchImpl: async (url, options) => {
      request = { url: String(url), options };
      return new Response(JSON.stringify({
        data: { count: 3, access_token: 'never-return-this', nested: [{ password: 'hidden' }] },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  });
  assert.equal(request.options.headers['X-Auth-Token'], 'access-secret-value');
  assert.equal(request.url, 'https://api.example.test/api/v2/confirmedReadRoute?page=1');
  assert.equal(result.data.data.count, 3);
  assert.equal(result.data.data.access_token, '[REDACTED]');
  assert.equal(result.data.data.nested[0].password, '[REDACTED]');
  assert.equal(JSON.stringify(result).includes('access-secret-value'), false);
  assert.equal(JSON.stringify(result).includes('refresh-secret-value'), false);
});

test('non-GET requests require the explicit write gate', async (t) => {
  const { paths } = fixture(t);
  await assert.rejects(() => adapter.requestApi({
    paths,
    apiPath: '/api/v2/change',
    method: 'POST',
    body: { name: 'value' },
    fetchImpl: async () => { throw new Error('must not send'); },
}), /explicit user confirmation.*--allow-write/);
});

test('redacts nested HyperBDR storage authentication fields', () => {
  const sanitized = adapter.sanitize({
    target: { auth_key: 'ak-value', auth_cert: 'sk-value' },
    pools: [{ 'target:auth_key': 'ak-value', 'target:auth_cert': 'sk-value', name: 'pool' }],
  });
  assert.equal(sanitized.target.auth_key, '[REDACTED]');
  assert.equal(sanitized.target.auth_cert, '[REDACTED]');
  assert.equal(sanitized.pools[0]['target:auth_cert'], '[REDACTED]');
  assert.equal(sanitized.pools[0].name, 'pool');
});

test('does not retry a mutating request after 401', async (t) => {
  const { paths } = fixture(t);
  let calls = 0;
  let refreshes = 0;
  const result = await adapter.requestApi({
    paths,
    apiPath: '/api/v2/change',
    method: 'POST',
    body: { name: 'value' },
    allowWrite: true,
    refreshFn: async () => { refreshes += 1; throw new Error('must not refresh'); },
    fetchImpl: async () => {
      calls += 1;
      return new Response('{"error":"unauthorized"}', { status: 401 });
    },
  });
  assert.equal(result.status, 401);
  assert.equal(calls, 1);
  assert.equal(refreshes, 0);
});

test('refuses an OAuth session bound to a different API endpoint', async (t) => {
  const { paths } = fixture(t, { api_base_url: 'https://other.example.test' });
  let sent = false;
  await assert.rejects(() => adapter.requestApi({
    paths,
    apiPath: '/api/v2/read',
    fetchImpl: async () => { sent = true; },
  }), /not bound to the configured API base URL/);
  assert.equal(sent, false);
});

test('rejects absolute URLs, unapproved path roots, and traversal', () => {
  assert.throws(() => adapter.validateApiPath('https://attacker.example/api/v2/read'), /absolute/);
  assert.throws(() => adapter.validateApiPath('/admin/users'), /must start/);
  assert.throws(() => adapter.validateApiPath('/api/v2/%2e%2e/admin'), /traversal/);
});

test('a 401 refreshes once and retries with the rotated token', async (t) => {
  const { paths, session } = fixture(t);
  let calls = 0;
  let refreshes = 0;
  const result = await adapter.requestApi({
    paths,
    apiPath: '/api/v2/confirmedReadRoute',
    refreshFn: async (sessionPaths, current) => {
      refreshes += 1;
      const rotated = { ...current, access_token: 'rotated-access', expires_at: Math.floor(Date.now() / 1000) + 3600 };
      oauth.saveSession(sessionPaths, rotated);
      return rotated;
    },
    fetchImpl: async (_url, options) => {
      calls += 1;
      if (calls === 1) {
        assert.equal(options.headers['X-Auth-Token'], session.access_token);
        return new Response('{"error":"unauthorized"}', { status: 401 });
      }
      assert.equal(options.headers['X-Auth-Token'], 'rotated-access');
      return new Response('{"ok":true}', { status: 200 });
    },
  });
  assert.equal(result.status, 200);
  assert.equal(calls, 2);
  assert.equal(refreshes, 1);
});

test('an expired access token is refreshed before the API request', async (t) => {
  const { paths } = fixture(t, { expires_at: Math.floor(Date.now() / 1000) - 1 });
  let refreshes = 0;
  const result = await adapter.requestApi({
    paths,
    apiPath: '/api/v2/confirmedReadRoute',
    refreshFn: async (sessionPaths, current) => {
      refreshes += 1;
      const rotated = { ...current, access_token: 'fresh-access', expires_at: Math.floor(Date.now() / 1000) + 3600 };
      oauth.saveSession(sessionPaths, rotated);
      return rotated;
    },
    fetchImpl: async (_url, options) => {
      assert.equal(options.headers['X-Auth-Token'], 'fresh-access');
      return new Response('{"ok":true}', { status: 200 });
    },
  });
  assert.equal(result.status, 200);
  assert.equal(refreshes, 1);
});

test('redirect responses are not followed and non-JSON bodies are not echoed', async (t) => {
  const { paths } = fixture(t);
  await assert.rejects(() => adapter.requestApi({
    paths,
    apiPath: '/api/v2/confirmedReadRoute',
    fetchImpl: async () => new Response('redirect', { status: 302, headers: { location: 'https://other.example.test/' } }),
  }), /redirects are not followed/);

  const result = await adapter.requestApi({
    paths,
    apiPath: '/api/v2/confirmedReadRoute',
    fetchImpl: async () => new Response('raw-private-body', { status: 200 }),
  });
  assert.equal(result.data, null);
  assert.equal(JSON.stringify(result).includes('raw-private-body'), false);
});
