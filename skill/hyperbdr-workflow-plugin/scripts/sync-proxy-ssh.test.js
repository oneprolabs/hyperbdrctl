'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const proxy = require('./sync-proxy-ssh');
const { initialize } = require('./init-private-input');
const { writeConnection } = require('./connection-settings');
const { restrictWindows } = require('./windows-permissions');
const w = require('./workflow-state');

const values = {
  VMWARE_AUTH_URL: 'https://esxi.example.test:443', VMWARE_USERNAME: 'vmware-user',
  VMWARE_PASSWORD: 'synthetic-vmware-only', SYNC_PROXY_HOST: 'proxy.example.test',
  SYNC_PROXY_PORT: '22', SYNC_PROXY_USERNAME: 'root', SYNC_PROXY_PASSWORD: 'synthetic-ssh-only',
  SYNC_PROXY_IDENTITY_FILE: '',
};
const text = fields => Object.entries(fields).map(([key, value]) => `${key}=${JSON.stringify(value)}`).join('\n');
function fixture(t) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'proxy-ssh-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const env = { ...process.env, HYPERBDR_WORKFLOW_CONFIG_HOME: home,
    HYPERBDR_WORKFLOW_CONTEXT_ROOT: '', HYPERBDR_WORKFLOW_CONTEXT: '',
    HYPERBDR_WORKFLOW_SESSION: '', HYPERBDR_WORKFLOW_STEP: 'install-proxy',
    HYPERBDR_WORKFLOW_CLI_LOCK: path.join(home, 'cli-lock'),
    HYPERBDR_HOST: 'https://bdr.example.test', HYPERBDR_SCENE: 'dr',
    HYPERBDR_API_KEY: '', HYPERBDR_USERNAME: '', HYPERBDR_PASSWORD: '' };
  writeConnection({ url: env.HYPERBDR_HOST, env });
  const write = (file, bytes) => {
    fs.writeFileSync(file, bytes, { mode: 0o600 });
    restrictWindows(file);
  };
  const file = initialize('vmware-source', undefined, env);
  const commandFile = path.join(home, 'proxy-command');
  write(file, text(values));
  write(commandFile, 'printf "synthetic-installation-only\\n"\n');
  return { home, file, commandFile, env, write };
}
function approve(f) {
  const apply = (state, event) => w.transition(state, { ...event, expectedSequence: state.sequence });
  let state = w.createSession();
  for (const [name, value] of Object.entries({ product: 'hyperbdr', environmentUrl: f.env.HYPERBDR_HOST }))
    state = apply(state, { type: 'field', name, value, origin: 'discovery',
      status: 'verified', evidenceRef: 'synthetic-readback' });
  state = apply(state, { type: 'bind', cliDigest: 'a'.repeat(64), lockRef: f.env.HYPERBDR_WORKFLOW_CLI_LOCK });
  state = apply(state, { type: 'capability', id: 'proxy.install', status: 'supported',
    evidenceRef: 'synthetic-helper-review', evidenceDigest: 'b'.repeat(64) });
  const preview = proxy.describe(f.file, f.commandFile, f.env);
  state = apply(state, { type: 'propose', steps: [{ id: 'install-proxy', capability: 'proxy.install',
    action: 'operate', ...preview, uses: ['product', 'environmentUrl'], dependsOn: [],
    cost: 'Uses the selected Linux machine', risks: ['Installs software and starts proxy services'] }],
  stopAfter: 'Verify the exact proxy online; no site creation or sync' });
  state = apply(state, { type: 'review', digest: w.view(state).planDigest });
  state = apply(state, { type: 'approve', digest: w.view(state).planDigest,
    stepIds: ['install-proxy'], consentRef: 'synthetic-user-approval-after-impact' });
  f.env.HYPERBDR_WORKFLOW_SESSION = path.join(f.home, 'session.json');
  f.write(f.env.HYPERBDR_WORKFLOW_SESSION, JSON.stringify(state));
  return state;
}

test('private intake separates VMware from proxy credentials without a version or destination gate', t => {
  const f = fixture(t);
  const empty = proxy.validateText(fs.readFileSync(initialize('vmware-source', path.join(f.home, 'blank.env')), 'utf8'));
  assert.equal(empty.valid, false);
  assert.equal(proxy.validateText(text(values)).valid, true);
  assert.equal(proxy.validateText(text({ ...values, VMWARE_AUTH_URL: 'https://vcenter.example.test' })).valid, true);
  const preview = proxy.describe(f.file, f.commandFile, f.env);
  assert.deepEqual(preview.targets, [values.SYNC_PROXY_HOST]);
  for (const secret of [values.VMWARE_PASSWORD, values.SYNC_PROXY_PASSWORD, values.VMWARE_USERNAME])
    assert.equal(JSON.stringify(preview).includes(secret), false);
  assert.equal(preview.parameters.authentication, 'password');
});

test('reject malformed, duplicate, incomplete and conflicting authentication without exposing values', () => {
  for (const overrides of [{ VMWARE_PASSWORD: '' }, { SYNC_PROXY_HOST: '-oProxyCommand=bad' },
    { SYNC_PROXY_USERNAME: 'root;bad' }, { SYNC_PROXY_PORT: '65536' },
    { VMWARE_AUTH_URL: 'https://user:pass@esxi.example.test' },
    { SYNC_PROXY_IDENTITY_FILE: '/synthetic-key' }, { SYNC_PROXY_PASSWORD: '' },
    { VMWARE_PASSWORD: 'line\nbreak' }]) {
    assert.equal(proxy.validateText(text({ ...values, ...overrides })).valid, false);
  }
  assert.equal(proxy.validateText(text(values) + '\nSYNC_PROXY_HOST=other').valid, false);
});

test('password SSH uses only proxy credentials and read-only status does not prove registration', t => {
  const f = fixture(t);
  const result = proxy.status(f.file, { ...f.env, SOURCELENS_API_KEY: 'must-not-inherit',
    AWS_SECRET_ACCESS_KEY: 'must-not-inherit' }, (exe, args, options) => {
    assert.equal(exe, 'sshpass');
    assert.deepEqual(args.slice(0, 2), ['-e', 'ssh']);
    assert.equal(options.env.SSHPASS, values.SYNC_PROXY_PASSWORD);
    assert.equal(options.env.SOURCELENS_API_KEY, undefined);
    assert.equal(options.env.AWS_SECRET_ACCESS_KEY, undefined);
    assert.equal(JSON.stringify(args).includes(values.SYNC_PROXY_PASSWORD), false);
    assert.equal(JSON.stringify(options).includes(values.VMWARE_PASSWORD), false);
    assert.equal(args.at(-1), 'id -u && uname -s && uname -m');
    assert.equal(options.shell, false);
    return { status: 0, stdout: '0\nLinux\nx86_64\n' };
  });
  assert.equal(result.verified, true);
  assert.equal(result.root, true);
  assert.equal(result.platformRegistration, undefined);
});

test('key SSH does not inherit passwords or fall back to another method', t => {
  const f = fixture(t);
  const keyFile = path.join(f.home, 'key');
  f.write(keyFile, 'synthetic-key-fixture');
  f.write(f.file, text({ ...values, SYNC_PROXY_PASSWORD: '', SYNC_PROXY_IDENTITY_FILE: keyFile }));
  let calls = 0;
  const result = proxy.status(f.file, f.env, (exe, args, options) => {
    calls++;
    assert.equal(exe, 'ssh');
    assert.equal(args.includes(keyFile), true);
    assert.equal(args.includes('PreferredAuthentications=publickey'), true);
    assert.equal(options.env.SSHPASS, undefined);
    return { status: 255, stderr: values.SYNC_PROXY_PASSWORD };
  });
  assert.equal(calls, 1);
  assert.equal(result.verified, false);
  assert.equal(JSON.stringify(result).includes(values.SYNC_PROXY_PASSWORD), false);
});

test('installation requires approval, binds exact inputs and refuses changed environment', t => {
  const f = fixture(t);
  let calls = 0;
  const run = () => { calls++; return { status: 0 }; };
  assert.throws(() => proxy.install(f.file, f.commandFile, f.env, run));
  approve(f);
  f.write(f.commandFile, 'different-command\n');
  assert.throws(() => proxy.install(f.file, f.commandFile, f.env, run));
  f.write(f.commandFile, 'printf "synthetic-installation-only\\n"\n');
  writeConnection({ url: 'https://other.example.test', env: f.env });
  assert.throws(() => proxy.install(f.file, f.commandFile, f.env, run));
  assert.equal(calls, 0);
});

test('installation reserves before one SSH dispatch and success stays unknown until platform readback', t => {
  const f = fixture(t);
  approve(f);
  let calls = 0;
  const result = proxy.install(f.file, f.commandFile, f.env, (exe, args, options) => {
    calls++;
    assert.equal(w.readState(f.env.HYPERBDR_WORKFLOW_SESSION).attempts['install-proxy'].status, 'submitting');
    assert.equal(options.input.toString(), fs.readFileSync(f.commandFile, 'utf8'));
    assert.equal(options.timeout, 30 * 60 * 1000);
    assert.equal(args.at(-1).includes('sudo -n bash -c'), true);
    return { status: 0, stdout: 'secret install command must not appear in receipt' };
  });
  assert.equal(result.processSucceeded, true);
  assert.equal(result.outcome, 'unknown');
  assert.equal(result.platformRegistration, 'not-checked');
  assert.equal(w.readState(f.env.HYPERBDR_WORKFLOW_SESSION).attempts['install-proxy'].status, 'unknown');
  assert.equal(JSON.stringify(result).includes('secret install command'), false);
  assert.throws(() => proxy.install(f.file, f.commandFile, f.env, () => { calls++; }));
  assert.equal(calls, 1);
});

test('SSH reads the frozen approved key even if the original file changes after reservation', t => {
  const f = fixture(t);
  const keyFile = path.join(f.home, 'key');
  f.write(keyFile, 'approved-key-bytes');
  f.write(f.file, text({ ...values, SYNC_PROXY_PASSWORD: '', SYNC_PROXY_IDENTITY_FILE: keyFile }));
  approve(f);
  let frozen;
  proxy.install(f.file, f.commandFile, f.env, (exe, args) => {
    f.write(keyFile, 'changed-after-reservation');
    frozen = args[args.indexOf('-i') + 1];
    assert.notEqual(frozen, keyFile);
    assert.equal(fs.readFileSync(frozen, 'utf8'), 'approved-key-bytes');
    return { status: 0 };
  });
  assert.equal(fs.existsSync(frozen), false);
  assert.equal(fs.readFileSync(keyFile, 'utf8'), 'changed-after-reservation');
});

test('controlled markers distinguish privilege and installer stages while private logs are redacted', t => {
  for (const [suffix, expected] of [
    ['', 'ssh-unverified'], [':connected', 'remote-shell-reached'],
    [':unsupported-system', 'unsupported-system'], [':elevation-returned', 'privilege-failed'],
    [':installer-started', 'installer-started'],
  ]) {
    const f = fixture(t);
    approve(f);
    const result = proxy.install(f.file, f.commandFile, f.env, (exe, args) => {
      const marker = args.at(-1).match(/HYPERBDR_PROXY_[a-f0-9]+/)[0];
      return { status: 1, stderr: (suffix ? marker + suffix : '') +
        '\n' + values.VMWARE_PASSWORD + '\n' + values.SYNC_PROXY_PASSWORD };
    });
    assert.equal(result.executionStage, expected);
    assert.equal(result.outcome, 'unknown');
    const evidence = fs.readFileSync(result.evidenceFile, 'utf8');
    assert.equal(evidence.includes(values.VMWARE_PASSWORD), false);
    assert.equal(evidence.includes(values.SYNC_PROXY_PASSWORD), false);
  }
});

test('timeout preserves original reservation and never permits automatic reinstallation', t => {
  const f = fixture(t);
  approve(f);
  const result = proxy.install(f.file, f.commandFile, f.env,
    () => ({ status: null, error: { code: 'ETIMEDOUT' }, stderr: 'private raw output' }));
  assert.equal(result.timedOut, true);
  assert.equal(result.outcome, 'unknown');
  assert.throws(() => proxy.install(f.file, f.commandFile, f.env, () => assert.fail('must not replay')));
});

test('private installer URLs are removed regardless of shell delimiters or JSON escaping', t => {
  const f = fixture(t);
  const url = 'https://downloads.example.test/private/SYNTHETIC_PRIVATE_URL';
  f.write(f.commandFile, `printf '%s\\n' ${url}; true\n`);
  approve(f);
  const result = proxy.install(f.file, f.commandFile, f.env, () => ({ status: 0,
    stdout: url + '\n' + JSON.stringify({ message: url }).replaceAll('/', '\\/'),
    stderr: 'downloaded ' + url }));
  const evidence = fs.readFileSync(result.evidenceFile, 'utf8');
  assert.equal(evidence.includes('SYNTHETIC_PRIVATE_URL'), false);
  assert.match(evidence, /private-url/);
});
