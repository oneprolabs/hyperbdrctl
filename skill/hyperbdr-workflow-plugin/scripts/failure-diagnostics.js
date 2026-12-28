#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { configHome } = require('./init-private-input');
const { readJSON, writeJSON, selectedContext, digest } = require('./product-context');
const { commandPolicy, flagValues } = require('./command-policy');
const { redactOutput, secretValues } = require('./output-redaction');

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const SUCCESS_CODES = new Set(['0', '200', '00000000']);
const STAGES = new Set(['CLI_PATH', 'CONNECTION_CONTEXT', 'API_KEY_CAPABILITY',
  'EXECUTION_POLICY', 'CLI_START', 'CLI_EXIT', 'BACKEND_RESPONSE', 'CONTEXT_VERIFICATION']);
const DETAILS = new Set(['host', 'cloud-account', 'cloud-sync-gateway', 'production-site', 'oss']);
const CATEGORIES = new Set(['unclassified', 'local-launch', 'connection-context', 'cli-capability',
  'execution-policy', 'cli-defect', 'timeout-or-disconnection', 'authentication', 'permission',
  'transport', 'backend-050010', 'backend-050000', 'backend-response']);
const FOCUSES = new Set(['connection', 'agent-registration', 'cloud-account',
  'gateway-build', 'sync', 'drill', 'migration', 'resource', 'local-execution']);
const KNOWLEDGE_WAIT_SECONDS = 600;
const DEPENDENCIES = ['boot-loader-image-id', 'image-id', 'flavor-id',
  'network-id', 'subnet-id', 'system-disk-type-id'];
const CLI_DEFECT_MESSAGE = 'The pinned CLI reported the known boot-loader-image-id defect. ' +
  'Stop preview and retry; preserve the CLI version and digest. ' +
  'Upgrading or replacing the CLI requires explicit user approval.';
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
function connectionDigest(env) {
  return digest(Object.fromEntries(['HYPERBDR_HOST', 'HYPERBDR_SCENE', 'HYPERBDR_INSECURE',
    'HYPERBDR_API_KEY', 'HYPERBDR_USERNAME', 'HYPERBDR_PASSWORD']
    .map(key => [key, env[key] || ''])));
}
function need(condition) {
  if (!condition) throw new Error('Diagnostic requires the original private incident and connection');
}
function directory(env = process.env) {
  const home = env.HYPERBDR_WORKFLOW_CONTEXT_ROOT || configHome(env);
  need(path.isAbsolute(home));
  const relative = path.relative(path.resolve(__dirname, '..'), home);
  need(relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative));
  return path.join(home, 'diagnostics');
}
function envelope(text) {
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}
function formattedRemoteError(text) {
  // The native CLI writes a localized four-field error even with -o json.
  const block = /^(?:authentication before submission: )?(?:Error|\u9519\u8bef|\u30a8\u30e9\u30fc): [^\r\n]*\r?\n(?:Details|\u8be6\u60c5|\u8a73\u7d30): [\s\S]*\r?\n(?:Code|\u9519\u8bef\u7801|\u30b3\u30fc\u30c9): (\d{1,16}|-)\r?\n(?:Trace ID|\u8ffd\u8e2aID|\u30c8\u30ec\u30fc\u30b9 ID): ([^\r\n]*)$/m
    .exec(String(text).trimEnd());
  if (!block) return {};
  return { code: block[1] === '-' ? undefined : block[1], trace_id: block[2] };
}
function backendFailure(text) {
  const value = envelope(text);
  const emptyError = value.error && typeof value.error === 'object' &&
    !Array.isArray(value.error) && Object.keys(value.error).length === 0;
  return value.success === false || ['failed', 'error'].includes(value.status) ||
    [value.http_status, value.status_code, value.error?.status_code]
      .some(status => Number(status) >= 400 && Number(status) <= 599) ||
    (Boolean(value.error) && !emptyError) || [value.code, value.error_code].some(code =>
      code !== undefined && !SUCCESS_CODES.has(String(code)));
}
function failedResult(result = {}) {
  const exitCode = result.status ?? result.exitCode;
  return Boolean(result.error || result.error?.code || result.spawnCode || result.signal ||
    (Number.isInteger(exitCode) && exitCode !== 0) ||
    backendFailure(result.stdout || '') || backendFailure(result.stderr || ''));
}
function failureDependency(result = {}) {
  if (!failedResult(result)) return null;
  // Do not reclassify structured or quoted transport payloads as the CLI's
  // plain-text dependency failure. Only inspect standalone raw output lines.
  const text = `${result.stdout || ''}\n${result.stderr || ''}`.split(/\r?\n/)
    .filter(line => !/^[\s]*[\[{"]/.test(line))
    .join('\n');
  return DEPENDENCIES.find(name =>
    new RegExp(`(?:^|[^A-Za-z0-9_-])${name}: no candidates available(?=$|[^A-Za-z0-9_-])`).test(text)) || null;
}
function cliDefect(result = {}) {
  return failureDependency(result) === 'boot-loader-image-id';
}
function rejected(result) {
  const observed = classify({ stage: 'CLI_EXIT', stdout: result.stdout,
    stderr: result.stderr, spawnCode: result.error?.code || result.spawnCode });
  return Boolean(result.error || result.spawnCode || result.status !== 0 ||
    backendFailure(result.stdout) || backendFailure(result.stderr) ||
    observed.httpStatus !== null ||
    ['timeout-or-disconnection', 'authentication', 'permission', 'transport'].includes(observed.category));
}
function contextMatches(result, original) {
  const value = envelope(result.stdout);
  return ['hyperbdr', 'hypermotion'].includes(original.product) &&
    !rejected(result) && value.host === original.endpoint &&
    value.scene === (original.product === 'hypermotion' ? 'migration' : 'dr') &&
    typeof value.insecure === 'boolean' &&
    value.insecure === original.insecure && !value.debug;
}
function detailMatches(result, target) {
  if (rejected(result)) return false;
  const value = envelope(result.stdout);
  return [value, value.data].some(row => row && typeof row === 'object' &&
    !Array.isArray(row) && [row.id, row.uuid].some(id => String(id) === target));
}
function identifier(value) {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(value) &&
    !/sl_agent_/i.test(value) ? value : null;
}
function classify({ stage, stdout = '', stderr = '', spawnCode = null,
  status, exitCode, signal, error }) {
  const payloads = [envelope(stdout), envelope(stderr)];
  const metadata = [...payloads, formattedRemoteError(stdout), formattedRemoteError(stderr)];
  const codes = [...new Set(metadata.flatMap(row => [row.code, row.error_code, row.error?.code])
    .filter(value => typeof value === 'string' || typeof value === 'number')
    .map(String).filter(value => /^[A-Za-z0-9_-]{1,32}$/.test(value)))];
  const traceIds = [...new Set(metadata.flatMap(row => [row.trace_id, row.error?.trace_id])
    .filter(value => typeof value === 'string' &&
      /^(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(value)))];
  const httpStatus = payloads.flatMap(row => [row.http_status, row.status_code, row.error?.status_code])
    .map(Number).find(value => Number.isInteger(value) && value >= 400 && value <= 599) ||
    Number((`${stdout}\n${stderr}`.match(/(?:HTTP(?:\/\d+(?:\.\d+)?)?|status(?:\s+code)?|request failed)\s*[:=( ]\s*([45]\d{2})\b/i) || [])[1]) || null;
  const text = `${stdout}\n${stderr}`;
  let category = 'unclassified';
  let next = 'Inspect the original task or failing-stage details; do not infer a cause from exit code alone.';
  if (cliDefect({ status, exitCode, signal, error, spawnCode, stdout, stderr })) {
    category = 'cli-defect';
    next = 'Stop preview and retry. Preserve the pinned CLI version and digest; upgrading or replacing it requires explicit user approval.';
  } else if (['CLI_PATH', 'CLI_START'].includes(stage) || ['ENOENT', 'EACCES', 'ENOEXEC'].includes(spawnCode)) {
    category = 'local-launch';
    next = 'Check the pinned executable path, integrity and execution permissions without downloading or replacing it.';
  } else if (stage === 'CONNECTION_CONTEXT') {
    category = 'connection-context';
    next = 'Inspect the original context/session references and endpoint match; do not switch to the current default.';
  } else if (stage === 'API_KEY_CAPABILITY') {
    category = 'cli-capability';
    next = 'Inspect config set --help on the pinned CLI; distinguish probe failure from missing authentication support.';
  } else if (stage === 'EXECUTION_POLICY') {
    category = 'execution-policy';
    next = 'Inspect the original approved invocation and pending receipt; do not remove its reservation or replay it.';
  } else if (spawnCode === 'ETIMEDOUT' || /ETIMEDOUT|timed?\s*out|unexpected EOF|\bEOF\b/i.test(text)) {
    category = 'timeout-or-disconnection';
    next = 'Read the original task/resource and timestamps. A timeout or EOF does not establish nonacceptance.';
  } else if (httpStatus === 401 || (httpStatus !== 403 && (codes.includes('00000999') ||
      /AuthenticationException|InvalidCredentialsError|authentication failed|\u8ba4\u8bc1\u5931\u8d25|\u8a8d\u8a3c\u306b\u5931\u6557\u3057\u307e\u3057\u305f|Permission denied \((?:publickey|password)/i.test(text)))) {
    category = 'authentication';
    next = 'Check the supplied authentication method and exact target; do not try a different credential method automatically.';
  } else if (httpStatus === 403) {
    category = 'permission';
    next = 'Inspect the original operation permission and returned rejection; do not infer license capacity or switch accounts.';
  } else if (/ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|ENETUNREACH/.test(text) ||
      ['ECONNREFUSED', 'ENOTFOUND', 'EHOSTUNREACH', 'ENETUNREACH'].includes(spawnCode)) {
    category = 'transport';
    next = 'Check the exact endpoint, direction and failing hop; distinguish name resolution from port reachability.';
  } else if (codes.includes('050010')) {
    category = 'backend-050010';
    next = 'Retain the original trace and failed step; the product meaning of this code is unverified, not a network diagnosis.';
  } else if (codes.includes('050000')) {
    category = 'backend-050000';
    next = 'Retain the original trace and failed step; the product meaning of this code is unverified, not permission to resubmit.';
  } else if (codes.length || backendFailure(stdout) || backendFailure(stderr)) {
    category = 'backend-response';
    next = 'Read the original backend error and task details; verify its supported error-code meaning before proposing a remedy.';
  }
  return { category, codes, traceIds, httpStatus, causeConfirmed: false, next };
}
function recordFailure({ stage, args = [], cli, result = {}, env = process.env,
  dispatched = false } = {}) {
  need(STAGES.has(stage));
  const secrets = secretValues(args, env);
  const defect = cliDefect(result);
  const stdout = defect ? '' : redactOutput(String(result.stdout || ''), secrets).slice(0, 8192);
  const stderr = defect ? CLI_DEFECT_MESSAGE
    : redactOutput(String(result.stderr || ''), secrets).slice(0, 8192);
  let policy = { kind: 'unknown', route: null };
  try { policy = commandPolicy(args); } catch {}
  let context = null;
  try { context = selectedContext(env); } catch {}
  let session = null;
  try {
    if (env.HYPERBDR_WORKFLOW_SESSION) {
      session = require('./workflow-state').readState(env.HYPERBDR_WORKFLOW_SESSION);
    }
  } catch {}
  const stepId = identifier(env.HYPERBDR_WORKFLOW_STEP);
  const attempt = session?.attempts?.[stepId];
  const ids = [...new Set(['--id', '--ids'].flatMap(flag => flagValues(args, flag)
    .flatMap(value => String(value).split(',')).map(identifier).filter(Boolean)))];
  let endpoint = context?.endpoint || null;
  try { endpoint ||= require('./connection-settings').normalizeUrl(env.HYPERBDR_HOST); } catch {}
  let cliDigest = null;
  try { if (path.isAbsolute(cli)) cliDigest = sha(fs.readFileSync(cli)); } catch {}
  let connectionFingerprint = null;
  let connectionInsecure = null;
  try {
    const effective = require('./connection-settings').connectionEnvironment(args, env);
    connectionFingerprint = connectionDigest(effective);
    if (['true', 'false'].includes(effective.HYPERBDR_INSECURE))
      connectionInsecure = effective.HYPERBDR_INSECURE === 'true';
  } catch {}
  const id = crypto.randomUUID();
  const record = {
    schema: 1, id, createdAt: new Date().toISOString(), stage,
    route: policy.route, kind: policy.kind,
    outcome: dispatched && policy.kind === 'write' ? 'unknown'
      : dispatched ? 'command-failed' : 'not-dispatched',
    original: {
      context, endpoint, product: context?.product ||
        (env.HYPERBDR_SCENE === 'migration' ? 'hypermotion' : env.HYPERBDR_SCENE === 'dr' ? 'hyperbdr' : null),
      sessionFile: path.isAbsolute(env.HYPERBDR_WORKFLOW_SESSION || '') ? env.HYPERBDR_WORKFLOW_SESSION : null,
      stepId, taskId: identifier(attempt?.taskId), resourceId: identifier(attempt?.resourceId),
      targetIds: ids, cliPath: cliDigest ? cli : null, cliDigest, connectionFingerprint,
      insecure: context?.insecure ?? connectionInsecure,
      lockRef: path.isAbsolute(env.HYPERBDR_WORKFLOW_CLI_LOCK || '') ? env.HYPERBDR_WORKFLOW_CLI_LOCK : null,
    },
    exitCode: Number.isInteger(result.status) ? result.status : null,
    signal: /^[A-Z0-9]{1,24}$/.test(result.signal || '') ? result.signal : null,
    spawnCode: /^[A-Z0-9_]{1,32}$/.test(result.error?.code || '') ? result.error.code : null,
    stdout, stderr,
  };
  record.diagnosis = defect
    ? classify({ stage, stdout: result.stdout, stderr: result.stderr, status: result.status,
      exitCode: result.exitCode, signal: result.signal, error: result.error, spawnCode: result.spawnCode })
    : classify(record);
  const home = directory(env);
  const file = path.join(home, `${id}.json`);
  writeJSON(file, record, true);
  writeJSON(path.join(home, 'latest.json'), { schema: 1, id });
  return { id, file, category: record.diagnosis.category, outcome: record.outcome };
}
function readIncident(selector = 'last', env = process.env) {
  const home = directory(env);
  const id = selector === 'last' ? readJSON(path.join(home, 'latest.json')).id : selector;
  need(UUID.test(id));
  const row = readJSON(path.join(home, `${id}.json`));
  need(row.schema === 1 && row.id === id && STAGES.has(row.stage) &&
    row.original && typeof row.original === 'object');
  return row;
}
function collect(selector = 'last', env = process.env, run = spawnSync) {
  const record = readIncident(selector, env);
  const original = record.original;
  need(path.isAbsolute(original.cliPath || '') &&
    sha(fs.readFileSync(original.cliPath)) === original.cliDigest);
  need(original.context || original.sessionFile);
  const base = { ...env, HYPERBDR_HOST: '', HYPERBDR_SCENE: '',
    HYPERBDR_API_KEY: '', HYPERBDR_USERNAME: '', HYPERBDR_PASSWORD: '',
    HYPERBDR_WORKFLOW_CONTEXT: original.context?.contextFile || '',
    HYPERBDR_WORKFLOW_SESSION: original.sessionFile || '',
    HYPERBDR_WORKFLOW_CLI_LOCK: original.lockRef || '' };
  if (original.context) {
    need(digest(require('./product-context').snapshot(original.context.contextFile)) === digest(original.context));
  }
  const child = require('./connection-settings').connectionEnvironment([], base);
  need(child.HYPERBDR_HOST === original.endpoint);
  need(original.connectionFingerprint && connectionDigest(child) === original.connectionFingerprint);
  if (!original.context) {
    need(original.product &&
      child.HYPERBDR_SCENE === (original.product === 'hypermotion' ? 'migration' : 'dr'));
  }
  if (record.diagnosis?.category === 'cli-defect') {
    const report = { schema: 1, incidentId: record.id, observedAt: new Date().toISOString(),
      original: { endpoint: original.endpoint, product: original.product, taskId: original.taskId },
      outcome: record.outcome, collectionStatus: 'cli-defect', probes: [], repairsPerformed: false };
    report.plan = diagnosticPlan(record, 'auto', report);
    const file = path.join(directory(env), `${record.id}-evidence-${crypto.randomUUID()}.json`);
    writeJSON(file, report, true);
    return { file, ...report };
  }
  const commands = [['config', 'get', '-o', 'json'], ['config', 'check', '-o', 'json']];
  const group = record.route?.split(' ')[0];
  const ids = [...new Set([original.resourceId, ...original.targetIds].filter(Boolean))];
  const detail = DETAILS.has(group) && ids.length === 1
    ? [group, 'detail', '--id', ids[0], '-o', 'json'] : null;
  if (detail) commands.push([group, 'detail', '--help']);
  const probes = [];
  let collectionStatus = 'connection-unverified';
  const expected = { ...original, insecure: child.HYPERBDR_INSECURE === 'true' };
  for (const args of commands) {
    need(commandPolicy(args).kind === 'read');
    const result = run(original.cliPath, args, {
      env: child, encoding: 'utf8', timeout: 10000, maxBuffer: 1024 * 1024,
      shell: false, windowsHide: true,
    });
    const secrets = secretValues(args, child);
    // Persist full-response decisions separately from bounded display text.
    const verdict = {
      contextMatched: args[0] === 'config' && args[1] === 'get' && contextMatches(result, expected),
      connectionVerified: args[0] === 'config' && args[1] === 'check' &&
        !rejected(result) && envelope(result.stdout).status === 'ok',
      detailObserved: args[1] === 'detail' && !args.includes('--help') && detailMatches(result, ids[0]),
    };
    probes.push({
      command: args, observedAt: new Date().toISOString(),
      verdict,
      exitCode: Number.isInteger(result.status) ? result.status : null,
      stdout: redactOutput(String(result.stdout || ''), secrets).slice(0, 8192),
      stderr: redactOutput(String(result.stderr || ''), secrets).slice(0, 8192),
      spawnCode: /^[A-Z0-9_]{1,32}$/.test(result.error?.code || '') ? result.error.code : null,
    });
    if (args[0] === 'config' && args[1] === 'get' && !verdict.contextMatched) {
      collectionStatus = 'context-unverified';
      break;
    }
    // A rejected or contradictory check is evidence, not permission for more probes.
    if (args[0] === 'config' && args[1] === 'check') {
      if (!verdict.connectionVerified) break;
      collectionStatus = detail ? 'detail-unsupported' : 'connection-verified';
    }
    if (args.includes('--help') && !rejected(result) &&
        /--id(?:[\s=]|$)/.test(result.stdout || '') &&
        /(?:--output|-o)(?:[\s,=]|$)/.test(result.stdout || '')) commands.push(detail);
    if (args[1] === 'detail' && !args.includes('--help')) {
      collectionStatus = verdict.detailObserved ? 'detail-observed' : 'detail-failed';
    }
  }
  const report = { schema: 1, incidentId: record.id, observedAt: new Date().toISOString(),
    original: { endpoint: original.endpoint, product: original.product, taskId: original.taskId },
    outcome: record.outcome, collectionStatus, probes, repairsPerformed: false };
  report.plan = diagnosticPlan(record, 'auto', report);
  const file = path.join(directory(env), `${record.id}-evidence-${crypto.randomUUID()}.json`);
  writeJSON(file, report, true);
  return { file, ...report };
}
function diagnosticPlan(record, focus = 'auto', evidence = null) {
  need(focus === 'auto' || FOCUSES.has(focus));
  const product = record.original.product;
  const route = record.route || '';
  if (focus === 'auto') {
    if (['CLI_PATH', 'CLI_START', 'API_KEY_CAPABILITY', 'EXECUTION_POLICY'].includes(record.stage))
      focus = 'local-execution';
    else if (record.stage === 'CONNECTION_CONTEXT' || route.startsWith('config ')) focus = 'connection';
    else if (route === 'host register') focus = 'agent-registration';
    else if (route === 'host sync') focus = 'sync';
    else if (route === 'host boot') focus = product === 'hypermotion' ? 'migration' : 'drill';
    else if (route === 'cloud-sync-gateway create') focus = 'gateway-build';
    else if (route.startsWith('cloud-account ')) focus = 'cloud-account';
    else focus = 'resource';
  }
  // DR task semantics must not be imported by a suggested focus.
  if (product === 'hypermotion' && focus === 'drill') focus = 'migration';
  let currentConnection = 'not-observed';
  let detailObserved = false;
  if (evidence) {
    need(evidence.schema === 1 && evidence.incidentId === record.id &&
      evidence.original?.endpoint === record.original.endpoint &&
      evidence.original?.product === product && evidence.outcome === record.outcome &&
      Array.isArray(evidence.probes));
    const get = evidence.probes.find(probe => probe.command?.join(' ') === 'config get -o json');
    const check = evidence.probes.find(probe => probe.command?.join(' ') === 'config check -o json');
    currentConnection = get?.verdict?.contextMatched === true &&
      check?.verdict?.connectionVerified === true ? 'verified-now' : 'unverified';
    detailObserved = currentConnection === 'verified-now' && evidence.probes.some(probe =>
      probe.command?.[1] === 'detail' && !probe.command.includes('--help') &&
      probe.verdict?.detailObserved === true);
  }
  const checks = {
    'local-execution': [
      ['local-stage', 'Inspect the recorded launch/capability/policy stage and original executable or approval evidence.'],
      ['reservation', 'Keep the original reservation and reconcile any submitted task; fixing a local error is not permission to replay.'],
    ],
    connection: [
      ['target-readback', 'Compare actual CLI endpoint, product scene and TLS policy with the original context.'],
      ['authentication-layer', 'Distinguish service authentication, account state and transport using the exact original response; do not switch credentials.'],
    ],
    'agent-registration': [
      ['acceptance-stages', 'Verify installation, service state, destination, platform registration, online state and business validation separately.'],
      ['host-identity', 'Correlate exact host identity and destination with the original registration task, not hostname or service-running alone.'],
      ['agent-logs', 'Use original installer output and actual installed Agent runtime logs around the failure time.'],
      ['registration-task', 'Inspect original registration task details and trace; missing inventory alone does not prove installation failed.'],
      ['observability', 'If logs cannot be collected, distinguish offline state, permissions and collection-task failure; do not conclude network failure.'],
    ],
    'cloud-account': [
      ['account-inventory', 'Read all relevant inventory pages and exact account details; duplicate text is not proof of a healthy reusable account.'],
      ['provider-rejection', 'Separate provider authorization/parameters from orchestration using the original provider code and task stage.'],
    ],
    'gateway-build': [
      ['gateway-task', 'Find the original gateway build task and its actual terminal state, failed step and trace.'],
      ['provider-orchestration', 'Compare provider-side resource/permission evidence with orchestration logs; a retry button does not establish cause.'],
      ['topology', 'Check only the actual failing hop, address, direction and proxy contract; log collection failure alone is not a network diagnosis.'],
      ['build-or-runtime', 'Separate image/resource orchestration from a built gateway runtime failure before choosing logs.'],
    ],
    sync: [
      ['original-sync', 'Observe the original sync task, configured retry state and timestamps; distinguish retrying from terminal failure.'],
      ['sync-stage', 'Separate source capture, transfer and destination storage using the actual provider/storage mode and failed step.'],
      ['progress', 'Compare progress/bytes/heartbeat over time; low CPU or a later timeout alone does not prove an earlier failure or a hang.'],
    ],
    drill: [
      ['original-drill', 'Read the original recovery task and distinguish scheduling, disk preparation, attach and boot stages.'],
      ['recovery-evidence', 'Correlate exact target resource and failed step with provider/storage-specific logs; VM boot alone is not business validation.'],
    ],
    migration: [
      ['migration-contract', 'Use the verified migration task and installed capability; do not relabel DR Drill, cleanup or rollback as migration cutover.'],
      ['migration-progress', 'Separate transfer, target validation and cutover; none implies authorization for production traffic changes.'],
    ],
    resource: [
      ['exact-resource', 'Use the original resource/task IDs and supported detail or task help; do not infer a registration failure from a generic host query.'],
    ],
  };
  return {
    schema: 1, incidentId: record.id, focus, product: product || 'unknown',
    basis: 'local-evidence-and-uncited-product-investigation-leads',
    observations: { incidentAt: record.createdAt, evidenceAt: evidence?.observedAt || null,
      originalOutcome: record.outcome, originalTaskKnown: Boolean(record.original.taskId),
      currentConnection, detailObserved },
    acceptance: { installation: 'not-established', services: 'not-established',
      registration: 'not-established', online: 'not-established', business: 'not-established' },
    causeConfirmed: false, historicalCauseEstablished: false,
    checks: checks[focus].map(([id, goal]) => ({ id, goal, mode: 'read-only' })),
    correlation: {
      required: true,
      goal: 'Correlate failure-time task state, timezone/time window and trace/request chain; current configuration or health cannot prove historical cause.',
    },
    stop: 'No automatic retry, restart, replacement, deletion, task resubmission or environment switch.',
  };
}
function knowledgeQuestion(record, focus = 'auto') {
  const product = record.original.product === 'hypermotion' ? 'HyperMotion'
    : record.original.product === 'hyperbdr' ? 'HyperBDR' : 'HyperBDR/HyperMotion (product not established)';
  const category = CATEGORIES.has(record.diagnosis?.category) ? record.diagnosis.category : 'unclassified';
  const codes = Array.isArray(record.diagnosis?.codes) ? record.diagnosis.codes : [];
  const code = [...new Set(codes.filter(value => ['050000', '050010'].includes(value)))].join(', ') || 'not established';
  const plan = diagnosticPlan(record, focus);
  return `For ${product}, explain documented read-only diagnosis for category ${category}; ` +
    `workflow stage: ${plan.focus}; observed error code (meaning unverified): ${code}. ` +
    'Separate observed symptoms from possible causes, and installation, registration, online and business acceptance. ' +
    'State applicable versions, topology and prerequisites; cite document paths and lines. ' +
    'If citations are unavailable, give explicitly uncited investigation leads and checks, not fabricated sources. ' +
    'Do not invent CLI commands or authorize retries, deletion, restart, replacement or cutover. ' +
    'After timeout or EOF, reconcile the original task before any resubmission. If evidence is missing, say unknown.';
}
if (require.main === module) {
  try {
    const [command = 'show', selector = 'last', ...extra] = process.argv.slice(2);
    need(extra.length === 0 || ['plan', 'question'].includes(command) && extra.length === 1);
    let result;
    if (command === 'show') result = readIncident(selector);
    else if (command === 'collect') result = collect(selector);
    else if (command === 'plan') result = diagnosticPlan(readIncident(selector), extra[0] || 'auto');
    else if (command === 'question') result = { incidentId: readIncident(selector).id,
      question: knowledgeQuestion(readIncident(selector), extra[0] || 'auto'),
      waitSeconds: KNOWLEDGE_WAIT_SECONDS, containsRawLogs: false };
    else throw new Error('Unknown diagnostic command');
    console.log(JSON.stringify(result));
  } catch {
    console.error('Diagnostic unavailable: check the incident ID, original private context/session and pinned executable. No repair or original operation was retried.');
    process.exitCode = 1;
  }
}
module.exports = { backendFailure, classify, recordFailure, readIncident, collect, knowledgeQuestion,
  diagnosticPlan, cliDefect, failureDependency, KNOWLEDGE_WAIT_SECONDS,
  CLI_DEFECT_MESSAGE, DEPENDENCIES };
