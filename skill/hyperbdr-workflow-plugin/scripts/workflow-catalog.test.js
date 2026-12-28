'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { targetPlan } = require('./workflow-catalog');

const row = id => ({ id, compatible: true, ready: true });
const inventory = candidates => ({ contextId: 'tenant-context-1', status: 'verified', complete: true, candidates });
function fixture() {
  return { intent: 'configure', mode: 'object', contextId: 'tenant-context-1', hostId: 'new-host',
    inventories: { account: inventory([row('account-1')]), storage: inventory([row('storage-1')]) } };
}

test('source-only registration never expands into target onboarding', () => {
  assert.deepEqual(targetPlan({ intent: 'source-only' }).steps, []);
  assert.equal(targetPlan({ intent: 'source-only' }).stopAfter, 'source-readback');
});

test('second host reuses both targets with one proposal and fresh host fields', () => {
  const result = targetPlan(fixture());
  assert.equal(result.status, 'proposal');
  assert.deepEqual(result.steps.map(step => step.action), ['reuse', 'reuse', 'configure-host']);
  assert.equal(result.steps[0].approvalRequired, true);
  assert.equal(result.steps[2].hostId, 'new-host');
  assert.ok(result.steps[2].regenerate.includes('objectMetadata'));
  assert.ok(result.steps[2].regenerate.includes('diskMappings'));
  assert.equal(result.executionAuthorized, false);
  assert.equal(result.sharedResourceChanges, false);
  assert.ok(!JSON.stringify(result).includes('host.sync'));
});

test('multiple matches require selection, never first-item default', () => {
  const input = fixture();
  input.inventories.storage.candidates.push(row('storage-2'));
  assert.equal(targetPlan(input).decisions.storage.action, 'choose');
  assert.deepEqual(targetPlan(input).steps, []);
  input.selected = { storage: 'storage-2' };
  assert.equal(targetPlan(input).decisions.storage.id, 'storage-2');
  input.selected.storage = 'gone';
  assert.equal(targetPlan(input).decisions.storage.action, 'resolve-selected');
});

test('failed, incomplete or foreign inventory cannot justify creation', () => {
  for (const patch of [{ complete: false }, { status: 'failed' }, { contextId: 'other-tenant' }]) {
    const input = fixture();
    input.inventories.storage = { ...inventory([]), ...patch };
    assert.equal(targetPlan(input).decisions.storage.action, 'discover');
    assert.deepEqual(targetPlan(input).steps, []);
  }
});

test('pending or unvalidated targets are reconciled rather than replaced', () => {
  for (const [candidate, action] of [[{ ...row('pending'), pending: true }, 'reconcile'],
    [{ id: 'unknown' }, 'validate'], [{ ...row('offline'), ready: false }, 'validate']]) {
    const input = fixture();
    input.inventories.storage.candidates = [candidate];
    assert.equal(targetPlan(input).decisions.storage.action, action);
  }
});

test('account and storage decisions are independent', () => {
  const input = fixture();
  input.inventories.account = inventory([]);
  let result = targetPlan(input);
  assert.equal(result.status, 'proposal');
  assert.equal(result.decisions.account.capability, 'account.create');
  assert.equal(result.decisions.storage.action, 'reuse');
  input.inventories.account = inventory([row('different-recovery-account')]);
  input.inventories.storage = inventory([]);
  input.bucket = { contextId: input.contextId, status: 'verified', exists: true, id: 'cloud-bucket' };
  result = targetPlan(input);
  assert.equal(result.decisions.account.action, 'reuse');
  assert.equal(result.decisions.storage.action, 'register-existing');
  assert.equal(result.decisions.storage.capability, 'object.register');
});

test('new buckets require verified absence and explicit new-resource choice', () => {
  const input = fixture();
  input.inventories.storage = inventory([]);
  assert.equal(targetPlan(input).decisions.storage.action, 'resolve-bucket');
  input.bucket = { contextId: input.contextId, status: 'verified', exists: false };
  assert.equal(targetPlan(input).decisions.storage.action, 'resolve-bucket');
  input.createNewBucket = true;
  assert.equal(targetPlan(input).decisions.storage.capability, 'object.create');
  input.bucket.contextId = 'foreign';
  assert.equal(targetPlan(input).decisions.storage.action, 'resolve-bucket');
});

test('previous target is only a same-context freshly validated candidate', () => {
  const input = fixture();
  input.inventories.storage.candidates.push(row('storage-2'));
  input.previous = { contextId: 'foreign', storage: 'storage-2' };
  input.reusePrevious = true;
  assert.equal(targetPlan(input).decisions.storage.action, 'choose');
  input.previous.contextId = input.contextId;
  assert.equal(targetPlan(input).decisions.storage.id, 'storage-2');
  input.inventories.storage.candidates[1].pending = true;
  assert.equal(targetPlan(input).decisions.storage.action, 'reconcile');
  input.previous.storage = 'stale-id';
  assert.equal(targetPlan(input).decisions.storage.action, 'resolve-selected');
});

test('Block gateway reuse and missing gateway follow the same decision contract', () => {
  const input = fixture();
  input.mode = 'block';
  assert.equal(targetPlan(input).decisions.storage.action, 'reuse');
  input.inventories.storage = inventory([]);
  assert.equal(targetPlan(input).decisions.storage.capability, 'gateway.create');
});

test('invalid scope and duplicate evidence are refused', () => {
  assert.throws(() => targetPlan({}), /scope_required/);
  const input = fixture();
  input.inventories.storage.candidates.push(row('storage-1'));
  assert.throws(() => targetPlan(input), /invalid_target_candidates/);
});
