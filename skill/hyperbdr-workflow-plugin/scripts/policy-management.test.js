'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { commandPolicy, describeInvocation, assertParameters } = require('./command-policy');
const { createSession, transition } = require('./workflow-state');
const { CAPABILITIES } = require('./workflow-catalog');

test('policy reads and dry runs never authorize policy writes', () => {
  for (const verb of ['list', 'detail', 'hosts', 'eligible-hosts', 'check', 'preview', 'export']) {
    assert.equal(commandPolicy(['policy', verb, '--scene', 'dr']).kind, 'read');
  }
  for (const verb of ['create', 'update', 'bind', 'unbind', 'enable', 'disable', 'delete']) {
    const args = ['policy', verb, '--scene', 'migration'];
    assert.equal(commandPolicy(args).capability, `policy.${verb}`);
    assert.equal(CAPABILITIES[`policy.${verb}`].channel, 'cli');
    assert.equal(commandPolicy([...args, '--dry-run=false']).kind, 'write');
    assert.equal(commandPolicy([...args, '--preview-request']).kind, 'write');
    assert.equal(commandPolicy([...args, '--dry-run']).kind,
      ['create', 'update'].includes(verb) ? 'read' : 'write');
  }
  assert.throws(() => commandPolicy(['policy', 'create', '--dry-run=maybe']));
  assert.throws(() => commandPolicy(['policy', 'update', '--dry-run', '--dry-run=false']));
  assert.throws(() => commandPolicy(['policy', 'invented']));
});

function step(verb, extra = [], parameters = {}) {
  return { id: 'policy-change', capability: `policy.${verb}`, action: 'update',
    targets: ['policy-1'], parameters: { scene: 'dr', ...parameters },
    uses: ['environmentUrl', 'policyScene', 'hostIds'], dependsOn: [],
    cost: 'Scheduled transfer and storage', risks: ['Changes future schedules'],
    invocation: describeInvocation(['policy', verb, '--scene', 'dr', ...extra]) };
}

test('policy scope binds policy UUIDs, scene, hosts and repeated rules', () => {
  const bind = step('bind', ['--id', 'policy-1', '--host-ids', 'host-1,host-2'],
    { hostIds: ['host-2', 'host-1'] });
  assert.doesNotThrow(() => assertParameters(bind));
  for (const changed of [
    { targets: ['another-policy'] },
    { parameters: { scene: 'migration', hostIds: ['host-1', 'host-2'] } },
    { parameters: { scene: 'dr', hostIds: ['host-1'] } },
  ]) assert.throws(() => assertParameters({ ...bind, ...changed }));
  for (const verb of ['update', 'enable', 'disable', 'delete', 'unbind']) {
    assert.throws(() => assertParameters(step(verb)));
  }
  const create = step('create', ['--name', 'nightly', '--retain', 'month:#1=1d',
    '--retain', 'year:#1=1y'], { name: 'nightly', retain: ['month:#1=1d', 'year:#1=1y'] });
  create.targets = ['nightly'];
  assert.doesNotThrow(() => assertParameters(create));
  assert.throws(() => assertParameters({ ...create, targets: ['other-name'] }));
  assert.throws(() => assertParameters({ ...create,
    parameters: { ...create.parameters, retain: ['month:#1=1d'] } }));
});

test('policy plans require verified scene and exact verified host scope', () => {
  const apply = (state, event) => transition(state, { ...event, expectedSequence: state.sequence });
  let state = createSession();
  for (const [name, value] of Object.entries({ product: 'hyperbdr',
    environmentUrl: 'https://example.test', hostIds: ['host-1'], policyScene: 'dr' })) {
    state = apply(state, { type: 'field', name, value, origin: 'discovery',
      status: 'verified', evidenceRef: 'fixture-readback' });
  }
  state = apply(state, { type: 'bind', cliDigest: 'a'.repeat(64), lockRef: '/tmp/policy-lock' });
  state = apply(state, { type: 'capability', id: 'policy.bind', status: 'supported',
    evidenceRef: 'pinned-help', evidenceDigest: 'b'.repeat(64) });
  const binding = step('bind', ['--id', 'policy-1', '--host-ids', 'host-1'], { hostIds: ['host-1'] });
  const propose = row => apply(state, { type: 'propose', steps: [row], stopAfter: 'Binding readback' });
  assert.doesNotThrow(() => propose(binding));
  assert.throws(() => propose({ ...binding, uses: ['environmentUrl', 'hostIds'] }),
    /verified_policy_scene_required/);
  assert.throws(() => propose({ ...binding, parameters: { scene: 'migration', hostIds: ['host-1'] } }),
    /verified_policy_scene_required/);
  assert.throws(() => propose({ ...binding, parameters: { scene: 'dr', hostIds: ['host-other'] } }),
    /verified_host_scope_required/);
  const { invocation, ...withoutInvocation } = binding;
  assert.throws(() => propose(withoutInvocation), /policy_invocation_required/);
});
