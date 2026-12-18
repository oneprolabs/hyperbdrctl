'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const { createSession, transition, view, readState } = require('./workflow-state');
const { prepareExecution } = require('./workflow-executor');
const { commandPolicy, describeInvocation, assertParameters } = require('./command-policy');
const { writeConnection, connectionEnvironment } = require('./connection-settings');
const { restrictWindows } = require('./windows-permissions');
const { redactOutput, secretValues } = require('./output-redaction');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const apply = (state, event) => transition(state, { ...event, expectedSequence: state.sequence });
const ARGS = ['host', 'boot', '--id', 'host-1', '--snapshot-id', 'snapshot-1',
  '--boot-instance-purpose', 'drill', '-o', 'json'];

function fixture(t, args = ARGS, capability = 'host.drill') {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-dispatch-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const file = path.join(home, 'session.json');
  const cli = process.execPath;
  const lock = path.join(home, 'cli-lock.json');
  let state = createSession();
  for (const [name, value] of Object.entries({
    product: 'hyperbdr', environmentUrl: 'https://test.example', hostIds: ['host-1'],
  })) state = apply(state, { type: 'field', name, value, origin: 'discovery',
    status: 'verified', evidenceRef: 'fixture-readback' });
  state = apply(state, { type: 'bind', cliDigest: hash(fs.readFileSync(cli)), lockRef: lock });
  state = apply(state, { type: 'capability', id: capability, status: 'supported',
    evidenceRef: 'fixture-help', evidenceDigest: 'a'.repeat(64) });
  const step = { id: 'execute', capability, action: 'operate', targets: ['host-1'],
    parameters: { snapshotId: 'snapshot-1' }, uses: ['environmentUrl', 'hostIds'],
    dependsOn: [], cost: 'Temporary cloud compute charges', risks: ['Creates a validation instance'],
    invocation: describeInvocation(args) };
  state = apply(state, { type: 'propose', steps: [step], stopAfter: 'Read original task; no cleanup' });
  const approved = () => {
    state = apply(state, { type: 'review', digest: view(state).planDigest });
    state = apply(state, { type: 'approve', digest: view(state).planDigest,
      stepIds: ['execute'], consentRef: 'user-affirmative-after-impact-review' });
  };
  approved();
  const save = value => {
    fs.writeFileSync(file, JSON.stringify(value), { mode: 0o600 });
    restrictWindows(file);
  };
  save(state);
  const env = { ...process.env, HYPERBDR_WORKFLOW_CONFIG_HOME: home,
    HYPERBDR_WORKFLOW_CONTEXT_ROOT: home, HYPERBDR_WORKFLOW_CONTEXT: '',
    HYPERBDR_WORKFLOW_SESSION: file, HYPERBDR_WORKFLOW_STEP: 'execute',
    HYPERBDR_WORKFLOW_CLI_LOCK: lock, HYPERBDR_HOST: 'https://test.example',
    HYPERBDR_SCENE: 'dr', HYPERBDR_API_KEY: '', HYPERBDR_PASSWORD: '',
    HYPERBDR_UPDATE_CHECK: '0' };
  writeConnection({ url: env.HYPERBDR_HOST, env });
  return { home, file, cli, env, state, save };
}

test('command policy separates queries, supported previews, new buckets and real deletions', () => {
  for (const args of [['host', 'list'], ['host', 'boot', '--help'],
    ['--output', 'json', 'cloud-account', 'create', '--preview-request'],
    ['agent', 'install'], ['sync-proxy', 'install']]) {
    assert.equal(commandPolicy(args).kind, 'read');
  }
  assert.equal(commandPolicy(['oss', 'create', '--bucket-mode', 'new']).capability, 'object.create');
  assert.equal(commandPolicy(['oss', 'create']).capability, 'object.register');
  assert.equal(commandPolicy(['oss', 'delete', '--preview-request']).kind, 'write');
  assert.equal(commandPolicy(['host', 'boot', '--preview-request']).kind, 'write');
  assert.equal(commandPolicy(['cloud-account', 'create', '--preview-request=false']).kind, 'write');
  assert.throws(() => commandPolicy(['arbitrary', 'execute']), /policy/);
  assert.throws(() => commandPolicy(['oss', 'create', '--bucket-mode', 'new', '--bucket-mode=existing']), /policy/);
  assert.doesNotThrow(() => assertParameters({ parameters: { force: true },
    invocation: describeInvocation(['cloud-account', 'delete', '--id', 'one', '--force', '-o', 'json']) }));
});

test('mixed diagnostics and JSON redact complete escaped credential values', () => {
  const output = 'diagnostic before JSON\n' + JSON.stringify({
    password: 'synthetic"TAIL_MARKER', secret: 'prefix\\suffix"ANOTHER_MARKER', status: 'ok',
  }) + '\n';
  const redacted = redactOutput(output);
  assert.equal(redacted.includes('TAIL_MARKER'), false);
  assert.equal(redacted.includes('ANOTHER_MARKER'), false);
  assert.match(redacted, /status.*ok/);
});

test('approved parameters cannot contradict actual snapshot arguments or batch body', t => {
  const f = fixture(t);
  const step = structuredClone(f.state.plan.steps[0]);
  step.parameters.snapshotId = 'different-approved-snapshot';
  assert.throws(() => apply(f.state, { type: 'propose', steps: [step], stopAfter: 'Stop' }), /policy/);
  const file = path.join(f.home, 'boot.json');
  fs.writeFileSync(file, '{"batch_boot":[{"migration_id":"host-1","snapshot_id":"different"}]}',
    { mode: 0o600 });
  restrictWindows(file);
  step.parameters.snapshotId = 'snapshot-1';
  step.invocation = describeInvocation(['host', 'boot', '--file', file]);
  assert.throws(() => apply(f.state, { type: 'propose', steps: [step], stopAfter: 'Stop' }), /policy/);
});

test('changing descriptive plan metadata cannot authorize identical dispatch again', t => {
  const f = fixture(t);
  prepareExecution(f.cli, ARGS, f.env).complete();
  let state = apply(readState(f.file), { type: 'receipt', stepId: 'execute',
    taskId: 'original-task', resourceId: 'original-resource' });
  state = apply(state, { type: 'observe', stepId: 'execute', status: 'verified',
    evidenceRef: 'original-task-readback' });
  const step = structuredClone(state.plan.steps[0]);
  step.parameters.note = 'Changed description only';
  state = apply(state, { type: 'propose', steps: [step], stopAfter: 'Stop' });
  state = apply(state, { type: 'review', digest: view(state).planDigest });
  state = apply(state, { type: 'approve', digest: view(state).planDigest,
    stepIds: ['execute'], consentRef: 'fresh-user-confirmation' });
  f.save(state);
  assert.throws(() => prepareExecution(f.cli, ARGS, f.env), /effect_already_attempted/);
});

test('observation-only sessions resume explicitly without a write plan', () => {
  let state = apply(createSession(), { type: 'pause', source: 'user',
    reason: 'Stop observing', evidenceRef: 'user-request' });
  assert.throws(() => apply(state, { type: 'resume', pauseSequence: state.pause.sequence + 1,
    digest: null, consentRef: 'user-resume' }), /original_pause/);
  state = apply(state, { type: 'resume', pauseSequence: state.pause.sequence,
    digest: null, consentRef: 'user-resume' });
  assert.equal(state.paused, false);
  assert.equal(state.pauseHistory.length, 1);
  assert.deepEqual(state.approvals, {});
});

test('actual environment, CLI, lock, target and parameters are bound before reservation', t => {
  const f = fixture(t);
  for (const changes of [
    { HYPERBDR_HOST: 'https://wrong.example' }, { HYPERBDR_SCENE: 'migration' },
    { HYPERBDR_WORKFLOW_CLI_LOCK: 'different-lock' }, { HYPERBDR_WORKFLOW_SESSION: '' },
    { HYPERBDR_WORKFLOW_STEP: '' },
  ]) assert.throws(() => prepareExecution(f.cli, ARGS, { ...f.env, ...changes }));
  for (const args of [[...ARGS, '--force'], [...ARGS, '--id', 'other-host'],
    [...ARGS, '--snapshot-id', 'other-snapshot']]) {
    assert.throws(() => prepareExecution(f.cli, args, f.env));
  }
  f.save({ ...f.state, binding: { ...f.state.binding, cliDigest: 'b'.repeat(64) } });
  assert.throws(() => prepareExecution(f.cli, ARGS, f.env));
  assert.deepEqual(readState(f.file).attempts, {});
});

test('reservation precedes dispatch and EOF or exit success both require original readback', t => {
  const f = fixture(t);
  const execution = prepareExecution(f.cli, ARGS, f.env);
  assert.equal(readState(f.file).attempts.execute.status, 'submitting');
  assert.throws(() => prepareExecution(f.cli, ARGS, f.env), /pending|readback/);
  execution.complete();
  const state = readState(f.file);
  assert.equal(state.attempts.execute.status, 'unknown');
  assert.equal(view(state).nextAction, 'read-original-task-only');
  assert.throws(() => prepareExecution(f.cli, ARGS, f.env), /pending|readback/);
  assert.throws(() => apply(state, { type: 'observe', stepId: 'execute',
    status: 'failed', evidenceRef: 'immediate-unchanged-host-state' }), /receipt_required/);
});

test('crash before completion and revoked authorization cannot reset or replay a reservation', t => {
  const f = fixture(t);
  prepareExecution(f.cli, ARGS, f.env);
  let state = readState(f.file);
  state = apply(state, { type: 'revoke' });
  f.save(state);
  assert.throws(() => prepareExecution(f.cli, ARGS, f.env), /revoked/);
  assert.equal(readState(f.file).attempts.execute.status, 'submitting');
});

test('changed input files are rejected; approved bytes are staged privately and cleaned', t => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-input-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const input = path.join(base, 'request.json');
  const original = '{"batch_boot":[{"snapshot_id":"snapshot-1","migration_id":"host-1"}]}';
  fs.writeFileSync(input, original, { mode: 0o600 });
  restrictWindows(input);
  const args = ['host', 'boot', '--file', input, '-o', 'json'];
  const f = fixture(t, args);
  fs.writeFileSync(input, '{"host_id":"wrong-host"}');
  assert.throws(() => prepareExecution(f.cli, args, f.env));
  assert.deepEqual(readState(f.file).attempts, {});
  fs.writeFileSync(input, original);
  const execution = prepareExecution(f.cli, args, f.env);
  const staged = execution.args[execution.args.indexOf('--file') + 1];
  assert.notEqual(staged, input);
  fs.writeFileSync(input, '{"host_id":"changed-after-check"}');
  assert.equal(fs.readFileSync(staged, 'utf8'), original);
  if (process.platform !== 'win32') assert.equal(fs.statSync(staged).mode & 0o777, 0o600);
  execution.complete();
  assert.equal(fs.existsSync(staged), false);
});

test('managed license activation stages exact private bytes and requires readback', t => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'license-dispatch-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const input = path.join(home, 'activation');
  fs.writeFileSync(input, 'synthetic-license-code\n', { mode: 0o600 });
  restrictWindows(input);
  const args = ['license', 'activate', '--ddty-file', input, '-o', 'json'];
  const f = fixture(t, args, 'license.activate');
  assert.equal(JSON.stringify(f.state).includes('synthetic-license-code'), false);
  const execution = prepareExecution(f.cli, args, f.env);
  assert.equal(fs.readFileSync(execution.args[3], 'utf8'), 'synthetic-license-code\n');
  execution.complete();
  assert.equal(readState(f.file).attempts.execute.status, 'unknown');
});

test('wrapper redacts opaque account echoes even when child changes its staged input', t => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'opaque-dispatch-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const input = path.join(home, 'account.json');
  const secret = 'synthetic-serialized-credential';
  fs.writeFileSync(input, JSON.stringify({
    cloud_info: JSON.stringify({ unusual_auth_field: secret }),
  }), { mode: 0o600 });
  restrictWindows(input);
  const args = ['cloud-account', 'create', '--file', input, '-o', 'json'];
  const f = fixture(t, args, 'account.create');
  const hook = path.join(home, 'mock-cli.cjs');
  fs.writeFileSync(hook, `
if (require('node:path').basename(process.argv[1]) === 'cloud-account') {
  const fs = require('node:fs');
  const file = process.argv[process.argv.indexOf('--file') + 1];
  const secret = JSON.parse(JSON.parse(fs.readFileSync(file, 'utf8')).cloud_info).unusual_auth_field;
  fs.writeFileSync(file, '{}');
  console.log(JSON.stringify({message:'echo ' + secret,id:'original-account'}));
  console.error('stderr echo ' + secret);
  process.exit(0);
}`);
  const result = spawnSync(process.execPath, [path.join(__dirname, 'connection-settings.js'),
    f.cli, ...args], { env: { ...f.env, NODE_OPTIONS: `--require ${JSON.stringify(hook)}` },
    encoding: 'utf8', timeout: 30000 });
  assert.equal(result.status, 0, result.stderr);
  assert.equal((result.stdout + result.stderr).includes(secret), false);
  assert.match(result.stdout, /original-account/);
  assert.match(result.stdout, /<private>/);
  assert.equal(readState(f.file).attempts.execute.status, 'unknown');
});

test('license handoff exposes the original environment registration code without activating', t => {
  const f = fixture(t);
  const hook = path.join(f.home, 'registration-cli.cjs');
  const record = path.join(f.home, 'registration-read.json');
  const registration = 'SYNTHETIC-REGISTRATION-CODE-FULL';
  fs.writeFileSync(hook, `
if (!process.argv[1].endsWith('connection-settings.js')) {
  require('node:fs').writeFileSync(${JSON.stringify(record)}, JSON.stringify({
    args:[require('node:path').basename(process.argv[1]),...process.argv.slice(2)],
    host:process.env.HYPERBDR_HOST,
  }));
  console.log(JSON.stringify({code:'00000000',data:{
    kkty:${JSON.stringify(registration)},ddty:'synthetic-private-activation',
  }}));
  process.exit(0);
}`);
  const before = fs.readFileSync(f.file);
  const result = spawnSync(process.execPath, [path.join(__dirname, 'connection-settings.js'),
    f.cli, 'license', 'reg-code', '-o', 'json'], {
    env: { ...f.env, HYPERBDR_WORKFLOW_STEP: '',
      NODE_OPTIONS: `--require ${JSON.stringify(hook)}` },
    encoding: 'utf8', timeout: 30000,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).data.kkty, registration);
  assert.equal((result.stdout + result.stderr).includes('synthetic-private-activation'), false);
  assert.deepEqual(JSON.parse(fs.readFileSync(record, 'utf8')), {
    args: ['license', 'reg-code', '-o', 'json'], host: 'https://test.example',
  });
  assert.deepEqual(fs.readFileSync(f.file), before);
});

test('file-backed force and target expansion cannot hide behind a normal approved action', t => {
  const f = fixture(t);
  const input = path.join(f.home, 'delete.json');
  fs.writeFileSync(input, JSON.stringify({ ids: ['host-1'], clean: { force: true } }), { mode: 0o600 });
  restrictWindows(input);
  const args = ['host', 'deregister', '--file', input];
  const invocation = describeInvocation(args);
  assert.equal(invocation.force, true);
  let state = apply(f.state, { type: 'capability', id: 'host.deregister', status: 'supported',
    evidenceRef: 'fixture-help', evidenceDigest: 'c'.repeat(64) });
  assert.throws(() => apply(state, { type: 'propose', steps: [{
    ...f.state.plan.steps[0], capability: 'host.deregister', invocation,
  }], stopAfter: 'Stop after delete' }), /force_specification_mismatch/);
  const boot = path.join(f.home, 'expanded-boot.json');
  fs.writeFileSync(boot, '{"batch_boot":[{"migration_id":"outside-approved-scope"}]}', { mode: 0o600 });
  restrictWindows(boot);
  const bootArgs = ['host', 'boot', '--file', boot];
  const expanded = fixture(t, bootArgs);
  assert.throws(() => prepareExecution(expanded.cli, bootArgs, expanded.env));
  assert.deepEqual(readState(expanded.file).attempts, {});
});

test('new-bucket names are frozen and correctly approved ordinary delete can dispatch', t => {
  const args = ['oss', 'create', '--bucket-mode', 'new', '--bucket-name', 'approved-fixed-name'];
  const f = fixture(t, args, 'object.create');
  assert.throws(() => prepareExecution(f.cli, args.map(arg =>
    arg === 'approved-fixed-name' ? 'regenerated-name' : arg), f.env));
  prepareExecution(f.cli, args, f.env).complete();
  const normalDelete = ['cloud-account', 'delete', '--id', 'host-1'];
  const d = fixture(t, normalDelete, 'account.delete');
  prepareExecution(d.cli, normalDelete, d.env).complete();
  assert.equal(readState(d.file).attempts.execute.status, 'unknown');
  assert.throws(() => describeInvocation([...ARGS, '--boot-instance-purpose', 'failover']));
});

test('force and new-bucket invocation cannot be disguised as normal delete or existing registration', t => {
  const f = fixture(t);
  for (const [capability, args] of [
    ['account.delete', ['cloud-account', 'delete', '--id', 'account-1', '--force']],
    ['object.register', ['oss', 'create', '--bucket-mode', 'new', '--bucket-name', 'fixed-name']],
  ]) {
    let state = apply(f.state, { type: 'capability', id: capability, status: 'supported',
      evidenceRef: 'fixture-help', evidenceDigest: 'b'.repeat(64) });
    const step = { ...f.state.plan.steps[0], capability, invocation: describeInvocation(args) };
    assert.throws(() => apply(state, { type: 'propose', steps: [step], stopAfter: 'Stop after task' }),
      /mismatch/);
  }
});

test('private invocation description hides secrets but still detects changes to those values', () => {
  const args = ['cloud-account', 'create', '--password', 'private-fixture', '--access-key-secret=another-fixture'];
  const described = describeInvocation(args);
  assert.doesNotMatch(JSON.stringify(described), /private-fixture|another-fixture/);
  assert.notEqual(described.argvDigest, describeInvocation([...args, '--region-id', 'new-region']).argvDigest);
  assert.notEqual(described.argvDigest, describeInvocation(args.map(arg =>
    arg === 'private-fixture' ? 'changed-fixture' : arg)).argvDigest);
});

test('wrapper output masks nested credentials, arbitrary echoed known secrets and signed URLs', () => {
  const secrets = secretValues(['--password', 'plain-fixture'], { HYPERBDR_API_KEY: 'env-fixture' });
  const result = redactOutput(JSON.stringify({ code: '00000000',
    data: { access_key_secret: 'cloud-fixture', auth_cert: 'auth-fixture', passwordSet: false,
      api_key: 'api-fixture', ak: 'ak-fixture', sk: 'sk-fixture' },
    error: 'echo plain-fixture and env-fixture',
    url: 'https://files.example/path?X-Amz-Signature=signed-fixture&region=test' }), secrets);
  assert.doesNotMatch(result, /plain-fixture|env-fixture|cloud-fixture|auth-fixture|signed-fixture|api-fixture|ak-fixture|sk-fixture/);
  const parsed = JSON.parse(result);
  assert.equal(parsed.code, '00000000');
  assert.equal(parsed.data.passwordSet, false);
  assert.match(parsed.url, /region=test/);
  assert.doesNotMatch(redactOutput('password="other-fixture"\nEOF echo plain-fixture', secrets), /other-fixture|plain-fixture/);
});

test('legacy session readbacks cannot follow a changed default connection', t => {
  const f = fixture(t);
  assert.equal(connectionEnvironment(['host', 'detail', '--id', 'host-1'], f.env).HYPERBDR_HOST,
    'https://test.example');
  writeConnection({ url: 'https://different.example', env: f.env });
  assert.throws(() => connectionEnvironment(['host', 'detail', '--id', 'host-1'], {
    ...f.env, HYPERBDR_HOST: '',
  }), /Original workflow connection/);
});

test('real wrapper handles concurrent submissions once and redacts output on every platform', async t => {
  const f = fixture(t);
  const hook = path.join(f.home, 'fake-cli.cjs');
  const record = path.join(f.home, 'dispatched');
  fs.writeFileSync(hook, `
if (!process.argv[1].endsWith('connection-settings.js')) {
  const fs = require('node:fs');
  const s = JSON.parse(fs.readFileSync(process.env.HYPERBDR_WORKFLOW_SESSION, 'utf8'));
  if (s.attempts.execute.status !== 'submitting') process.exit(50);
  fs.appendFileSync(${JSON.stringify(record)}, 'dispatched\\n');
  console.log(JSON.stringify({code:'00000000', task_id:'original-task', password:'stdout-fixture'}));
  console.error('password="stderr-fixture"');
  process.exit(0);
}`);
  const env = { ...f.env, NODE_OPTIONS: `--require ${JSON.stringify(hook)}` };
  const wrapper = path.join(__dirname, 'connection-settings.js');
  const run = () => new Promise(resolve => {
    const child = spawn(process.execPath, [wrapper, f.cli, ...ARGS], { env, windowsHide: true });
    let output = '';
    child.stdout.on('data', data => { output += data; });
    child.stderr.on('data', data => { output += data; });
    child.on('exit', code => resolve({ code, output }));
    child.on('error', error => { throw error; });
  });
  const results = await Promise.all([run(), run()]);
  assert.deepEqual(results.map(row => row.code).sort(), [0, 1]);
  assert.equal(fs.readFileSync(record, 'utf8'), 'dispatched\n');
  assert.doesNotMatch(results.map(row => row.output).join(''), /stdout-fixture|stderr-fixture/);
  assert.equal(readState(f.file).attempts.execute.status, 'unknown');
});

test('wrapper rejects an unapproved business write before starting the child', t => {
  const f = fixture(t);
  const result = spawnSync(process.execPath, [path.join(__dirname, 'connection-settings.js'),
    f.cli, ...ARGS], { env: { ...f.env, HYPERBDR_WORKFLOW_SESSION: '' }, encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /EXECUTION_POLICY/);
  assert.deepEqual(readState(f.file).attempts, {});
});

test('wrapper validates writes before the ApiKey capability probe', t => {
  const f = fixture(t);
  const marker = path.join(f.home, 'probe-started');
  const hook = path.join(f.home, 'probe-hook.cjs');
  fs.writeFileSync(hook, `
if (process.argv.includes('--help')) {
  require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'started');
  console.log('--api-key <key>');
  process.exit(0);
}`);
  writeConnection({ url: f.env.HYPERBDR_HOST, apiKey: 'sl_agent_' + 'a'.repeat(64), env: f.env });
  for (const state of [
    { ...f.state, approvals: {} },
    { ...f.state, binding: { ...f.state.binding, cliDigest: 'b'.repeat(64) } },
  ]) {
    f.save(state);
    const result = spawnSync(process.execPath, [path.join(__dirname, 'connection-settings.js'),
      f.cli, ...ARGS], { env: { ...f.env, NODE_OPTIONS: `--require ${JSON.stringify(hook)}` },
      encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /EXECUTION_POLICY/);
    assert.equal(fs.existsSync(marker), false);
    assert.deepEqual(readState(f.file).attempts, {});
  }
});
