'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const diagnostic = require('./failure-diagnostics');
const { createContext, activateContext, writeJSON } = require('./product-context');
const key = 'sl_agent_' + 'a'.repeat(64);
const lensKey = 'sl_agent_' + 'Zz_-'.repeat(12);

function fixture(t) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'failure-diagnostic-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const env = { ...process.env, HYPERBDR_WORKFLOW_CONFIG_HOME: home,
    HYPERBDR_WORKFLOW_CONTEXT_ROOT: '', HYPERBDR_WORKFLOW_CONTEXT: '',
    HYPERBDR_WORKFLOW_SESSION: '', HYPERBDR_WORKFLOW_CLI_LOCK: '',
    HYPERBDR_HOST: '', HYPERBDR_SCENE: '', HYPERBDR_API_KEY: '',
    HYPERBDR_PASSWORD: '', SOURCELENS_API_KEY: lensKey };
  return { home, env };
}
function activate(env, product = 'hyperbdr', apiKey = key) {
  const ctx = createContext({ name: product, product, apiKey,
    url: `https://${product}.example.test` }, env);
  activateContext(ctx.contextFile, process.execPath, env, (cli, args, { env: child }) => ({
    status: 0, stdout: args.includes('--help') ? '--scene string --api-key string' :
      JSON.stringify(args[1] === 'get' ? { host: child.HYPERBDR_HOST,
        scene: child.HYPERBDR_SCENE, insecure: true, debug: false } : { status: 'ok' }),
  }));
  return ctx;
}
function incident(env, extra = {}) {
  return diagnostic.recordFailure({ stage: 'CLI_EXIT', cli: process.execPath,
    args: ['host', 'detail', '--id', 'source-original'], env, dispatched: true,
    result: { status: 2, stdout: '{"code":"050010"}', stderr: `password=private-value ${lensKey}` },
    ...extra });
}
function configResult(child) {
  return { status: 0, stdout: JSON.stringify({ host: child.HYPERBDR_HOST,
    scene: child.HYPERBDR_SCENE, insecure: child.HYPERBDR_INSECURE === 'true', debug: false }) };
}

test('private incident preserves bounded evidence and strips both service token formats', t => {
  const { env } = fixture(t);
  activate(env);
  const receipt = incident(env, { result: { status: 17,
    stdout: JSON.stringify({ code: '050000', token: key, message: lensKey, kkty: 'registration-visible' }),
    stderr: 'password=private-value ' + 'x'.repeat(20000) } });
  const record = diagnostic.readIncident('last', env);
  assert.equal(record.id, receipt.id);
  assert.equal(record.exitCode, 17);
  assert.equal(record.diagnosis.category, 'backend-050000');
  assert.equal(record.diagnosis.causeConfirmed, false);
  assert.equal(record.stderr.length, 8192);
  const bytes = fs.readFileSync(receipt.file, 'utf8');
  for (const secret of [key, lensKey, 'private-value']) assert.equal(bytes.includes(secret), false);
  assert.match(bytes, /registration-visible/);
  if (process.platform !== 'win32') assert.equal(fs.statSync(receipt.file).mode & 0o777, 0o600);
});

test('mixed JSON logs redact escaped and unicode-escaped password strings', t => {
  const { env } = fixture(t);
  const password = 'synthetic"PRIVATE\\END\nnext';
  const escaped = JSON.stringify(password).slice(1, -1);
  const unicode = [...password].map(char => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0')).join('');
  incident({ ...env, HYPERBDR_PASSWORD: password }, { result: { status: 2,
    stderr: 'log ' + JSON.stringify({ message: password }) + '\nother {"message":"' + unicode + '"}' } });
  const row = diagnostic.readIncident('last', env);
  assert.equal(row.stderr.includes(escaped), false);
  assert.equal(row.stderr.includes(unicode), false);
  assert.equal(row.stderr.includes(password), false);
  assert.match(row.stderr, /<private>/);
});

test('classification separates stages, auth, transport and uncertain outcomes', () => {
  for (const [input, expected] of [
    [{ stage: 'EXECUTION_POLICY' }, 'execution-policy'],
    [{ stage: 'API_KEY_CAPABILITY' }, 'cli-capability'],
    [{ stage: 'CONNECTION_CONTEXT' }, 'connection-context'],
    [{ stage: 'CLI_EXIT', stderr: 'unexpected EOF' }, 'timeout-or-disconnection'],
    [{ stage: 'CLI_EXIT', spawnCode: 'ETIMEDOUT' }, 'timeout-or-disconnection'],
    [{ stage: 'CLI_EXIT', stdout: '{"http_status":401}' }, 'authentication'],
    [{ stage: 'CLI_EXIT', stderr: 'HTTP 403' }, 'permission'],
    [{ stage: 'CLI_EXIT', stderr: 'ENOTFOUND' }, 'transport'],
    [{ stage: 'CLI_EXIT', spawnCode: 'ENOENT' }, 'local-launch'],
  ]) assert.equal(diagnostic.classify(input).category, expected);
});

test('formatted CLI auth errors retain only valid diagnostic identifiers and leave Sync unknown', t => {
  const { env } = fixture(t);
  const trace = '0123456789abcdef0123456789abcdef';
  incident(env, { args: ['host', 'sync', '--id', 'source-original'],
    result: { status: 1, stderr: `Error: Authentication failed\r\n` +
      `Details: {"password":"private-value","token":"${key}"}\r\n` +
      `Code: 00000999\r\nTrace ID: ${trace}\r\n` +
      'Reauthentication succeeded; the request was not resubmitted.\r\n' } });
  const row = diagnostic.readIncident('last', env);
  assert.equal(row.outcome, 'unknown');
  assert.equal(row.diagnosis.category, 'authentication');
  assert.equal(row.diagnosis.causeConfirmed, false);
  assert.deepEqual(row.diagnosis.codes, ['00000999']);
  assert.deepEqual(row.diagnosis.traceIds, [trace]);
  for (const secret of [key, 'private-value']) assert.equal(JSON.stringify(row).includes(secret), false);
  assert.equal(diagnostic.knowledgeQuestion(row).includes(trace), false);

  const localized = diagnostic.classify({ stage: 'CLI_EXIT', stderr:
    '\u9519\u8bef: \u8ba4\u8bc1\u5931\u8d25\n\u8be6\u60c5: Denied\n\u9519\u8bef\u7801: 00000999\n\u8ffd\u8e2aID: ' + key });
  assert.deepEqual(localized.codes, ['00000999']);
  assert.deepEqual(localized.traceIds, []);
  assert.deepEqual(diagnostic.classify({ stage: 'CLI_EXIT', stderr:
    'Code: 00000999\nTrace ID: ' + trace }).codes, []);
  assert.equal(diagnostic.classify({ stage: 'CLI_EXIT',
    stdout: '{"status_code":403}', stderr: 'Error: Authentication failed' }).category, 'permission');
});

test('known CLI defect recognition is exact, failed-only and excludes successful quoted output', () => {
  const raw = { status: 1, stdout: '', stderr: 'boot-loader-image-id: no candidates available' };
  assert.equal(diagnostic.failureDependency(raw), 'boot-loader-image-id');
  assert.equal(diagnostic.cliDefect(raw), true);
  for (const result of [
    { ...raw, status: 0 },
    { ...raw, stderr: 'prefix-boot-loader-image-id: no candidates available' },
    { ...raw, stderr: 'boot-loader-image-id: no candidates available-suffix' },
    { status: 1, stdout: JSON.stringify({ message: raw.stderr }) },
    { status: 1, stderr: 'flavor-id: no candidates available' },
  ]) {
    assert.equal(diagnostic.failureDependency(result), result.stderr ===
      'flavor-id: no candidates available' ? 'flavor-id' : null);
    assert.equal(diagnostic.cliDefect(result), false);
  }
});

test('known CLI defect persists only the fixed message and never raw tenant output', t => {
  const { env } = fixture(t);
  const raw = `boot-loader-image-id: no candidates available ${key}`;
  const receipt = incident(env, { result: { status: 1, stdout: raw,
    stderr: `private-value ${key} ${raw}` } });
  const row = diagnostic.readIncident(receipt.id, env);
  assert.equal(row.diagnosis.category, 'cli-defect');
  assert.equal(row.stdout, '');
  assert.equal(row.stderr, diagnostic.CLI_DEFECT_MESSAGE);
  const stored = fs.readFileSync(receipt.file, 'utf8');
  assert.equal(stored.includes('no candidates available'), false);
  assert.equal(stored.includes(key), false);
  assert.equal(stored.includes('private-value'), false);
});

test('known CLI defect collection records the stop without executing probes', t => {
  const { env } = fixture(t);
  activate(env);
  const receipt = incident(env, { result: { status: 1, stdout: '',
    stderr: 'boot-loader-image-id: no candidates available' } });
  let calls = 0;
  const report = diagnostic.collect(receipt.id, env, () => { calls++; });
  assert.equal(calls, 0);
  assert.equal(report.collectionStatus, 'cli-defect');
  assert.deepEqual(report.probes, []);
  assert.equal(report.repairsPerformed, false);
});

test('explicit backend failure is detected without rejecting successful inventories', () => {
  for (const text of ['{"success":false}', '{"status":"error"}', '{"code":"050010","error":{}}',
    '{"http_status":401}', '{"code":0,"error":{"message":"denied"}}', '{"error":[]}'])
    assert.equal(diagnostic.backendFailure(text), true);
  for (const text of ['{"code":0,"data":[]}', '{"code":"00000000","error":{}}',
    '{"data":{"status":"failed"}}', 'progress: not JSON'])
    assert.equal(diagnostic.backendFailure(text), false);
});

test('submitted writes remain unknown and knowledge questions exclude raw evidence and identifiers', t => {
  const { env } = fixture(t);
  activate(env);
  incident(env, { args: ['host', 'sync', '--ids', 'source-original'] });
  const row = diagnostic.readIncident('last', env);
  assert.equal(row.outcome, 'unknown');
  const question = diagnostic.knowledgeQuestion(row);
  assert.match(question, /050010/);
  for (const privateText of [row.id, row.original.endpoint, 'source-original', key, lensKey, 'private-value'])
    assert.equal(question.includes(privateText), false);
});

test('collection stays on original product and credentials after switching and rotating', t => {
  const { env } = fixture(t);
  const original = activate(env);
  const receipt = incident(env);
  activate(env, 'hypermotion', 'sl_agent_' + 'b'.repeat(64));
  const calls = [];
  const report = diagnostic.collect(receipt.id, { ...env,
    HYPERBDR_HOST: 'https://hypermotion.example.test', HYPERBDR_SCENE: 'migration' },
  (cli, args, options) => {
    calls.push(args);
    assert.equal(options.env.HYPERBDR_HOST, original.endpoint);
    assert.equal(options.env.HYPERBDR_SCENE, 'dr');
    assert.equal(options.env.HYPERBDR_API_KEY, key);
    assert.equal(options.timeout, 10000);
    assert.equal(options.shell, false);
    if (args[1] === 'get') return configResult(options.env);
    return { status: 0, stdout: args.includes('--help') ? '--id string -o, --output string'
      : JSON.stringify({ id: 'source-original', status: 'ok', token: key }) };
  });
  assert.deepEqual(calls, [['config', 'get', '-o', 'json'], ['config', 'check', '-o', 'json'],
    ['host', 'detail', '--help'], ['host', 'detail', '--id', 'source-original', '-o', 'json']]);
  assert.equal(report.repairsPerformed, false);
  assert.equal(report.collectionStatus, 'detail-observed');
  assert.equal(report.plan.observations.currentConnection, 'verified-now');
  assert.equal(report.plan.observations.detailObserved, true);
  assert.equal(report.plan.acceptance.registration, 'not-established');
  assert.equal(JSON.stringify(report).includes(key), false);
});

test('failed connection check stops before resource reads, no alternative credentials', t => {
  const { env } = fixture(t);
  activate(env);
  incident(env);
  const calls = [];
  const report = diagnostic.collect('last', env, (cli, args, options) => {
    calls.push(args);
    if (args[1] === 'get') return configResult(options.env);
    return { status: 0, stdout: args[1] === 'check' ? '{"http_status":401,"success":false}' : '{}' };
  });
  assert.equal(calls.length, 2);
  assert.equal(report.collectionStatus, 'connection-unverified');
  assert.equal(report.plan.observations.currentConnection, 'unverified');
});

test('ambiguous and stderr-rejected checks cannot authorize resource detail probes', t => {
  const { env } = fixture(t);
  activate(env);
  incident(env);
  for (const result of [
    { status: 0, stdout: '{"http_status":401}' },
    { status: 0, stdout: '{"status":"ok"}', stderr: '{"success":false}' },
    { status: 0, stdout: '{"status":"ok"}', stderr: 'HTTP 403' },
    { status: 0, stdout: '{"status":"ok"}', stderr: 'HTTP 500' },
    { status: 0, stdout: '{"status":"ok"}', stderr: 'HTTP 503' },
    { status: 0, stdout: '{"status":"ok"}', stderr: 'HTTP 401; unexpected EOF' },
    { status: 0, stdout: '{"status":"ok"}', stderr: 'HTTP 422' },
    { status: 0, stdout: '{"status":"ok"}', stderr: 'HTTP/1.1 401 Unauthorized' },
    { status: 0, stdout: '{"status":"ok"}', stderr: 'HTTP/2 503 Service Unavailable' },
    { status: 0, stdout: '{"status":"ok","error_code":"050010"}' },
    { status: 0, stdout: '{"status":"ok"}', stderr: '{"error_code":"050000"}' },
    { status: 0, stdout: '{"status":"ok"}', stderr: 'unexpected EOF' },
    { status: 0, stdout: 'not JSON' },
    { status: 0, stdout: '{}' },
  ]) {
    const calls = [];
    diagnostic.collect('last', env, (cli, args, options) => {
      calls.push(args);
      if (args[1] === 'get') return configResult(options.env);
      return args[1] === 'check' ? result : { status: 0, stdout: '{}' };
    });
    assert.equal(calls.length, 2, JSON.stringify(result));
  }
});

test('rejected help cannot authorize detail and unusable detail cannot observe the original target', t => {
  const { env } = fixture(t);
  activate(env);
  incident(env);
  for (const stderr of ['unexpected EOF', '{"status":"error","code":"050000"}']) {
    let calls = 0;
    const report = diagnostic.collect('last', env, (cli, args, options) => {
      calls++;
      if (args[1] === 'get') return configResult(options.env);
      return { status: 0, stdout: args.includes('--help') ? '--id string --output string' :
        '{"status":"ok"}', stderr: args.includes('--help') ? stderr : '' };
    });
    assert.equal(calls, 3);
    assert.equal(report.plan.observations.detailObserved, false);
  }
  for (const stdout of ['', 'Error: cannot fetch resource', '{}',
    '{"status":"ok"}', '{"id":"unrelated-target","status":"available"}']) {
    const report = diagnostic.collect('last', env, (cli, args, options) => {
      if (args[1] === 'get') return configResult(options.env);
      return { status: 0, stdout: args[1] === 'check' ? '{"status":"ok"}' :
        args.includes('--help') ? '--id string --output string' : stdout };
    });
    assert.equal(report.collectionStatus, 'detail-failed');
    assert.equal(report.plan.observations.detailObserved, false);
  }
});

test('bounded display text cannot change full-response structured verdicts', t => {
  const { env } = fixture(t);
  activate(env);
  incident(env);
  for (const denied of [false, true]) {
    const report = diagnostic.collect('last', env, (cli, args, options) => {
      if (args[1] === 'get') {
        const config = JSON.parse(configResult(options.env).stdout);
        return { status: 0, stdout: JSON.stringify({ padding: 'x'.repeat(9000), ...config }) };
      }
      return { status: 0, stdout: args[1] === 'check' ? '{"status":"ok"}' :
        args.includes('--help') ? '--id string --output string' :
          '{"data":{"uuid":"source-original","status":"available"}}',
      stderr: args[1] === 'check' && denied ? 'x'.repeat(9000) + ' HTTP 401 Unauthorized' : '' };
    });
    assert.equal(report.collectionStatus, denied ? 'connection-unverified' : 'detail-observed');
    assert.equal(report.plan.observations.currentConnection, denied ? 'unverified' : 'verified-now');
    const stored = JSON.parse(fs.readFileSync(report.file, 'utf8'));
    assert.deepEqual(diagnostic.diagnosticPlan(diagnostic.readIncident('last', env), 'auto', stored),
      report.plan);
  }
});

test('missing detail capability never produces guessed resource commands', t => {
  const { env } = fixture(t);
  activate(env);
  incident(env);
  const calls = [];
  diagnostic.collect('last', env, (cli, args, options) => {
    calls.push(args);
    if (args[1] === 'get') return configResult(options.env);
    return { status: 0, stdout: args.includes('--help') ? 'unsupported flags' : '{"status":"ok"}' };
  });
  assert.equal(calls.length, 3);
  assert.equal(calls.some(args => args.includes('--id')), false);
});

test('actual config readback must match the original target, product and policy before network checks', t => {
  const { env } = fixture(t);
  activate(env);
  incident(env);
  for (const overrides of [{ host: 'https://other.example.test' }, { scene: 'migration' },
    { insecure: false }, { debug: true }, { host: undefined }]) {
    let calls = 0;
    const report = diagnostic.collect('last', env, (cli, args, options) => {
      calls++;
      const config = JSON.parse(configResult(options.env).stdout);
      return { status: 0, stdout: JSON.stringify({ ...config, ...overrides }) };
    });
    assert.equal(calls, 1);
    assert.equal(report.collectionStatus, 'context-unverified');
    assert.equal(report.plan.observations.currentConnection, 'unverified');
  }
});

test('plans distinguish original failure, current health and unproven acceptance stages', t => {
  const { env } = fixture(t);
  activate(env);
  incident(env, { args: ['host', 'sync', '--ids', 'source-original'] });
  const row = diagnostic.readIncident('last', env);
  const before = fs.readFileSync(path.join(env.HYPERBDR_WORKFLOW_CONFIG_HOME, 'diagnostics', row.id + '.json'));
  const plan = diagnostic.diagnosticPlan(row);
  assert.equal(plan.focus, 'sync');
  assert.equal(plan.observations.originalOutcome, 'unknown');
  assert.equal(plan.observations.currentConnection, 'not-observed');
  assert.equal(plan.causeConfirmed, false);
  assert.equal(plan.historicalCauseEstablished, false);
  assert.ok(plan.checks.some(check => check.id === 'original-sync'));
  assert.ok(plan.checks.every(check => check.mode === 'read-only'));
  assert.deepEqual(fs.readFileSync(path.join(env.HYPERBDR_WORKFLOW_CONFIG_HOME, 'diagnostics', row.id + '.json')), before);
  const registration = diagnostic.diagnosticPlan(row, 'agent-registration');
  for (const stage of Object.values(registration.acceptance)) assert.equal(stage, 'not-established');
  assert.ok(registration.checks.some(check => check.id === 'host-identity'));
  assert.throws(() => diagnostic.diagnosticPlan(row, 'private-arbitrary-stage'));
  assert.throws(() => diagnostic.diagnosticPlan(row, 'sync', { schema: 1, incidentId: 'other' }));
});

test('stage routing does not turn generic host reads into registration failures or migration into DR', t => {
  const { env } = fixture(t);
  incident(env);
  const row = diagnostic.readIncident('last', env);
  assert.equal(diagnostic.diagnosticPlan(row).focus, 'resource');
  for (const [route, stage] of [['host register', 'agent-registration'],
    ['cloud-account create', 'cloud-account'], ['cloud-sync-gateway create', 'gateway-build'],
    ['cloud-sync-gateway delete', 'resource'], ['host clean', 'resource']]) {
    assert.equal(diagnostic.diagnosticPlan({ ...row, route }).focus, stage);
  }
  const migration = { ...row, route: 'host boot', original: { ...row.original, product: 'hypermotion' } };
  assert.equal(diagnostic.diagnosticPlan(migration).focus, 'migration');
  assert.equal(diagnostic.diagnosticPlan(migration, 'drill').focus, 'migration');
});

test('question defaults to ten-minute knowledge wait and includes only controlled stage context', t => {
  const { env } = fixture(t);
  incident(env);
  const row = diagnostic.readIncident('last', env);
  assert.equal(diagnostic.KNOWLEDGE_WAIT_SECONDS, 600);
  const question = diagnostic.knowledgeQuestion(row, 'agent-registration');
  assert.match(question, /workflow stage: agent-registration/);
  assert.match(question, /explicitly uncited investigation leads/);
  for (const secret of ['source-original', key, lensKey]) assert.equal(question.includes(secret), false);
  assert.throws(() => diagnostic.knowledgeQuestion(row, 'secret-stage'));
  const result = spawnSync(process.execPath, [path.join(__dirname, 'failure-diagnostics.js'),
    'question', row.id, 'agent-registration'], { env, encoding: 'utf8', timeout: 10000 });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).waitSeconds, 600);
});

test('changed original context refuses collection before any network call', t => {
  const { env } = fixture(t);
  const ctx = activate(env);
  incident(env);
  const row = JSON.parse(fs.readFileSync(ctx.contextFile));
  writeJSON(ctx.contextFile, { ...row, endpoint: 'https://changed.example.test' });
  let calls = 0;
  assert.throws(() => diagnostic.collect('last', env, () => { calls++; }));
  assert.equal(calls, 0);
});

test('same-address credential changes refuse collection instead of silently using another account', t => {
  const { env } = fixture(t);
  const ctx = activate(env);
  incident(env);
  require('./connection-settings').writeConnection({
    apiKey: 'sl_agent_' + 'c'.repeat(64),
    env: { ...env, HYPERBDR_WORKFLOW_CONFIG_HOME: ctx.configHome },
  });
  let calls = 0;
  assert.throws(() => diagnostic.collect('last', env, () => { calls++; }));
  assert.equal(calls, 0);
});

test('knowledge question never includes unrecognized record fields', t => {
  const { env } = fixture(t);
  incident(env);
  const row = diagnostic.readIncident('last', env);
  row.diagnosis = { category: 'private-raw-log', codes: ['secret-code', '050010'] };
  const question = diagnostic.knowledgeQuestion(row);
  assert.doesNotMatch(question, /private-raw-log|secret-code/);
  assert.match(question, /unclassified/);
  assert.match(question, /product not established/);
});

test('legacy session endpoint mismatch never follows another connection', t => {
  const { home, env } = fixture(t);
  require('./connection-settings').writeConnection({ url: 'https://original.example.test', env });
  const session = require('./workflow-state').createSession();
  session.fields.environmentUrl = { status: 'verified', value: 'https://original.example.test' };
  session.fields.product = { status: 'verified', value: 'hyperbdr' };
  const sessionFile = path.join(home, 'session.json');
  writeJSON(sessionFile, session);
  const pinned = { ...env, HYPERBDR_WORKFLOW_SESSION: sessionFile, HYPERBDR_HOST: 'https://original.example.test',
    HYPERBDR_SCENE: 'dr' };
  incident(pinned);
  require('./connection-settings').writeConnection({ url: 'https://other.example.test', env });
  let calls = 0;
  assert.throws(() => diagnostic.collect('last', env, () => { calls++; }));
  assert.equal(calls, 0);
});

test('invalid incident selectors cannot traverse outside private diagnostics', t => {
  const { env } = fixture(t);
  for (const selector of ['../context', 'not-a-uuid', key])
    assert.throws(() => diagnostic.readIncident(selector, env));
});

test('wrapper captures actual failures without recording successful commands', { skip: process.platform === 'win32' }, t => {
  const { home, env } = fixture(t);
  const script = path.join(__dirname, 'connection-settings.js');
  const fake = path.join(home, 'fake-cli');
  const run = source => {
    fs.writeFileSync(fake, '#!/usr/bin/env node\n' + source, { mode: 0o700 });
    return spawnSync(process.execPath, [script, fake, 'host', 'list'], {
      env, encoding: 'utf8', timeout: 30000,
    });
  };
  assert.equal(run('console.log("ok")').status, 0);
  assert.equal(fs.existsSync(path.join(home, 'diagnostics')), false);
  const failure = run('console.error("unexpected EOF");process.exit(7)');
  assert.equal(failure.status, 7);
  assert.match(failure.stderr, /\[DIAGNOSTIC\]/);
  assert.equal(diagnostic.readIncident('last', env).diagnosis.category, 'timeout-or-disconnection');
  const backend = run('console.log(JSON.stringify({success:false,code:"050000"}))');
  assert.equal(backend.status, 1);
  assert.equal(diagnostic.readIncident('last', env).stage, 'BACKEND_RESPONSE');
});

test('diagnostic storage failure does not replace the child exit code', { skip: process.platform === 'win32' }, t => {
  const { home, env } = fixture(t);
  fs.writeFileSync(path.join(home, 'diagnostics'), 'not-a-directory');
  const fake = path.join(home, 'fake-cli');
  fs.writeFileSync(fake, '#!/usr/bin/env node\nprocess.exit(19)', { mode: 0o700 });
  const result = spawnSync(process.execPath, [path.join(__dirname, 'connection-settings.js'),
    fake, 'host', 'list'], { env, encoding: 'utf8', timeout: 30000 });
  assert.equal(result.status, 19);
  assert.match(result.stderr, /Could not save private evidence/);
});
