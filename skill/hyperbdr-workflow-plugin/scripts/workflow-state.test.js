'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createSession, transition, view, summary, checkStep, resolvedPreview, digest, store, readState } = require('./workflow-state');
const { CAPABILITIES, recommendation } = require('./workflow-catalog');

const SHA = 'a'.repeat(64);
const apply = (state, event) => transition(state, { ...event, expectedSequence: state.sequence });
const field = (state, name, value, options = {}) => apply(state, {
  type: 'field', name, value, origin: 'discovery', status: 'verified',
  evidenceRef: 'fixture-readback', ...options,
});
const capability = (state, id, status = 'supported') => apply(state, {
  type: 'capability', id, status, evidenceRef: 'fixture-help', evidenceDigest: SHA,
});
function fixture() {
  let state = createSession();
  for (const [key, value] of Object.entries({
    goal: 'Protect servers', priority: 'cost', provider: 'huawei',
    environmentUrl: 'https://bdr.example.com', hostIds: ['host-1'], regionId: 'region-1', networkId: 'network-1',
  })) state = field(state, key, value);
  state = apply(state, { type: 'bind', cliDigest: SHA, lockRef: 'workflow-lock-ref' });
  for (const id of ['account.create', 'object.register', 'gateway.create', 'boot.apply']) state = capability(state, id);
  return state;
}
const steps = () => [
  {
    id: 'account', capability: 'account.create', action: 'create', targets: ['new-account-spec-1'],
    parameters: { regionId: 'region-1', name: 'recovery-account' },
    uses: ['environmentUrl', 'provider', 'regionId'], dependsOn: [],
    cost: 'Image preparation and cloud charges unknown', risks: ['Creates target account configuration'],
  },
  {
    id: 'boot', capability: 'boot.apply', action: 'update', targets: ['host-1'],
    parameters: { networkId: 'network-1' }, uses: ['environmentUrl', 'hostIds', 'networkId'],
    dependsOn: ['account'], cost: 'No recovery instance started', risks: ['Changes recovery settings'],
  },
];
const operationId = capability => capability.replace('.', '-');
const operationRows = capabilities => capabilities.map(capability => ({
  id: operationId(capability), capability,
  action: ['host.clean', 'host.deregister'].includes(capability) ? 'delete' : 'operate',
  targets: ['host-1'], parameters: {}, uses: ['environmentUrl', 'hostIds'], dependsOn: [],
  cost: 'Reviewed recovery operation cost', risks: ['Reviewed recovery operation impact'],
}));
const propose = (state, changes = steps()) => apply(state, {
  type: 'propose', steps: changes, stopAfter: 'Configuration verified; no Sync, Drill or deletion',
});
function approve(state, stepIds = ['account', 'boot']) {
  const current = view(state).planDigest;
  state = apply(state, { type: 'review', digest: current });
  return apply(state, { type: 'approve', digest: current, stepIds, consentRef: 'user-turn-approval' });
}
const reserve = (state, stepId) => apply(state, {
  type: 'reserve', stepId, digest: view(state).steps.find(row => row.id === stepId).fingerprint,
  preview: resolvedPreview(state, stepId),
});

test('target-plan CLI is context-bound, secret-safe and does not change session or approval', t => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'target-plan-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'session.json');
  const state = createSession({ id: 'context-1', product: 'hyperbdr',
    endpoint: 'https://bdr.example.test', contextFile: path.join(root, 'context.json') });
  fs.writeFileSync(file, JSON.stringify(state), { mode: 0o600 });
  const before = fs.readFileSync(file, 'utf8');
  const run = input => spawnSync(process.execPath, [path.join(__dirname, 'workflow-state.js'), 'target-plan', file],
    { input: JSON.stringify(input), encoding: 'utf8' });
  const input = { intent: 'configure', mode: 'object', contextId: 'context-1', hostId: 'new-host' };
  const result = run(input);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).decisions.account.action, 'discover');
  assert.equal(JSON.parse(result.stdout).executionAuthorized, false);
  assert.equal(run({ ...input, contextId: 'different-tenant' }).status, 1);
  const refused = run({ ...input, apiKey: 'private-value-not-for-output' });
  assert.equal(refused.status, 1);
  assert.doesNotMatch(refused.stdout + refused.stderr, /private-value-not-for-output/);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('resume summary retains pending receipts without exposing plans, private references or changing consent', () => {
  let state = reserve(approve(propose(fixture())), 'account');
  state = apply(state, { type: 'receipt', stepId: 'account', taskId: 'original-task',
    resourceId: 'original-account' });
  state = apply(state, { type: 'observe', stepId: 'account', status: 'unknown',
    evidenceRef: '/private/evidence-do-not-display.json' });
  const before = JSON.stringify(state);
  const result = summary(state);
  assert.equal(result.nextAction, 'collect-or-review');
  assert.equal(result.nextStepId, null);
  assert.equal(result.executionAuthorized, false);
  assert.equal(result.pendingCount, 1);
  assert.equal(result.pendingTruncated, false);
  assert.equal(result.pending[0].taskId, 'original-task');
  assert.equal(result.pending[0].resourceId, 'original-account');
  assert.equal(result.planDigest, view(state).planDigest);
  assert.equal(result.sequence, state.sequence);
  assert.equal(result.fields.provider, 'verified');
  assert.equal(result.lastStateUpdateAt, state.updatedAt);
  assert.doesNotMatch(JSON.stringify(result), /bdr\.example|workflow-lock-ref|evidence-do-not-display|region-1|recovery-account|consentRef|parameters|displayArgs/);
  assert.equal(JSON.stringify(state), before);
  assert.throws(() => reserve(state, 'account'), /outcome_pending_readback/);
});

test('resume summary distinguishes pauses, failures, changed revisions and completed plans', () => {
  const fresh = summary(createSession());
  assert.equal(fresh.lastStateUpdateAt, null);
  assert.equal(fresh.nextAction, 'collect-or-review');
  let state = approve(propose(fixture(), [steps()[0]]), ['account']);
  assert.equal(summary(state).nextStepId, 'account');
  state = reserve(state, 'account');
  assert.equal(summary(state).pending[0].taskId, undefined);
  assert.equal(summary(state).nextAction, 'collect-or-review');
  state = apply(state, { type: 'receipt', stepId: 'account', resourceId: 'created-account' });
  const submitted = structuredClone(state);
  state = apply(state, { type: 'observe', stepId: 'account', status: 'failed', evidenceRef: 'failure-readback' });
  assert.equal(summary(state).nextAction, 'investigate-failure');
  state = apply(submitted, { type: 'observe', stepId: 'account', status: 'verified', evidenceRef: 'verified-readback' });
  assert.equal(summary(state).nextAction, 'plan-complete');
  assert.equal(summary(state).nextStepId, null);
  state = field(state, 'regionId', 'region-2', { replace: true });
  assert.equal(summary(state).steps[0].outcome, 'previous-revision-verified');
  assert.equal(summary(state).nextStepId, 'account');
  state = apply(state, { type: 'pause', source: 'user', reason: 'Stop here', evidenceRef: 'user-pause' });
  assert.equal(summary(state).nextAction, 'wait-for-authorization');
  assert.equal(summary(state).pauseSequence, state.pause.sequence);
  assert.equal(summary(state).nextStepId, null);
});

test('resume summary counts historical attempts but never dumps them or hides pending overflow', () => {
  const state = fixture();
  state.history = Array.from({ length: 200 }, () => ({ status: 'verified', evidenceRef: 'historical-private-reference' }));
  for (let index = 0; index < 40; index++) {
    state.attempts[`old-step-${index}`] = { status: 'unknown', taskId: `original-${index}` };
  }
  const result = summary(state);
  assert.equal(result.pendingCount, 40);
  assert.equal(result.pending.length, 32);
  assert.equal(result.pendingTruncated, true);
  assert.equal(result.historicalAttemptCount, 200);
  assert.equal(result.nextAction, 'collect-or-review');
  assert.doesNotMatch(JSON.stringify(result), /historical-private-reference/);
});

test('summary CLI is local and leaves the exact original session and reservations untouched', t => {
  const { directory: home, file } = temporary(t);
  const state = reserve(approve(propose(fixture())), 'account');
  fs.writeFileSync(file, JSON.stringify(state), { mode: 0o600 });
  const before = fs.readFileSync(file);
  const result = spawnSync(process.execPath, [path.join(__dirname, 'workflow-state.js'), 'summary', file], {
    encoding: 'utf8', timeout: 10000,
    env: { ...process.env, HYPERBDR_WORKFLOW_CLI: path.join(home, 'nonexistent-cli') },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.deepEqual(JSON.parse(result.stdout), summary(state));
  assert.deepEqual(fs.readFileSync(file), before);
  assert.deepEqual(fs.readdirSync(home), ['session.json']);
  fs.writeFileSync(file, '{"schema":999}', { mode: 0o600 });
  const bad = spawnSync(process.execPath, [path.join(__dirname, 'workflow-state.js'), 'summary', file], {
    encoding: 'utf8', timeout: 10000,
  });
  assert.equal(bad.status, 1);
  assert.equal(bad.stdout, '');
  assert.doesNotMatch(bad.stderr, /schema":999/);
});

test('a bounded workflow can authorize an explicit operation chain without repeated prompts', () => {
  let state = fixture();
  for (const id of ['host.sync', 'host.drill', 'host.clean']) state = capability(state, id);
  const rows = ['host.sync', 'host.drill', 'host.clean'].map((capability, index) => ({
    id: `operation-${index}`, capability, action: index === 2 ? 'delete' : 'operate',
    targets: ['host-1'], parameters: {}, uses: ['environmentUrl', 'hostIds'],
    dependsOn: index ? [`operation-${index - 1}`] : [],
    cost: 'Reviewed temporary cloud cost', risks: ['Reviewed per-step effect and cleanup scope'],
  }));
  state = propose(state, rows);
  state = apply(state, { type: 'review', digest: view(state).planDigest });
  assert.throws(() => apply(state, { type: 'approve', digest: view(state).planDigest,
    stepIds: rows.map(row => row.id), consentRef: 'chain-approval' }), /separate_consent/);
  state = apply(state, { type: 'approve', digest: view(state).planDigest,
    stepIds: rows.map(row => row.id), consentRef: 'explicit-chain-after-full-impact-disclosure',
    scope: 'bounded-workflow' });
  assert.deepEqual(Object.keys(state.approvals), rows.map(row => row.id));
  state = reserve(state, rows[0].id);
  assert.throws(() => reserve(state, rows[1].id), /dependency_not_verified/);
});

test('sync, drill, takeover and stop-sync pending together without blocking each other', () => {
  let state = fixture();
  const recovery = ['host.sync', 'host.drill', 'host.takeover', 'host.stop-sync'];
  for (const id of [...recovery, 'host.clean']) state = capability(state, id);
  const rows = operationRows([...recovery, 'host.clean', 'boot.apply']);
  state = propose(state, rows);
  for (const row of rows) state = approve(state, [row.id]);

  for (const id of recovery) state = reserve(state, operationId(id));
  for (const id of recovery) {
    assert.equal(state.attempts[operationId(id)].status, 'submitting');
  }
  assert.equal(view(state).nextAction, 'collect-or-review');
  assert.equal(summary(state).nextAction, 'collect-or-review');
  assert.equal(summary(state).pendingCount, 4);
  assert.deepEqual(summary(state).pending.map(row => row.status), [
    'submitting', 'submitting', 'submitting', 'submitting',
  ]);

  for (const [index, id] of recovery.entries()) {
    state = apply(state, { type: 'receipt', stepId: operationId(id), taskId: `original-task-${index}` });
  }
  for (const [index, id] of recovery.entries()) {
    assert.equal(state.attempts[operationId(id)].taskId, `original-task-${index}`);
  }
  state = apply(state, { type: 'observe', stepId: operationId('host.drill'), status: 'unknown',
    evidenceRef: 'drill-original-task-readback-timeout' });
  const pending = summary(state);
  assert.equal(pending.pendingCount, 4);
  assert.equal(pending.pending.find(row => row.stepId === operationId('host.sync')).status, 'submitted');
  assert.equal(pending.pending.find(row => row.stepId === operationId('host.drill')).status, 'unknown');
  assert.equal(pending.pending.find(row => row.stepId === operationId('host.takeover')).status, 'submitted');
  assert.equal(pending.pending.find(row => row.stepId === operationId('host.stop-sync')).status, 'submitted');
  assert.deepEqual(pending.pending.map(row => row.taskId).sort(), [
    'original-task-0', 'original-task-1', 'original-task-2', 'original-task-3',
  ]);

  for (const id of ['host.clean', 'boot.apply']) {
    assert.throws(() => reserve(state, operationId(id)), /outcome_pending_readback/);
  }
  assert.throws(() => reserve(state, operationId('host.sync')), /outcome_pending_readback/);
  assert.throws(() => field(state, 'environmentUrl', 'https://other.example.com', { replace: true }),
    /outcome_pending_readback/);
  assert.throws(() => field(state, 'provider', 'openstack', { replace: true }),
    /outcome_pending_readback/);
  assert.throws(() => field(state, 'product', 'hypermotion', { replace: true }),
    /outcome_pending_readback/);
  assert.throws(() => apply(state, { type: 'bind', cliDigest: 'b'.repeat(64), lockRef: 'other-lock' }),
    /outcome_pending_readback/);
  assert.throws(() => apply(state, { type: 'bind-context', contextFile: '/tmp/unused-context.json' }),
    /new_context_session_required/);
});

test('stop-sync can be proposed, checked and reserved without a pending sync', () => {
  let state = capability(fixture(), 'host.stop-sync');
  const stop = operationRows(['host.stop-sync'])[0];
  state = propose(state, [stop]);
  state = approve(state, [stop.id]);
  const stopId = operationId('host.stop-sync');
  assert.doesNotThrow(() => checkStep(state, stopId,
    view(state).steps.find(row => row.id === stopId).fingerprint,
    resolvedPreview(state, stopId)));
  state = reserve(state, stopId);
  assert.equal(state.attempts[stopId].status, 'submitting');
  assert.deepEqual(state.attempts[stopId].targets, ['host-1']);
  assert.equal(summary(state).pendingCount, 1);
  assert.equal(summary(state).nextAction, 'collect-or-review');
});

test('stop-sync remains available while only drill or takeover is pending', () => {
  for (const pending of ['host.drill', 'host.takeover']) {
    let state = fixture();
    for (const id of [pending, 'host.stop-sync']) state = capability(state, id);
    const pendingRow = operationRows([pending])[0];
    const stop = operationRows(['host.stop-sync'])[0];
    state = propose(state, [pendingRow, stop]);
    for (const row of [pendingRow, stop]) state = approve(state, [row.id]);
    state = reserve(state, operationId(pending));

    state = reserve(state, operationId('host.stop-sync'));
    assert.equal(state.attempts[operationId('host.stop-sync')].status, 'submitting');
  }
});

test('concurrent pending operations do not freeze one another or allow overlapping cleanup', () => {
  let state = fixture();
  const capabilities = ['host.sync', 'host.stop-sync', 'host.drill', 'host.takeover', 'host.clean'];
  for (const id of capabilities) state = capability(state, id);
  const rows = operationRows(capabilities);
  state = propose(state, rows);
  for (const row of rows) state = approve(state, [row.id]);
  state = reserve(state, operationId('host.sync'));
  state = reserve(state, operationId('host.stop-sync'));

  assert.equal(view(state).nextAction, 'collect-or-review');
  assert.equal(summary(state).nextAction, 'collect-or-review');
  assert.equal(summary(state).pendingCount, 2);
  for (const id of ['host.drill', 'host.takeover']) {
    state = reserve(state, operationId(id));
    assert.equal(state.attempts[operationId(id)].status, 'submitting');
  }
  assert.throws(() => reserve(state, operationId('host.clean')), /outcome_pending_readback/);
  assert.throws(() => field(state, 'environmentUrl', 'https://other.example.com', { replace: true }),
    /outcome_pending_readback/);
  assert.throws(() => apply(state, { type: 'bind', cliDigest: 'b'.repeat(64), lockRef: 'other-lock' }),
    /outcome_pending_readback/);
});

test('stop-sync requires a verified exact host scope', () => {
  let state = capability(fixture(), 'host.stop-sync');
  const stop = operationRows(['host.stop-sync'])[0];
  assert.throws(() => propose(state, [{ ...stop, targets: ['host-2'] }]),
    /verified_host_scope_required/);
  const unverified = structuredClone(state);
  unverified.fields.hostIds.status = 'provided';
  assert.throws(() => propose(unverified, [stop]), /verified_host_scope_required/);
  assert.doesNotThrow(() => propose(state, [stop]));
});

test('summary skips overlapping planned work while stop-sync remains available', () => {
  let state = fixture();
  for (const id of ['host.clean', 'host.stop-sync', 'host.sync']) state = capability(state, id);
  const rows = operationRows(['host.clean', 'host.stop-sync', 'host.sync']);
  state = propose(state, rows);
  for (const row of rows) state = approve(state, [row.id]);
  state = reserve(state, operationId('host.sync'));

  const open = summary(state);
  assert.equal(open.nextAction, 'collect-or-review');
  assert.equal(open.nextStepId, operationId('host.stop-sync'));
  state = reserve(state, operationId('host.stop-sync'));
  const frozen = summary(state);
  assert.equal(frozen.nextAction, 'collect-or-review');
  assert.equal(frozen.nextStepId, null);
});

test('pending stop-sync effect cannot be submitted again under a different step ID', () => {
  let state = capability(fixture(), 'host.stop-sync');
  const first = operationRows(['host.stop-sync'])[0];
  state = approve(propose(state, [first]), [first.id]);
  state = reserve(state, first.id);
  const next = { ...first, id: 'stop-sync-renamed' };
  state = approve(propose(state, [next]), [next.id]);
  assert.throws(() => reserve(state, next.id), /effect_already_attempted/);
  assert.equal(summary(state).pendingCount, 1);
});

test('verified and failed stop-sync can run again under a fresh reviewed attempt', () => {
  for (const outcome of ['verified', 'failed']) {
    let state = capability(fixture(), 'host.stop-sync');
    const first = operationRows(['host.stop-sync'])[0];
    state = approve(propose(state, [first]), [first.id]);
    state = finish(reserve(state, first.id), first.id, 'host-1', outcome);
    const next = { ...first, id: `stop-sync-${outcome}-again` };
    state = approve(propose(state, [next]), [next.id]);
    state = reserve(state, next.id);
    assert.equal(state.attempts[next.id].status, 'submitting');
    assert.notEqual(state.attempts[next.id].fingerprint, state.attempts[first.id].fingerprint);
    assert.throws(() => reserve(state, next.id), /outcome_pending_readback/);
  }
});

test('pending work blocks overlapping targets while summary offers disjoint work', () => {
  let state = capability(field(fixture(), 'hostIds', ['host-1', 'host-2'], { replace: true }), 'host.clean');
  const first = { ...operationRows(['host.clean'])[0], id: 'clean-host-1', targets: ['host-1'] };
  const second = { ...operationRows(['host.clean'])[0], id: 'clean-host-2', targets: ['host-2'] };
  state = propose(state, [first, second]);
  for (const row of [first, second]) state = approve(state, [row.id]);
  state = reserve(state, first.id);

  const open = summary(state);
  assert.equal(open.nextAction, 'collect-or-review');
  assert.equal(open.nextStepId, second.id);
  assert.equal(open.pendingCount, 1);
  const overlapping = { ...operationRows(['host.clean'])[0], id: 'overlap', targets: ['host-1'] };
  assert.throws(() => propose(state, [overlapping]), /outcome_pending_readback/);
  const disjoint = { ...operationRows(['host.clean'])[0], id: 'disjoint', targets: ['host-2'] };
  assert.doesNotThrow(() => propose(state, [disjoint]));
});

test('pending cleanup blocks overlapping sync but never blocks drill or takeover', () => {
  let state = field(fixture(), 'hostIds', ['host-1', 'host-2'], { replace: true });
  for (const id of ['host.clean', 'host.sync', 'host.drill', 'host.takeover']) state = capability(state, id);
  const clean = { ...operationRows(['host.clean'])[0], id: 'clean-host-1', targets: ['host-1'] };
  state = approve(propose(state, [clean]), [clean.id]);
  state = reserve(state, clean.id);

  assert.equal(view(state).nextAction, 'collect-or-review');
  assert.equal(summary(state).nextStepId, null);
  const overlappingSync = {
    ...operationRows(['host.sync'])[0], id: 'sync-overlap', targets: ['host-1'],
  };
  assert.throws(() => propose(state, [overlappingSync]), /outcome_pending_readback/);
  const disjointSync = {
    ...operationRows(['host.sync'])[0], id: 'sync-disjoint', targets: ['host-2'],
  };
  assert.doesNotThrow(() => propose(state, [disjointSync]));

  for (const capability of ['host.drill', 'host.takeover']) {
    const overlapping = {
      ...operationRows([capability])[0], id: `${operationId(capability)}-overlap`, targets: ['host-1'],
    };
    let candidate = propose(state, [overlapping]);
    assert.equal(view(candidate).nextAction, 'collect-or-review');
    assert.equal(summary(candidate).nextStepId, overlapping.id);
    candidate = approve(candidate, [overlapping.id]);
    candidate = reserve(candidate, overlapping.id);
    assert.equal(candidate.attempts[overlapping.id].status, 'submitting');
  }
});

test('drill and takeover remain available while unrelated operations are pending', () => {
  const pendingCapabilities = [
    'host.sync', 'host.stop-sync', 'host.clean', 'host.deregister', 'boot.apply',
  ];
  for (const pendingCapability of pendingCapabilities) {
    let state = fixture();
    for (const id of [pendingCapability, 'host.drill', 'host.takeover']) state = capability(state, id);
    const pendingRow = operationRows([pendingCapability])[0];
    state = approve(propose(state, [pendingRow]), [pendingRow.id]);
    state = reserve(state, pendingRow.id);

    for (const recoveryCapability of ['host.drill', 'host.takeover']) {
      const row = operationRows([recoveryCapability])[0];
      let candidate = propose(state, [row]);
      assert.equal(view(candidate).nextAction, 'collect-or-review');
      assert.equal(summary(candidate).nextStepId, row.id);
      candidate = approve(candidate, [row.id]);
      candidate = reserve(candidate, row.id);
      assert.equal(candidate.attempts[row.id].status, 'submitting');
    }
  }
});

test('legacy unmappable sync does not hide recovery or unrelated writes', () => {
  for (const recoveryCapability of ['host.drill', 'host.takeover']) {
    let state = fixture();
    for (const id of [recoveryCapability, 'host.clean']) state = capability(state, id);
    state.attempts['legacy-sync'] = { status: 'unknown', capability: 'host.sync' };
    const row = operationRows([recoveryCapability])[0];
    state = propose(state, [row]);
    assert.equal(view(state).nextAction, 'collect-or-review');
    assert.equal(summary(state).nextAction, 'collect-or-review');
    assert.equal(summary(state).nextStepId, row.id);
    assert.doesNotThrow(() => propose(state, [operationRows(['host.clean'])[0]]));
    state = approve(state, [row.id]);
    assert.doesNotThrow(() => reserve(state, row.id));
  }
});

test('pending drill and takeover reject same-step and renamed duplicate reservations', () => {
  for (const recoveryCapability of ['host.drill', 'host.takeover']) {
    let state = fixture();
    state = capability(state, recoveryCapability);
    const first = operationRows([recoveryCapability])[0];
    state = approve(propose(state, [first]), [first.id]);
    state = reserve(state, first.id);
    assert.throws(() => reserve(state, first.id), /outcome_pending_readback/);

    const renamed = { ...first, id: `${first.id}-renamed` };
    state = approve(propose(state, [renamed]), [renamed.id]);
    assert.throws(() => reserve(state, renamed.id), /effect_already_attempted/);
  }
});

test('pending drill and takeover still protect overlapping destructive writes', () => {
  for (const recoveryCapability of ['host.drill', 'host.takeover']) {
    for (const destructiveCapability of ['host.clean', 'host.deregister']) {
      let state = field(fixture(), 'hostIds', ['host-1', 'host-2'], { replace: true });
      for (const id of [recoveryCapability, destructiveCapability]) state = capability(state, id);
      const recovery = operationRows([recoveryCapability])[0];
      state = approve(propose(state, [recovery]), [recovery.id]);
      state = reserve(state, recovery.id);

      const overlapping = operationRows([destructiveCapability])[0];
      assert.throws(() => propose(state, [overlapping]), /outcome_pending_readback/);
      const disjoint = { ...overlapping, id: `${overlapping.id}-disjoint`, targets: ['host-2'] };
      assert.doesNotThrow(() => propose(state, [disjoint]));
    }
  }
});

test('legacy unmappable pending attempts constrain their capability and destructive peers only', () => {
  for (const [stepId, provider] of [
    ['legacy-clean', 'host.clean'],
    ['legacy-license', 'license.activate'],
  ]) {
    let state = capability(fixture(), provider);
    state.attempts[stepId] = { status: 'unknown', capability: provider };
    assert.equal(view(state).nextAction, 'collect-or-review');
    assert.equal(summary(state).nextAction, 'collect-or-review');
    assert.equal(summary(state).nextStepId, null);
    assert.doesNotThrow(() => propose(state, steps()));
    const same = { ...steps()[0], capability: provider, targets: ['host-1'],
      uses: ['environmentUrl', 'hostIds'] };
    assert.throws(() => propose(state, [same]), /outcome_pending_readback/);
    state = capability(state, 'host.deregister');
    if (provider === 'host.clean') {
      assert.throws(() => propose(state, [removalStep('host-1')]), /outcome_pending_readback/);
    } else {
      assert.doesNotThrow(() => propose(state, [removalStep('host-1')]));
    }
  }
});

test('pause retains exact approvals but approval alone cannot reactivate a user or unknown pause', () => {
  for (const source of ['user', 'scheduler', 'failure', 'unknown']) {
    let state = approve(propose(fixture()));
    const original = structuredClone(state.approvals);
    state = apply(state, { type: 'pause', source, reason: 'Original pause must be explained',
      evidenceRef: 'original-pause-record' });
    assert.deepEqual(state.approvals, original);
    const pauseSequence = state.pause.sequence;
    assert.throws(() => reserve(state, 'account'), /revoked/);
    state = apply(state, { type: 'review', digest: view(state).planDigest });
    assert.throws(() => apply(state, { type: 'approve', digest: view(state).planDigest,
      stepIds: ['account'], consentRef: 'old-approval' }), /explicit_resume/);
    assert.throws(() => apply(state, { type: 'resume', pauseSequence: pauseSequence - 1,
      digest: view(state).planDigest, consentRef: 'user-resume' }), /original_pause/);
    state = apply(state, { type: 'resume', pauseSequence,
      digest: view(state).planDigest, consentRef: 'new-explicit-resume-after-pause-disclosure' });
    assert.equal(state.paused, false);
    assert.equal(state.pauseHistory[0].source, source);
    assert.deepEqual(state.approvals, original);
    assert.equal(reserve(state, 'account').attempts.account.status, 'submitting');
  }
});

test('legacy unknown pause needs explicit resume and revoked approvals are not restored', () => {
  let state = approve(propose(fixture()));
  state.paused = true;
  state = apply(state, { type: 'resume', pauseSequence: null, digest: view(state).planDigest,
    consentRef: 'explicit-user-resume-of-unknown-pause' });
  assert.equal(state.pauseHistory[0].source, 'unknown');
  state = apply(state, { type: 'revoke' });
  state = apply(state, { type: 'resume', pauseSequence: state.pause.sequence,
    digest: view(state).planDigest, consentRef: 'explicit-resume' });
  assert.throws(() => reserve(state, 'account'), /approval_required/);
});

test('progressive, grouped and batch share fields and preserve source/validation status', () => {
  let state = field(createSession(), 'goal', 'Protect servers', { origin: 'user' });
  assert.equal(state.interaction.purpose.value, 'beginner');
  assert.deepEqual(view(state).nextQuestions, ['product']);
  state = field(state, 'product', 'hyperbdr', { origin: 'user' });
  assert.deepEqual(view(state).nextQuestions, ['environmentUrl']);
  state = apply(state, { type: 'interaction', collection: 'batch', source: 'explicit' });
  assert.deepEqual(view(state).nextQuestions, ['environmentUrl', 'hostIds', 'provider', 'regionId']);
  state = apply(state, { type: 'interaction', collection: 'grouped', source: 'explicit' });
  assert.equal(view(state).nextQuestions.length, 3);
  state = apply(state, { type: 'interaction', collection: 'progressive', source: 'explicit' });
  assert.equal(state.fields.goal.origin, 'user');
  assert.equal(state.fields.goal.status, 'verified');
});

test('explicit preference beats inference and explanation detail is independent', () => {
  let state = apply(createSession(), { type: 'interaction', collection: 'batch', detail: 'brief', source: 'explicit' });
  state = apply(state, { type: 'interaction', collection: 'progressive', detail: 'technical', source: 'inferred' });
  assert.equal(state.interaction.collection.value, 'batch');
  assert.equal(state.interaction.detail.value, 'brief');
  state = apply(state, { type: 'interaction', detail: 'technical', source: 'explicit' });
  assert.equal(state.interaction.collection.value, 'batch');
  assert.equal(state.interaction.detail.value, 'technical');
});

test('presales asks decision questions without requiring environment or technical IDs', () => {
  let state = field(createSession(), 'goal', 'Protect one machine');
  state = apply(state, { type: 'interaction', purpose: 'presales', collection: 'batch', source: 'explicit' });
  assert.deepEqual(view(state).nextQuestions, ['priority']);
  state = apply(state, { type: 'interaction', purpose: 'operations', source: 'inferred' });
  assert.equal(state.interaction.purpose.value, 'presales');
});

test('beginner mode is the default and supports an explicit advanced operations switch', () => {
  const state = createSession();
  assert.equal(state.interaction.purpose.value, 'beginner');
  const advanced = apply(state, { type: 'interaction', purpose: 'operations', source: 'explicit' });
  assert.equal(advanced.interaction.purpose.value, 'operations');
});

test('switching from presales to operations preserves facts, receipts and authorization', () => {
  let state = reserve(approve(propose(fixture())), 'account');
  state = apply(state, { type: 'interaction', purpose: 'presales', source: 'explicit' });
  const before = structuredClone(state);
  state = apply(state, { type: 'interaction', purpose: 'operations', source: 'explicit' });
  assert.deepEqual(state.fields, before.fields);
  assert.deepEqual(state.approvals, before.approvals);
  assert.deepEqual(state.attempts, before.attempts);
  assert.equal(view(state).nextAction, 'collect-or-review');
});

test('legacy sessions retain facts while asking the missing product without an implicit dr default', () => {
  let state = field(createSession(), 'goal', 'Protect one machine');
  delete state.interaction.purpose;
  assert.deepEqual(view(state).nextQuestions, ['product']);
  state = apply(state, { type: 'interaction', purpose: 'presales', source: 'explicit' });
  assert.equal(state.interaction.purpose.value, 'presales');
  assert.throws(() => apply(state, { type: 'interaction', purpose: 'unknown', source: 'explicit' }),
    /invalid_interaction/);
});

test('provided batch values enter validation, not repeated user questions', () => {
  let state = createSession();
  for (const [name, value] of Object.entries({
    product: 'hyperbdr', goal: 'Protect servers', priority: 'cost', environmentUrl: 'https://bdr.example.com',
    hostIds: ['host-1'], provider: 'huawei', regionId: 'region-1',
  })) state = field(state, name, value, { origin: 'user', status: 'provided' });
  assert.equal(view(state).needsValidation.length, 7);
  assert.deepEqual(view(state).nextQuestions, []);
  for (const collection of ['batch', 'progressive']) {
    state = apply(state, { type: 'interaction', collection, source: 'explicit' });
    assert.deepEqual(view(state).nextQuestions, []);
  }
});

test('switching either collection style does not discard approval or reset progress', () => {
  let state = reserve(approve(propose(fixture())), 'account');
  const original = structuredClone(state);
  for (const collection of ['batch', 'progressive']) {
    state = apply(state, { type: 'interaction', collection, source: 'explicit' });
    assert.deepEqual(state.fields, original.fields);
    assert.deepEqual(state.approvals, original.approvals);
    assert.deepEqual(state.attempts, original.attempts);
    assert.equal(view(state).nextAction, 'collect-or-review');
  }
});

test('capability registry preserves helpers without claiming installed CLI support', () => {
  assert.equal(CAPABILITIES['agent.linux'].channel, 'helper');
  assert.equal(CAPABILITIES['agent.windows'].channel, 'helper');
  assert.equal(CAPABILITIES['winrm.configure'].consent, 'remote-access');
  assert.throws(() => propose(createSession()), /binding_required/);
  let state = capability(fixture(), 'agent.linux');
  assert.equal(state.capabilities['agent.linux'].channel, 'helper');
  state = capability(state, 'policy.schedule', 'unsupported');
  assert.throws(() => capability(state, 'policy.schedule'), /unsupported_implementation/);
  assert.throws(() => capability(state, 'license.purchase'), /unsupported_implementation/);
  assert.throws(() => capability(state, 'invented.api'), /unknown_or_unbound/);
  assert.throws(() => capability(state, 'constructor'), /invalid_id/);
});

test('capabilities require exact help/helper evidence and a CLI binding', () => {
  assert.throws(() => capability(createSession(), 'boot.apply'), /unknown_or_unbound/);
  assert.throws(() => apply(fixture(), {
    type: 'capability', id: 'boot.apply', status: 'supported', evidenceRef: 'unverified-claim',
  }), /capability_digest_required/);
  let state = capability(fixture(), 'boot.apply', 'unknown');
  assert.throws(() => propose(state), /capability_unverified/);
});

test('changed provider/account/CLI invalidate capabilities instead of borrowing old support', () => {
  for (const [key, value] of [['provider', 'openstack'], ['accountId', 'other-account']]) {
    const state = field(approve(propose(fixture())), key, value, { replace: true });
    assert.deepEqual(state.capabilities, {});
    assert.deepEqual(state.approvals, {});
  }
  const state = apply(approve(propose(fixture())), { type: 'bind', cliDigest: 'b'.repeat(64), lockRef: 'other-lock' });
  assert.deepEqual(state.capabilities, {});
  assert.deepEqual(state.approvals, {});
});

test('cost/time recipes are conditional, distinguish unavailable prerequisites and preserve explicit storage', () => {
  let state = fixture();
  let result = recommendation(state);
  assert.equal(result.mode, 'object');
  assert.equal(result.status, 'candidate');
  assert.equal(result.guarantees, false);
  for (const key of ['sourceReady', 'storageReady', 'networkReady', 'quotaReady', 'compatibilityReady']) {
    state = field(state, key, true);
  }
  state = apply(state, {
    type: 'guidance', recipe: 'cost-first-object', title: 'Official recovery planning',
    url: 'https://docs.oneprocloud.com/product-overview/presales/hyperbdr-rpo-rto-planning-best-practices.html',
    retrievedAt: '2026-12-08T00:00:00Z', applicability: 'Huawei source and target checked separately',
    limitations: 'No fixed RTO or pricing supplied',
  });
  assert.equal(recommendation(state).status, 'validated');
  state = field(state, 'storageReady', false, { replace: true });
  assert.equal(recommendation(state).status, 'blocked');
  state = field(state, 'priority', 'recovery_time', { replace: true });
  assert.equal(recommendation(state).mode, 'block');
  state = field(state, 'storageMode', 'object', { origin: 'user' });
  result = recommendation(state);
  assert.equal(result.mode, 'object');
  assert.equal(result.explicitChoicePreserved, true);
});

test('unknown priority does not guess optimum and setup deadline is not recovery time', () => {
  assert.equal(recommendation(createSession()).status, 'needs-choice');
  assert.equal(recommendation(field(fixture(), 'priority', 'setup_time', { replace: true })).status, 'needs-choice');
});

test('conflicting priorities trigger clarification instead of reusing the old preference', () => {
  const state = field(fixture(), 'priority', 'recovery_time');
  const result = recommendation(state);
  assert.equal(result.status, 'needs-choice');
  assert.equal(result.mode, undefined);
  assert.deepEqual(result.clarifications.map(row => row.field), ['priority']);
  assert.deepEqual(view(state).nextQuestions, ['priority']);
  assert.equal(result.executionAuthorized, false);
});

test('a verified hard mode constraint outranks cost preference without claiming the alternative is ready', () => {
  const state = field(fixture(), 'allowedStorageModes', ['block'], { origin: 'user' });
  const result = recommendation(state);
  assert.equal(result.mode, 'block');
  assert.equal(result.status, 'candidate');
  assert.equal(result.alternatives.find(row => row.mode === 'object').status, 'excluded');
  assert.ok(result.missing.includes('storageReady'));
  assert.equal(result.executionAuthorized, false);
});

test('explicit storage choice is retained but blocked when it violates a verified constraint', () => {
  let state = field(fixture(), 'storageMode', 'object', { origin: 'user' });
  state = field(state, 'allowedStorageModes', ['block'], { origin: 'user' });
  const result = recommendation(state);
  assert.equal(result.status, 'blocked');
  assert.equal(result.mode, 'object');
  assert.equal(result.explicitChoicePreserved, true);
  assert.ok(result.blocked.includes('allowedStorageModes'));
  assert.equal(result.alternatives[0].status, 'not-assessed');
});

test('no permitted mode is infeasible rather than a reason to ask an irrelevant priority question', () => {
  const state = field(createSession(), 'allowedStorageModes', [], { origin: 'user' });
  const result = recommendation(state);
  assert.equal(result.status, 'blocked');
  assert.equal(result.mode, undefined);
  assert.deepEqual(result.clarifications, []);
  assert.equal(view(state).nextQuestions.includes('priority'), false);
  assert.deepEqual(state.approvals, {});
});

test('a supplied decision fact is validated instead of being asked again', () => {
  const state = field(fixture(), 'recoveryObjectives',
    { rtoMinutes: 30, rpoMinutes: 5, basis: 'Application service, hard limits' },
    { origin: 'user', status: 'provided' });
  const result = recommendation(state);
  assert.equal(result.status, 'candidate');
  assert.ok(result.needsValidation.includes('recoveryObjectives'));
  assert.equal(result.clarifications.some(row => row.field === 'recoveryObjectives'), false);
  assert.equal(view(state).nextQuestions.includes('recoveryObjectives'), false);
  assert.equal(result.guarantees, false);
});

test('a conflicting hard business constraint is surfaced before further technical collection', () => {
  let state = field(createSession(), 'goal', 'Protect business service');
  state = field(state, 'residency', 'Approved region only', { origin: 'user' });
  state = field(state, 'residency', 'Another region', { origin: 'user' });
  const result = recommendation(state);
  assert.equal(result.status, 'needs-choice');
  assert.equal(view(state).nextQuestions[0], 'residency');
  assert.equal(result.clarifications[0].field, 'residency');
  assert.deepEqual(result.discoveryNeeded, []);
});

test('a single allowed mode or explicit choice does not force an unnecessary priority question', () => {
  for (const [name, value] of [['allowedStorageModes', ['object']], ['storageMode', 'block']]) {
    let state = field(createSession(), 'goal', 'Protect business service');
    state = field(state, name, value, { origin: 'user' });
    assert.ok(recommendation(state).mode);
    assert.equal(view(state).nextQuestions.includes('priority'), false);
  }
});

test('recommendation explanations distinguish evidence, applicability, alternatives and execution permission', () => {
  const state = fixture();
  const before = structuredClone(state);
  const result = recommendation(state);
  assert.equal(result.basis.find(row => row.field === 'priority').origin, 'discovery');
  assert.ok(result.applicability);
  assert.ok(result.tradeoffs.length);
  assert.equal(result.alternatives[0].mode, 'block');
  assert.equal(result.alternatives[0].status, 'not-assessed');
  assert.ok(result.discoveryNeeded.includes('storageReady'));
  assert.ok(result.nextSteps.length);
  assert.equal(result.executionAuthorized, false);
  assert.deepEqual(state, before);
});

test('changed business constraints revoke configuration consent even when omitted from uses', () => {
  for (const [name, value] of [
    ['allowedStorageModes', ['block']], ['recoveryObjectives', { rtoMinutes: 15 }],
    ['budget', 'Strict total cost ceiling'], ['residency', 'Current region only'],
    ['networkConstraints', 'Private recovery connectivity only'],
    ['workloadProfile', 'Application and database must recover together'],
  ]) {
    let state = approve(propose(fixture()));
    state = field(state, name, value, { origin: 'user' });
    assert.deepEqual(state.approvals, {}, name);
    assert.throws(() => apply(state, { type: 'review', digest: view(state).planDigest }),
      /plan_requires_revision/, name);
  }
});

test('invalid mode constraints cannot enter workflow state or alter an existing session', () => {
  const state = fixture();
  const before = structuredClone(state);
  for (const value of ['block', ['object', 'other'], ['object', 'object'], null]) {
    assert.throws(() => field(state, 'allowedStorageModes', value), /invalid_allowed_storage_modes/);
  }
  assert.throws(() => field(state, 'allowedStorageModes', ['block'], { origin: 'recommendation' }),
    /hard_constraint_requires_customer_or_discovery/);
  assert.deepEqual(state, before);
});

test('an explicit supplied storage choice is preserved while validation is pending', () => {
  let state = field(fixture(), 'storageMode', 'block', { origin: 'user', status: 'provided' });
  assert.equal(recommendation(state).mode, 'block');
  assert.equal(recommendation(state).explicitChoicePreserved, true);
  assert.equal(recommendation(state).status, 'candidate');
  state = field(state, 'storageMode', 'object', { origin: 'user', status: 'provided' });
  assert.equal(recommendation(state).status, 'needs-choice');
});

test('existing procedures can be registered with evidence without becoming new implementations or batch consent', () => {
  let state = fixture();
  const definition = {
    type: 'capability-definition', id: 'existing.vendor-operation', channel: 'helper',
    consent: 'agent', route: 'Reviewed existing vendor procedure',
    evidenceRef: 'existing-procedure-review', evidenceDigest: SHA,
  };
  assert.throws(() => apply(state, { ...definition, consent: 'configuration' }), /extension_requires_separate_consent/);
  state = apply(state, definition);
  assert.equal(state.capabilities[definition.id], undefined);
  state = capability(state, definition.id);
  const changes = [steps()[0]];
  changes[0].capability = definition.id;
  state = propose(state, changes);
  state = approve(state, ['account']);
  assert.ok(state.approvals.account);
  assert.throws(() => apply(state, definition), /capability_already_defined/);
  assert.equal(CAPABILITIES['agent.uninstall'].channel, 'helper');
});

test('official guidance evidence rejects foreign sites and unsafe URLs', () => {
  const event = {
    type: 'guidance', recipe: 'cost-first-object', title: 'Reference',
    retrievedAt: '2026-12-08', applicability: 'Current provider', limitations: 'No guarantees',
  };
  for (const url of ['https://example.com/guide', 'https://docs.oneprocloud.com/?token=hidden']) {
    assert.throws(() => apply(fixture(), { ...event, url }), /official_guidance_required/);
  }
});

test('complete parameters do not authorize writes; review then exact approval is required', () => {
  const state = propose(fixture());
  const row = view(state).steps[0];
  assert.throws(() => checkStep(state, row.id, row.fingerprint), /approval_required/);
  assert.throws(() => apply(state, {
    type: 'approve', digest: view(state).planDigest, stepIds: ['account'], consentRef: 'filled-input',
  }), /review_required/);
  assert.equal(checkStep(approve(state), row.id, row.fingerprint, resolvedPreview(state, row.id)).allowed, true);
});

test('conflicting input is retained for resolution and cannot reach execution', () => {
  let state = approve(propose(fixture()));
  state = field(state, 'networkId', 'network-2');
  assert.equal(state.fields.networkId.value, 'network-1');
  assert.equal(state.fields.networkId.candidate, 'network-2');
  assert.equal(state.fields.networkId.status, 'conflict');
  assert.ok(state.approvals.account);
  assert.equal(state.approvals.boot, undefined);
  assert.throws(() => propose(state), /unverified_fields/);
  state = field(state, 'networkId', 'network-2', { replace: true });
  const changes = steps();
  changes[1].parameters.networkId = 'network-2';
  state = propose(state, changes);
  assert.deepEqual(state.plan.diff.changed, ['boot']);
  assert.deepEqual(state.plan.diff.unchanged, ['account']);
  assert.ok(state.approvals.account);
  assert.equal(state.approvals.boot, undefined);
});

test('changed fields require a revised plan; stale review cannot approve new scope', () => {
  let state = approve(propose(fixture()));
  const oldDigest = view(state).planDigest;
  state = field(state, 'networkId', 'network-2', { replace: true });
  assert.throws(() => apply(state, { type: 'review', digest: view(state).planDigest }), /plan_requires_revision/);
  state = propose(state);
  assert.throws(() => apply(state, {
    type: 'approve', digest: oldDigest, stepIds: ['boot'], consentRef: 'old-turn',
  }), /review_required/);
});

test('changed cost/risk and changed parent invalidate affected downstream approvals only', () => {
  let state = approve(propose(fixture()));
  const changes = steps();
  changes[0].cost = 'Additional image upload charges';
  state = propose(state, changes);
  assert.deepEqual(state.plan.diff.changed, ['account', 'boot']);
  assert.deepEqual(state.approvals, {});
});

test('unchanged reproposal retains per-step approval, but whole-plan digest changes', () => {
  let state = approve(propose(fixture()));
  const before = view(state).planDigest;
  state = propose(state);
  assert.notEqual(view(state).planDigest, before);
  assert.equal(Object.keys(state.approvals).length, 2);
});

test('deletion and other operational steps cannot share configuration batch consent', () => {
  let state = capability(fixture(), 'host.clean');
  const changes = steps();
  changes[1].capability = 'host.clean';
  changes[1].action = 'delete';
  state = propose(state, changes);
  assert.throws(() => approve(state), /separate_consent_required/);
  state = approve(state, ['account']);
  assert.equal(state.approvals.boot, undefined);
  state = approve(state, ['boot']);
  assert.ok(state.approvals.boot);
});

test('dependencies are read back before next step; reserve is durable before external execution', () => {
  let state = approve(propose(fixture()));
  assert.throws(() => reserve(state, 'boot'), /dependency_not_verified/);
  state = reserve(state, 'account');
  assert.equal(state.attempts.account.status, 'submitting');
  state = apply(state, { type: 'receipt', stepId: 'account', taskId: 'task-1', resourceId: 'account-1' });
  assert.throws(() => reserve(state, 'boot'), /dependency_not_verified/);
  state = apply(state, { type: 'observe', stepId: 'account', status: 'verified', evidenceRef: 'exact-task-and-account-readback' });
  state = reserve(state, 'boot');
  assert.equal(state.attempts.boot.status, 'submitting');
});

test('verified create output resolves an approved dependency without inventing IDs or reapproving unchanged steps', () => {
  const changes = steps();
  changes[1].parameters.accountId = { fromStep: 'account', output: 'resourceId' };
  let state = approve(propose(fixture(), changes));
  assert.throws(() => resolvedPreview(state, 'boot'), /verified_dependency_output_required/);
  state = reserve(state, 'account');
  state = apply(state, { type: 'receipt', stepId: 'account', taskId: 'task-1', resourceId: 'returned-account-id' });
  state = apply(state, { type: 'observe', stepId: 'account', status: 'verified', evidenceRef: 'account-exact-id' });
  assert.equal(resolvedPreview(state, 'boot').parameters.accountId, 'returned-account-id');
  assert.equal(view(state).steps.find(row => row.id === 'boot').approved, true);
  state = reserve(state, 'boot');
  assert.equal(state.attempts.boot.status, 'submitting');
});

test('adding a context account field while submission is pending cannot strand original task readback', () => {
  let state = reserve(approve(propose(fixture())), 'account');
  state = apply(state, { type: 'receipt', stepId: 'account', taskId: 'task-1', resourceId: 'created-account' });
  assert.throws(() => field(state, 'accountId', 'created-account', { status: 'provided' }), /outcome_pending_readback/);
  state = apply(state, { type: 'observe', stepId: 'account', status: 'verified', evidenceRef: 'original-context-readback' });
  assert.equal(state.attempts.account.status, 'verified');
});

test('a materially changed completed step can run under its same ID after new review and approval', () => {
  let state = approve(propose(fixture()));
  for (const stepId of ['account', 'boot']) {
    state = reserve(state, stepId);
    state = apply(state, { type: 'receipt', stepId, taskId: `task-${stepId}` });
    state = apply(state, { type: 'observe', stepId, status: 'verified', evidenceRef: 'readback' });
  }
  state = field(state, 'networkId', 'network-2', { replace: true });
  const changes = steps();
  changes[1].parameters.networkId = 'network-2';
  state = propose(state, changes);
  assert.equal(view(state).steps[1].outcome, 'previous-revision-verified');
  state = approve(state, ['boot']);
  state = reserve(state, 'boot');
  assert.equal(state.attempts.boot.status, 'submitting');
  assert.equal(state.history.length, 1);
  assert.equal(state.history[0].taskId, 'task-boot');
  assert.equal(state.history[0].status, 'verified');
});

test('actual sanitized preview must match approved targets and parameters', () => {
  const state = approve(propose(fixture()));
  const row = view(state).steps[0];
  for (const preview of [
    { targets: ['other-account'], parameters: row.parameters },
    { targets: row.targets, parameters: { ...row.parameters, regionId: 'other-region' } },
    { targets: row.targets, parameters: { ...row.parameters, auth_key: 'never-store-this' } },
  ]) assert.throws(() => checkStep(state, row.id, row.fingerprint, preview));
  assert.throws(() => checkStep(state, row.id, row.fingerprint), /invalid_value/);
  assert.equal(Object.keys(state.attempts).length, 0);
});

test('a completed exact effect requires fresh approval even under a renamed step', () => {
  let state = reserve(approve(propose(fixture())), 'account');
  state = apply(state, { type: 'receipt', stepId: 'account', taskId: 'task-1' });
  state = apply(state, { type: 'observe', stepId: 'account', status: 'verified', evidenceRef: 'task-readback' });
  const changes = [steps()[0]];
  changes[0].id = 'renamed-account';
  state = propose(state, changes);
  assert.throws(() => reserve(state, 'renamed-account'), /approval_required/);
  state = approve(state, ['renamed-account']);
  assert.equal(reserve(state, 'renamed-account').attempts['renamed-account'].status, 'submitting');
});

function registrationStep(id) {
  return {
    ...steps()[0], id, capability: 'source.register', targets: ['vm-1'],
    parameters: { vmId: 'vm-1' }, uses: ['environmentUrl'],
  };
}

test('terminal ordinary operations need post-observation approval for same or renamed steps', () => {
  for (const status of ['verified', 'failed']) {
    for (const cap of ['host.sync', 'host.drill', 'host.takeover', 'host.stop-sync', 'boot.apply']) {
      let state = capability(fixture(), cap);
      const first = operationRows([cap])[0];
      state = prepare(state, first);
      state = finish(reserve(state, first.id), first.id, 'host-1', status);
      assert.throws(() => reserve(state, first.id), /already_attempted_readback/);
      assert.equal(summary(state).nextAction, status === 'verified' ? 'plan-complete' : 'investigate-failure');
      const absent = structuredClone(state);
      delete absent.approvals[first.id];
      assert.doesNotThrow(() => summary(absent));
      for (const next of [first, { ...first, id: `${first.id}-again` }]) {
        let approved = prepare(state, next);
        assert.equal(summary(approved).nextAction, 'collect-or-review');
        assert.equal(summary(approved).nextStepId, next.id);
        const missingOrder = structuredClone(approved);
        delete missingOrder.attempts[first.id].observedSequence;
        delete missingOrder.attempts[first.id].observedAt;
        assert.throws(() => reserve(missingOrder, next.id), /already_attempted_readback|effect_already_attempted/);
        const repeated = reserve(approved, next.id);
        assert.equal(repeated.attempts[next.id].status, 'submitting');
        assert.throws(() => reserve(repeated, next.id), /outcome_pending_readback/);
      }
    }
  }
});
function removalStep(host, cap = 'host.deregister') {
  return {
    ...steps()[1], id: 'remove-host', capability: cap, action: 'delete',
    targets: [host], parameters: { force: false }, dependsOn: [],
  };
}
const prepare = (state, step) => approve(propose(state, [step]), [step.id]);
function finish(state, stepId, resourceId, status = 'verified') {
  state = apply(state, { type: 'receipt', stepId, resourceId });
  return apply(state, { type: 'observe', stepId, status, evidenceRef: 'exact-resource-readback' });
}
function registeredFixture(cliDigest) {
  let state = fixture();
  if (cliDigest) state = apply(state, { type: 'bind', cliDigest, lockRef: state.binding.lockRef });
  state = field(state, 'hostIds', ['host-1', 'host-2'], { replace: true });
  for (const cap of ['source.register', 'host.deregister', 'host.clean']) state = capability(state, cap);
  state = prepare(state, registrationStep('register-first'));
  return finish(reserve(state, 'register-first'), 'register-first', 'host-1');
}

test('exact verified deregistration opens one new approved VM registration cycle', () => {
  let state = registeredFixture();
  assert.throws(() => reserve(prepare(state, registrationStep('register-again')), 'register-again'),
    /effect_already_attempted/);
  state = finish(reserve(prepare(state, removalStep('host-1')), 'remove-host'), 'remove-host', 'host-1');
  // Archive the qualifying removal under a later attempt on a different host.
  state = finish(reserve(prepare(state, removalStep('host-2')), 'remove-host'), 'remove-host', 'host-2');
  state = propose(state, [registrationStep('register-again')]);
  assert.throws(() => reserve(state, 'register-again'), /approval_required/);
  state = reserve(approve(state, ['register-again']), 'register-again');
  assert.throws(() => reserve(state, 'register-again'), /outcome_pending_readback/);
  state = finish(state, 'register-again', 'host-1'); // Even a reused platform ID needs a new removal.
  assert.equal(state.attempts['register-first'].status, 'verified');
  assert.equal(state.history[0].resourceId, 'host-1');
  assert.throws(() => reserve(state, 'register-again'), /already_attempted_readback/);
  assert.throws(() => reserve(prepare(state, registrationStep('register-third')), 'register-third'),
    /effect_already_attempted/);
});

test('legacy exact removal evidence allows an invocation-based re-registration', () => {
  const { describeInvocation } = require('./command-policy');
  let state = registeredFixture();
  state = finish(reserve(prepare(state, removalStep('host-1')), 'remove-host'), 'remove-host', 'host-1');
  for (const row of Object.values(state.attempts)) {
    for (const key of ['capability', 'targetId', 'reservedSequence', 'observedSequence']) delete row[key];
  }
  Object.assign(state.attempts['register-first'], { observedAt: '2026-01-01T00:00:00.000Z' });
  Object.assign(state.attempts['remove-host'], {
    reservedAt: '2026-01-01T00:00:01.000Z', observedAt: '2026-01-01T00:00:02.000Z',
  });
  const next = {
    ...registrationStep('register-again'),
    invocation: describeInvocation(['host', 'register', '--vm-id', 'vm-1', '-o', 'json']),
  };
  const approved = prepare(state, next);
  const unrelated = structuredClone(approved);
  unrelated.attempts['remove-host'].effect = 'not-a-deregistration-effect';
  assert.throws(() => reserve(unrelated, next.id), /effect_already_attempted/);
  state = finish(reserve(approved, next.id), next.id, 'host-new');
  assert.throws(() => reserve(prepare(state, registrationStep('register-third')), 'register-third'),
    /effect_already_attempted/);
});

test('failed, pending, unrelated and cross-environment removal do not reopen registration', () => {
  for (const [step, resourceId, status, otherEnvironment] of [
    [removalStep('host-1'), 'host-1', 'failed', false],
    [removalStep('host-2'), 'host-2', 'verified', false],
    [removalStep('host-2'), 'host-1', 'verified', false],
    [removalStep('host-1', 'host.clean'), 'host-1', 'verified', false],
    [removalStep('host-1'), 'host-1', 'verified', true],
  ]) {
    let state = registeredFixture();
    state = reserve(prepare(state, step), step.id);
    assert.throws(() => reserve(prepare(state, registrationStep('register-again')), 'register-again'),
      /effect_already_attempted/);
    state = finish(state, step.id, resourceId, status);
    if (otherEnvironment) state.attempts[step.id].environmentUrl = 'https://other.example.com';
    assert.throws(() => reserve(prepare(state, registrationStep('register-again')), 'register-again'),
      /effect_already_attempted/);
  }
});

test('approval from before the removal readback does not authorize a new registration cycle', () => {
  const next = registrationStep('register-again');
  let state = propose(registeredFixture(), [removalStep('host-1'), next]);
  state = approve(approve(state, [next.id]), ['remove-host']);
  state = finish(reserve(state, 'remove-host'), 'remove-host', 'host-1');
  assert.throws(() => reserve(state, next.id), /effect_already_attempted/);
  assert.equal(reserve(approve(state, [next.id]), next.id).attempts[next.id].status, 'submitting');
});

test('force and test-only TLS bypass require separate consent records', () => {
  let state = capability(fixture(), 'host.clean');
  const changes = [steps()[0]];
  changes[0].capability = 'host.clean';
  changes[0].action = 'delete';
  changes[0].targets = ['host-1'];
  changes[0].uses.push('hostIds');
  changes[0].parameters.force = true;
  state = propose(state, changes);
  assert.throws(() => approve(state, ['account']), /separate_force_consent_required/);
  state = apply(state, { type: 'review', digest: view(state).planDigest });
  state = apply(state, {
    type: 'approve', digest: view(state).planDigest, stepIds: ['account'],
    consentRef: 'delete-approval-turn', forceConsentRef: 'later-force-risk-approval-turn',
  });
  assert.ok(state.approvals.account);
  const tls = [steps()[0]];
  tls[0].parameters.insecure = true;
  let tlsState = propose(fixture(), tls);
  assert.throws(() => approve(tlsState, ['account']), /separate_test_tls_consent_required/);
  tlsState = field(tlsState, 'nonproduction', true, { origin: 'user' });
  tlsState = propose(tlsState, tls);
  tlsState = apply(tlsState, { type: 'review', digest: view(tlsState).planDigest });
  tlsState = apply(tlsState, {
    type: 'approve', digest: view(tlsState).planDigest, stepIds: ['account'],
    consentRef: 'config-approval', tlsConsentRef: 'separate-test-tls-approval',
  });
  assert.ok(tlsState.approvals.account);
  tlsState = field(tlsState, 'nonproduction', false, { replace: true });
  assert.equal(tlsState.approvals.account, undefined);
});

test('uncertain submission cannot be replayed, renamed or moved while disjoint work stays available', () => {
  let state = reserve(approve(propose(fixture())), 'account');
  state = apply(state, { type: 'observe', stepId: 'account', status: 'unknown', evidenceRef: 'transport-timeout' });
  assert.equal(view(state).nextAction, 'collect-or-review');
  assert.throws(() => reserve(state, 'account'), /outcome_pending_readback/);
  assert.throws(() => propose(state, [{ ...steps()[0], id: 'renamed-account' }]), /outcome_pending_readback/);
  assert.doesNotThrow(() => propose(state, steps()));
  assert.throws(() => field(state, 'environmentUrl', 'https://other.example.com', { replace: true }), /outcome_pending_readback/);
  state = apply(state, { type: 'receipt', stepId: 'account', taskId: 'original-task' });
  state = apply(state, { type: 'observe', stepId: 'account', status: 'verified', evidenceRef: 'original-task-readback' });
  assert.throws(() => reserve(state, 'account'), /already_attempted_readback/);
});

test('revocation prevents new writes but preserves submitted task and permits read-only resolution', () => {
  let state = reserve(approve(propose(fixture())), 'account');
  state = apply(state, { type: 'receipt', stepId: 'account', taskId: 'original-task' });
  state = apply(state, { type: 'revoke' });
  assert.deepEqual(state.approvals, {});
  assert.equal(state.attempts.account.taskId, 'original-task');
  state = apply(state, { type: 'observe', stepId: 'account', status: 'verified', evidenceRef: 'readback-after-revocation' });
  assert.throws(() => reserve(state, 'boot'), /authorization_revoked/);
});

test('unreceipted success and resubmitting terminal failures are refused', () => {
  let state = reserve(approve(propose(fixture())), 'account');
  assert.throws(() => apply(state, { type: 'observe', stepId: 'account', status: 'verified', evidenceRef: 'not-a-receipt' }), /receipt_required/);
  state = apply(state, { type: 'receipt', stepId: 'account', taskId: 'task-1' });
  state = apply(state, { type: 'observe', stepId: 'account', status: 'failed', evidenceRef: 'original-task-failed' });
  assert.throws(() => reserve(state, 'account'), /already_attempted_readback/);
});

test('original receipts may gain missing IDs but cannot be replaced', () => {
  let state = reserve(approve(propose(fixture())), 'account');
  state = apply(state, { type: 'receipt', stepId: 'account', taskId: 'original-task' });
  state = apply(state, { type: 'receipt', stepId: 'account', resourceId: 'original-resource' });
  assert.equal(state.attempts.account.taskId, 'original-task');
  assert.throws(() => apply(state, { type: 'receipt', stepId: 'account', taskId: 'different-task' }), /original_receipt_required/);
  assert.throws(() => apply(state, { type: 'receipt', stepId: 'account', resourceId: 'different-resource' }), /original_receipt_required/);
});

test('plan rejects missing evidence, dependency cycles, unresolved values and secret-bearing bodies', () => {
  const state = fixture();
  for (const change of [
    rows => { rows[1].dependsOn = ['boot']; },
    rows => { rows[1].uses.push('unresolvedImage'); },
    rows => { rows[0].parameters.auth_key = 'private-fixture'; },
    rows => { rows[0].targets = []; },
    rows => { rows[0].risks = []; },
    rows => { rows[1].targets = ['unverified-host']; },
    rows => { rows[1].uses = ['environmentUrl']; },
    rows => { rows[0].parameters.force = 'true'; },
  ]) {
    const rows = steps();
    change(rows);
    assert.throws(() => propose(state, rows));
  }
  assert.throws(() => field(state, 'password', 'private-fixture'), /sensitive_key/);
  assert.throws(() => field(state, 'environmentUrl', 'https://user:password@example.com'), /sensitive_input/);
  assert.throws(() => field(state, 'environmentUrl', 'https://example.com/?session=secret'), /invalid_environment_url/);
});

test('explicit optional empty defaults are preserved without accepting missing business inputs', () => {
  const changes = steps();
  changes[1].parameters.repair = { pre_script: '', post_script: '', enable_dhcp: false };
  const state = propose(fixture(), changes);
  assert.equal(state.plan.steps[1].parameters.repair.pre_script, '');
  assert.throws(() => field(fixture(), 'regionId', ''), /invalid_text/);
});

test('canonical digests are insensitive to JSON property order, not array order', () => {
  assert.equal(digest({ b: 1, a: { d: 2, c: 3 } }), digest({ a: { c: 3, d: 2 }, b: 1 }));
  assert.notEqual(digest(['a', 'b']), digest(['b', 'a']));
});

function temporary(t) {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-workflow-state-')));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return { directory, file: path.join(directory, 'session.json') };
}

test('private atomic sessions reject stale writes, corruption, existing files and held locks', t => {
  const { file } = temporary(t);
  store(file, null, true);
  const original = fs.readFileSync(file, 'utf8');
  assert.throws(() => store(file, null, true), /session_exists/);
  assert.equal(fs.readFileSync(file, 'utf8'), original);
  store(file, { type: 'interaction', collection: 'batch', source: 'explicit', expectedSequence: 0 });
  const updated = fs.readFileSync(file, 'utf8');
  assert.throws(() => store(file, { type: 'revoke', expectedSequence: 0 }), /stale_sequence/);
  assert.equal(fs.readFileSync(file, 'utf8'), updated);
  assert.equal(readState(file).interaction.collection.value, 'batch');
  fs.writeFileSync(`${file}.lock`, 'held');
  assert.throws(() => store(file, { type: 'revoke', expectedSequence: 1 }), /EEXIST/);
  assert.equal(fs.readFileSync(`${file}.lock`, 'utf8'), 'held');
  fs.unlinkSync(`${file}.lock`);
  fs.writeFileSync(file, '{"schema":9}', { mode: 0o600 });
  assert.throws(() => store(file, { type: 'revoke', expectedSequence: 1 }), /invalid_session/);
  assert.equal(fs.readFileSync(file, 'utf8'), '{"schema":9}');
  assert.equal(fs.existsSync(`${file}.lock`), false);
});

test('state and parent symlinks are rejected without touching their targets', { skip: process.platform === 'win32' }, t => {
  const { directory, file } = temporary(t);
  const target = path.join(directory, 'outside.json');
  fs.writeFileSync(target, 'untouched', { mode: 0o600 });
  fs.symlinkSync(target, file);
  assert.throws(() => store(file, null, true), /session_exists/);
  assert.throws(() => readState(file), /unsafe_state_file/);
  const linked = path.join(directory, 'linked');
  fs.symlinkSync(directory, linked);
  assert.throws(() => store(path.join(linked, 'nested', 'session.json'), null, true), /unsafe_state_path/);
  assert.equal(fs.existsSync(path.join(directory, 'nested')), false);
  assert.equal(fs.readFileSync(target, 'utf8'), 'untouched');
});

test('CLI handles JSON input and emits generic errors without echoing invalid secret values', t => {
  const { file } = temporary(t);
  const script = path.join(__dirname, 'workflow-state.js');
  let result = spawnSync(process.execPath, [script, 'init', file], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).sequence, 0);
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  result = spawnSync(process.execPath, [script, 'apply', file], {
    encoding: 'utf8', input: JSON.stringify({
      type: 'field', expectedSequence: 0, name: 'password', value: 'private-fixture-never-echo',
      origin: 'user', status: 'provided',
    }),
  });
  assert.equal(result.status, 1);
  assert.doesNotMatch(result.stdout + result.stderr, /private-fixture-never-echo/);
  assert.equal(readState(file).sequence, 0);
  result = spawnSync(process.execPath, [script, 'apply', file], {
    encoding: 'utf8', input: JSON.stringify({
      type: 'interaction', expectedSequence: 0, collection: 'batch', source: 'explicit',
    }),
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).interaction.collection.value, 'batch');
});

test('product changes revoke capability evidence and consent even when omitted from step uses', () => {
  let state = approve(propose(fixture()));
  state = field(state, 'product', 'hypermotion', { origin: 'user' });
  assert.deepEqual(state.approvals, {});
  assert.deepEqual(state.capabilities, {});
  assert.equal(view(state).recommendation.reference, 'hypermotion-onboarding.md');
  assert.equal(view(state).recommendation.mode, undefined);
  assert.throws(() => capability(state, 'host.drill'), /product_operation_not_verified/);
  assert.throws(() => capability(state, 'host.takeover'), /product_operation_not_verified/);
  assert.throws(() => field(state, 'product', 'unknown'), /invalid_product/);
});

test('pending submissions cannot change product and retain legacy original readback', () => {
  let state = reserve(approve(propose(fixture())), 'account');
  assert.throws(() => field(state, 'product', 'hypermotion'), /outcome_pending_readback/);
  state = apply(state, { type: 'receipt', stepId: 'account', taskId: 'original-task' });
  state = apply(state, { type: 'observe', stepId: 'account', status: 'verified', evidenceRef: 'original-readback' });
  assert.equal(state.attempts.account.status, 'verified');
});

test('verified context is pinned in session and receipts; active switch cannot retarget it', t => {
  const { directory, file } = temporary(t);
  const products = require('./product-context');
  const env = { ...process.env, HYPERBDR_WORKFLOW_CONFIG_HOME: directory,
    HYPERBDR_WORKFLOW_CONTEXT_ROOT: '', HYPERBDR_WORKFLOW_CONTEXT: '', HYPERBDR_WORKFLOW_SESSION: '' };
  const dr = products.createContext({ name: 'test', product: 'hyperbdr',
    url: 'https://bdr.example.com', apiKey: 'sl_agent_' + SHA }, env);
  const run = (cli, args, options) => ({ status: 0, stdout: args.includes('--help')
    ? '--scene string --api-key string' : JSON.stringify(args[1] === 'get'
      ? { host: options.env.HYPERBDR_HOST, scene: options.env.HYPERBDR_SCENE, insecure: true }
      : { status: 'ok' }) });
  products.activateContext(dr.contextFile, process.execPath, env, run);
  let state = apply(createSession(), { type: 'bind-context', contextFile: dr.contextFile });
  assert.equal(state.executionContext.scene, 'dr');
  assert.equal(state.fields.product.status, 'verified');
  assert.throws(() => field(state, 'product', 'hypermotion', { replace: true }), /new_context_session_required/);
  assert.throws(() => field(state, 'environmentUrl', 'https://other.example.com'), /new_context_session_required/);
  state = field(state, 'goal', 'Protect servers');
  state = field(state, 'provider', 'huawei');
  state = field(state, 'regionId', 'region-1');
  state = apply(state, { type: 'bind', cliDigest: SHA, lockRef: 'lock' });
  state = capability(state, 'account.create');
  state = reserve(approve(propose(state, [steps()[0]]), ['account']), 'account');
  products.writeJSON(file, state);
  const other = products.createContext({ name: 'migration', product: 'hypermotion',
    url: 'https://migration.example.com', apiKey: 'sl_agent_' + SHA }, env);
  products.activateContext(other.contextFile, process.execPath, env, run);
  assert.equal(products.selectedContext(env).scene, 'migration');
  const pinned = products.selectedContext({ ...env, HYPERBDR_WORKFLOW_SESSION: file });
  assert.equal(pinned.scene, 'dr');
  assert.deepEqual(state.attempts.account.executionContext, state.executionContext);
});

test('legacy scope binding preserves receipts and requires a new reviewed registration', t => {
  const { directory, file } = temporary(t);
  const products = require('./product-context');
  const { describeInvocation } = require('./command-policy');
  const { validateExecution } = require('./workflow-executor');
  const cli = path.join(directory, 'cli-fixture');
  fs.writeFileSync(cli, 'fixture only');
  const cliDigest = require('node:crypto').createHash('sha256').update(fs.readFileSync(cli)).digest('hex');
  const open = registeredFixture(cliDigest);
  const endpoint = open.fields.environmentUrl.value;
  const env = { HYPERBDR_WORKFLOW_CONTEXT_ROOT: directory };
  function contextFor(url = endpoint, product = 'hyperbdr', verified = true) {
    const ctx = products.createContext({ name: 'fixture', product,
      url, apiKey: 'sl_agent_' + SHA }, env);
    if (verified) products.writeJSON(path.join(ctx.configHome, 'verified.json'), {
      schema: 1, digest: digest(products.snapshot(ctx.contextFile, false)), verifiedAt: new Date().toISOString(),
    });
    return ctx.contextFile;
  }
  const contextFile = contextFor();
  const bind = (state, file = contextFile) => apply(state, { type: 'bind-context', contextFile: file });
  assert.throws(() => bind(open, contextFor('https://other.example.com')), /environment_conflict/);
  assert.throws(() => bind(open, contextFor(endpoint, 'hypermotion')), /verified_legacy_scope_required/);
  assert.throws(() => bind(open, contextFor(endpoint, 'hyperbdr', false)), /ENOENT/);
  assert.throws(() => bind(reserve(prepare(open, removalStep('host-1')), 'remove-host')),
    /new_context_session_required/);
  const wrongLock = structuredClone(open);
  wrongLock.attempts['register-first'].binding.lockRef = 'other-lock';
  assert.throws(() => bind(wrongLock), /legacy_attempt_scope_conflict/);

  const args = ['host', 'register', '--vm-id', 'vm-1', '-o', 'json'];
  const step = { ...registrationStep('register-after-bind'), invocation: describeInvocation(args) };
  const existing = capability(bind(open), 'source.register');
  assert.throws(() => reserve(prepare(existing, step), step.id), /effect_already_attempted/);
  for (const status of ['verified', 'failed']) {
    const removal = 'remove-host';
    let old = finish(reserve(prepare(open, removalStep('host-1')), removal), removal, 'host-1', status);
    // Exercise the preview-only layout of the original persisted receipts.
    for (const row of Object.values(old.attempts)) {
      for (const key of ['capability', 'targetId']) delete row[key];
    }
    old = prepare(old, step);
    const migrated = bind(old);
    for (const key of ['binding', 'attempts', 'history', 'plan']) assert.deepEqual(migrated[key], old[key]);
    for (const key of ['approvals', 'capabilities']) assert.deepEqual(migrated[key], {});
    assert.equal(migrated.review, null);
    const removeAgain = { ...removalStep('host-1'), id: 'remove-again' };
    assert.equal(reserve(prepare(capability(migrated, 'host.deregister'), removeAgain), removeAgain.id)
      .attempts[removeAgain.id].status, 'submitting');
    const next = propose(capability(migrated, 'source.register'), [step]);
    assert.throws(() => reserve(next, step.id), /approval_required/);
    const approved = approve(next, [step.id]);
    if (status === 'failed') {
      assert.throws(() => reserve(approved, step.id), /effect_already_attempted/);
      continue;
    }
    products.writeJSON(file, approved);
    const execution = { ...env, HYPERBDR_WORKFLOW_CONTEXT: contextFile,
      HYPERBDR_WORKFLOW_SESSION: file, HYPERBDR_WORKFLOW_STEP: step.id,
      HYPERBDR_WORKFLOW_CLI_LOCK: old.binding.lockRef, HYPERBDR_HOST: endpoint, HYPERBDR_SCENE: 'dr' };
    assert.deepEqual(products.selectedContext(execution), migrated.executionContext);
    assert.equal(validateExecution(cli, args, execution).stepId, step.id);
    assert.deepEqual(readState(file), approved);
    const completed = finish(reserve(approved, step.id), step.id, 'host-new');
    assert.throws(() => reserve(prepare(completed, { ...step, id: 'third-register' }), 'third-register'),
      /effect_already_attempted/);
  }
});
