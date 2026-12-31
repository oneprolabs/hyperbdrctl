#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { configHome } = require('./init-private-input');
const { restrictWindows } = require('./windows-permissions');
const { CAPABILITIES, RECIPES, DECISION_FIELDS, recommendation, targetPlan } = require('./workflow-catalog');

const own = (object, key) => Object.hasOwn(object, key);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
function requireThat(condition, code) {
  if (!condition) throw new Error(code);
}
function keys(value, allowed) {
  requireThat(object(value) && Object.keys(value).every(key => allowed.includes(key)), 'invalid_keys');
}
function text(value) {
  requireThat(typeof value === 'string' && value.trim().length > 0 && value.length <= 2048, 'invalid_text');
  // This is a backstop, not a general secret detector. Store references, not bodies.
  requireThat(!/-----BEGIN|(?:password|secret|token|access_key|auth_key|auth_cert|cookie)\s*[:=]|Bearer\s+\S+|https?:\/\/[^\s/]*@|[?&](?:signature|token|key|credential|x-amz-|x-obs-)/i.test(value),
    'sensitive_input');
  return value;
}
function id(value) {
  requireThat(typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(value), 'invalid_id');
  requireThat(!['constructor', 'prototype', '__proto__'].includes(value), 'invalid_id');
  return value;
}
function safe(value, depth = 0) {
  // Session/plan wrappers add depth around bounded batch request descriptors.
  requireThat(depth < 20, 'nested_input');
  if (typeof value === 'string') return value === '' ? '' : text(value);
  if (typeof value === 'boolean' || value === null) return value;
  if (typeof value === 'number') {
    requireThat(Number.isFinite(value), 'invalid_number');
    return value;
  }
  if (Array.isArray(value)) {
    requireThat(value.length <= 256, 'oversize_input');
    return value.map(row => safe(row, depth + 1));
  }
  requireThat(object(value) && Object.keys(value).length <= 128, 'invalid_value');
  const out = {};
  for (const [key, item] of Object.entries(value)) {
    id(key);
    requireThat(!/password|secret|token|(?:access|api).?key|auth.?key|auth.?cert|cookie|activation.?code|raw.?body|__proto__|constructor|prototype|^(?:ak|sk|ddty)$/i.test(key),
      'sensitive_key');
    out[key] = safe(item, depth + 1);
  }
  return out;
}
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!object(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
}
const digest = value => crypto.createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const same = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
const FIELD_ORDER = ['goal', 'priority', 'environmentUrl', 'hostIds', 'provider', 'regionId'];
const SOURCES = ['user', 'discovery', 'recommendation'];
const CONTEXT_FIELDS = ['environmentUrl', 'provider', 'storageMode', 'accountId'];
const PENDING_STATUSES = new Set(['submitting', 'submitted', 'unknown']);
const CONCURRENT_OPERATIONS = new Set([
  'host.sync', 'host.drill', 'host.takeover', 'host.stop-sync',
]);
const INDEPENDENT_RECOVERY_OPERATIONS = new Set(['host.drill', 'host.takeover']);
const STOP_SYNC_OPERATION = 'host.stop-sync';

function installedExecutionBinding() {
  const plugin = path.resolve(__dirname, '..');
  const releaseDirectory = path.resolve(plugin, '../..');
  if (path.basename(plugin) !== 'hyperbdr-workflow-plugin' ||
      path.basename(path.dirname(plugin)) !== 'plugins' ||
      path.basename(path.dirname(releaseDirectory)) !== 'releases') return null;
  const root = path.resolve(releaseDirectory, '../..');
  const release = path.basename(releaseDirectory);
  const installation = JSON.parse(fs.readFileSync(path.join(root, 'installation.json'), 'utf8').replace(/^\uFEFF/, ''));
  const record = installation.releases?.find(row => row.id === release);
  requireThat(record && /^[a-f0-9]{64}$/.test(record.digest), 'execution_binding_missing');
  requireThat(/^[a-f0-9]{64}$/.test(installation.guidanceEntryDigest || ''), 'guidance_entry_digest_missing');
  const binding = { release, digest: record.digest, plugin,
    guidanceEntry: path.join(root, 'guidance.js'), guidanceDigest: installation.guidanceEntryDigest };
  requireThat(checkExecutionBinding(binding).status === 'verified', 'execution_binding_unverified');
  return binding;
}

function checkExecutionBinding(binding, guidanceOptions = null) {
  if (!binding) return { status: 'legacy-unbound' };
  try {
    requireThat(path.isAbsolute(binding.guidanceEntry) && path.isAbsolute(binding.plugin), 'invalid_binding_path');
    requireThat(/^[0-9]+\.[0-9]+\.[0-9]+-[a-f0-9]{20}$/.test(binding.release) &&
      /^[a-f0-9]{64}$/.test(binding.digest), 'invalid_binding_identity');
    const root = path.dirname(binding.guidanceEntry);
    requireThat(path.basename(binding.guidanceEntry) === 'guidance.js' &&
      binding.plugin === path.join(root, 'releases', binding.release, 'plugins', 'hyperbdr-workflow-plugin'),
    'invalid_binding_layout');
    privateParent(root, false);
    requireThat(fs.lstatSync(binding.guidanceEntry).isFile() &&
      !fs.lstatSync(binding.guidanceEntry).isSymbolicLink(), 'unsafe_binding_entry');
    const installation = JSON.parse(fs.readFileSync(path.join(root, 'installation.json'), 'utf8').replace(/^\uFEFF/, ''));
    requireThat(/^[a-f0-9]{64}$/.test(installation.guidanceEntryDigest || ''), 'guidance_entry_digest_missing');
    const guidanceDigest = crypto.createHash('sha256').update(fs.readFileSync(binding.guidanceEntry)).digest('hex');
    requireThat(guidanceDigest === installation.guidanceEntryDigest &&
      (!binding.guidanceDigest || binding.guidanceDigest === guidanceDigest), 'guidance_entry_integrity_mismatch');
    const stage = guidanceOptions?.stage || 'operations';
    requireThat(['onboarding', 'source', 'target', 'configuration', 'license', 'operations'].includes(stage),
      'invalid_guidance_stage');
    const args = [binding.guidanceEntry, '--stage', stage, '--execution-release', binding.release,
      '--execution-digest', binding.digest];
    if (guidanceOptions) {
      requireThat(/^[A-Za-z0-9_-]{1,128}$/.test(guidanceOptions.session), 'invalid_guidance_session');
      args.push('--guidance-session', guidanceOptions.session);
    }
    const result = require('node:child_process').spawnSync(process.execPath, args,
      { encoding: 'utf8', timeout: 15000, maxBuffer: 512 * 1024 });
    requireThat(result.status === 0 && !result.error, 'binding_check_failed');
    const response = JSON.parse(result.stdout);
    requireThat(response.executionPin?.plugin === binding.plugin &&
      response.executionPin?.digest === binding.digest &&
      response.executionPin?.release === binding.release, 'binding_check_mismatch');
    return { status: 'verified', installedVersion: response.version, guidanceDigest,
      guidanceGeneration: response.generation, runtimeReloaded: false,
      ...(guidanceOptions ? { guidance: { stage, adoption: response.adoption,
        documents: response.documents,
        entry: binding.guidanceEntry, session: guidanceOptions.session,
        instruction: 'Read returned documents internally, then acknowledge the exact generation through the stable entry. Preserve original task receipts; no user switch confirmation or write replay.' } } : {}) };
  } catch {
    return { status: 'unverified', executionAuthorized: false };
  }
}

function createSession(executionContext = null) {
  const state = {
    schema: 1, id: crypto.randomUUID(), sequence: 0,
    interaction: {
      collection: { value: 'progressive', source: 'default' },
      detail: { value: 'reasoned', source: 'default' },
      purpose: { value: 'beginner', source: 'default' },
    },
    fields: {}, binding: null, capabilities: {}, extensions: {}, guidance: [],
    plan: null, approvals: {}, attempts: {}, history: [], paused: false, review: null,
  };
  if (executionContext) {
    state.executionContext = executionContext;
    for (const [name, value] of Object.entries({
      product: executionContext.product, environmentUrl: executionContext.endpoint,
    })) state.fields[name] = { value, origin: 'discovery', status: 'verified',
      evidenceRef: executionContext.contextFile };
  }
  return state;
}

function context(state) {
  return digest({
    binding: state.binding,
    fields: Object.fromEntries(CONTEXT_FIELDS.map(key => [key, state.fields[key] || null])),
    ...(state.executionContext ? { executionContext: state.executionContext } : {}),
    ...(state.fields.product ? { product: state.fields.product } : {}),
  });
}
function fingerprint(state, step, parents = {}) {
  const capability = state.capabilities[step.capability];
  return digest({
    step, binding: state.binding, capability,
    ...(state.executionContext || state.fields.product ? { productContext: context(state) } : {}),
    fields: Object.fromEntries(step.uses.map(key => [key, state.fields[key] || null])),
    safety: step.parameters.insecure === true ? state.fields.nonproduction || null : null,
    selection: specification(state, step.capability)?.consent === 'configuration'
      ? Object.fromEntries(DECISION_FIELDS.map(key => [key, state.fields[key] || null])) : null,
    parents: Object.fromEntries(step.dependsOn.map(key => [key, parents[key]])),
  });
}
function fingerprints(state) {
  const out = {};
  for (const step of state.plan?.steps || []) out[step.id] = fingerprint(state, step, out);
  return out;
}
function attemptPending(row) {
  return !!row && PENDING_STATUSES.has(row.status);
}
function pending(state) {
  return Object.values(state.attempts).some(attemptPending);
}
function validTargets(value) {
  return Array.isArray(value) && value.length > 0 &&
    value.every(target => typeof target === 'string' && target.length > 0);
}
function pendingScope(state, stepId, attempt) {
  if (validTargets(attempt?.targets)) return attempt.targets;
  if (typeof attempt?.targetId === 'string' && attempt.targetId.length > 0) {
    return [attempt.targetId];
  }
  const planned = state.plan?.steps?.find(step => step.id === stepId);
  return validTargets(planned?.targets) ? planned.targets : null;
}
function targetsOverlap(left, right) {
  const rightSet = new Set(right);
  return left.some(target => rightSet.has(target));
}
function pendingConflicts(state, step, stepId) {
  if (!validTargets(step?.targets)) return true;
  if (INDEPENDENT_RECOVERY_OPERATIONS.has(step?.capability)) return false;
  for (const [activeId, active] of Object.entries(state.attempts)) {
    if (!attemptPending(active) || activeId === stepId) continue;
    const activeTargets = pendingScope(state, activeId, active);
    const sameCapability = active.capability === step.capability;
    const destructivePair = specification(state, step.capability)?.consent === 'destructive' &&
      specification(state, active.capability)?.consent === 'destructive';
    // Unmappable legacy receipts constrain their capability and destructive
    // peers without turning the entire workflow into a read-only session.
    if (activeTargets === null) {
      if (sameCapability || destructivePair) return true;
      continue;
    }
    if (CONCURRENT_OPERATIONS.has(step.capability) &&
        CONCURRENT_OPERATIONS.has(active.capability)) continue;
    if (targetsOverlap(step.targets, activeTargets)) return true;
  }
  return false;
}
function terminalAttempt(attempt) {
  return !!attempt && ['verified', 'failed'].includes(attempt.status);
}
function retryAfterObservation(state, stepId, attempt) {
  return terminalAttempt(attempt) &&
    after(state.approvals?.[stepId], 'approved', attempt, 'observed');
}
function nextPlanStep(state, prints = fingerprints(state)) {
  if (state.paused) return null;
  for (const step of state.plan?.steps || []) {
    const attempt = state.attempts[step.id];
    if (attempt?.status === 'verified' && attempt.fingerprint === prints[step.id] &&
        !retryAfterObservation(state, step.id, attempt)) continue;
    if (attemptPending(attempt)) continue;
    if (!step.dependsOn.every(key => state.attempts[key]?.status === 'verified' &&
      state.attempts[key]?.fingerprint === prints[key])) continue;
    if (pendingConflicts(state, step, step.id)) continue;
    return step;
  }
  return null;
}
function invalidate(state) {
  const current = fingerprints(state);
  for (const [key, approval] of Object.entries(state.approvals)) {
    if (current[key] !== approval.fingerprint) delete state.approvals[key];
  }
  state.review = null;
}
function capabilityReady(state, capability) {
  const row = state.capabilities[capability];
  return !!row && row.status === 'supported' && row.context === context(state);
}
function specification(state, capability) {
  return own(CAPABILITIES, capability) ? CAPABILITIES[capability] : state.extensions?.[capability];
}
function requireReadyFields(state, step) {
  requireThat(step.uses.every(key => state.fields[key]?.status === 'verified'), 'unverified_fields');
}
function planDigest(state) {
  return digest({ plan: state.plan, fingerprints: fingerprints(state) });
}
function stepById(state, stepId) {
  const step = state.plan?.steps.find(row => row.id === stepId);
  requireThat(step, 'unknown_step');
  return step;
}
function references(value, visit) {
  if (Array.isArray(value)) return value.map(item => references(item, visit));
  if (!object(value)) return value;
  if (own(value, 'fromStep')) {
    keys(value, ['fromStep', 'output']);
    requireThat(value.output === 'resourceId', 'unsupported_output_reference');
    return visit(value.fromStep);
  }
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, references(item, visit)]));
}
function resolvedPreview(state, stepId) {
  const step = stepById(state, stepId);
  return {
    targets: step.targets,
    parameters: references(step.parameters, parent => {
      const attempt = state.attempts[parent];
      requireThat(step.dependsOn.includes(parent) && attempt?.status === 'verified' && attempt.resourceId,
        'verified_dependency_output_required');
      return attempt.resourceId;
    }),
  };
}
function sameRegistrationScope(a, b) {
  return a.environmentUrl === b.environmentUrl && same(a.binding, b.binding) &&
    same(a.executionContext, b.executionContext);
}
function matchesLegacyEffect(attempt, input) {
  return attempt.effect === digest(input) ||
    attempt.effect === digest({ ...input, productContext: attempt.context });
}
function after(a, aEvent, b, bEvent) {
  if (!object(a) || !object(b)) return false;
  const first = a[`${aEvent}Sequence`], second = b[`${bEvent}Sequence`];
  return Number.isInteger(first) && Number.isInteger(second) ? first > second
    : Date.parse(a[`${aEvent}At`]) > Date.parse(b[`${bEvent}At`]);
}
function registrationClosed(registration, attempts, approval) {
  if (registration.status !== 'verified' || !registration.resourceId) return false;
  const host = registration.resourceId;
  return attempts.some(removal => {
    if (removal.status !== 'verified' || !removal.evidenceRef || removal.resourceId !== host ||
        !sameRegistrationScope(removal, registration) || removal.context !== registration.context ||
        !after(removal, 'reserved', registration, 'observed') ||
        !after(approval, 'approved', removal, 'observed')) return false;
    if (removal.capability) return removal.capability === 'host.deregister' && removal.targetId === host;
    // Older preview-only sessions didn't keep the route or target in receipts.
    // Recognize the exact ordinary single-host removal, not the step ID or evidence text.
    const preview = { targets: [host], parameters: { force: false } };
    const legacy = { capability: 'host.deregister', binding: removal.binding,
      environment: removal.environmentUrl, preview };
    return removal.previewDigest === digest(preview) &&
      (removal.effect === digest(legacy) ||
       removal.effect === digest({ ...legacy, productContext: removal.context }));
  });
}
function checkStep(state, stepId, expectedDigest, preview) {
  const step = stepById(state, stepId);
  const print = fingerprints(state)[step.id];
  requireThat(expectedDigest === print, 'stale_step');
  requireThat(state.plan.fingerprints[stepId] === print, 'plan_requires_revision');
  requireThat(!state.paused, 'authorization_revoked');
  requireThat(state.approvals[step.id]?.fingerprint === print, 'approval_required');
  requireThat(capabilityReady(state, step.capability), 'capability_unverified');
  requireReadyFields(state, step);
  requireThat(!pendingConflicts(state, step, step.id), 'outcome_pending_readback');
  requireThat(!attemptPending(state.attempts[step.id]), 'outcome_pending_readback');
  const sameAttempt = state.attempts[step.id];
  requireThat(!sameAttempt || sameAttempt.fingerprint !== print ||
    retryAfterObservation(state, step.id, sameAttempt), 'already_attempted_readback');
  requireThat(step.dependsOn.every(key => state.attempts[key]?.status === 'verified' &&
    state.attempts[key]?.fingerprint === fingerprints(state)[key]), 'dependency_not_verified');
  safe(preview);
  const expected = resolvedPreview(state, stepId);
  requireThat(same(preview, expected), 'preview_changed');
  const baseEffect = { capability: step.capability, binding: state.binding,
    environment: state.fields.environmentUrl.value };
  const currentContext = context(state);
  const productScope = state.executionContext || state.fields.product ? { productContext: currentContext } : {};
  const effectInput = step.invocation ? { invocation: {
      route: step.invocation.route, argvDigest: step.invocation.argvDigest,
      inputs: step.invocation.inputs.map(input => ({ flag: input.flag, sha256: input.sha256 })),
    } } : { preview };
  const effect = digest({ ...baseEffect, ...effectInput, ...productScope });
  const attempts = [...Object.values(state.attempts), ...(state.history || [])];
  const previewDigest = digest(expected);
  const vmId = expected.parameters.vmId;
  const singleVm = step.capability === 'source.register' && typeof vmId === 'string' &&
    same(expected, { targets: [vmId], parameters: { vmId } });
  const legacyEffect = singleVm && digest({ ...baseEffect, preview, ...productScope });
  const unboundEffect = singleVm && !state.executionContext && state.fields.product?.value === 'hyperbdr'
    && digest({ ...baseEffect, preview });
  const scope = { binding: state.binding, environmentUrl: state.fields.environmentUrl.value,
    executionContext: state.executionContext };
  const migrated = state.legacyContextBinding;
  requireThat(!attempts.some(attempt => {
    const legacyScope = migrated && !attempt.executionContext &&
      sameRegistrationScope(attempt, { binding: migrated.binding, environmentUrl: migrated.endpoint }) &&
      same(state.binding, migrated.binding) && same(state.executionContext, migrated.executionContext);
    const sameEffect = attempt.effect === effect || (legacyScope &&
      matchesLegacyEffect(attempt, { ...baseEffect, ...effectInput }));
    const sameScope = legacyScope || sameRegistrationScope(attempt, scope);
    const sameVmPreview = singleVm && sameScope &&
      (attempt.effect === legacyEffect || attempt.effect === unboundEffect ||
       (attempt.capability === 'source.register' && attempt.previewDigest === previewDigest &&
        (legacyScope || attempt.context === currentContext)) ||
       (legacyScope && matchesLegacyEffect(attempt, { ...baseEffect, preview })));
    if (!sameEffect && !sameVmPreview) return false;
    if (singleVm && sameScope && registrationClosed(attempt, attempts, state.approvals[stepId])) {
      return false;
    }
    if (attemptPending(attempt)) return true;
    if (step.capability === 'source.register') return true;
    return !retryAfterObservation(state, stepId, attempt);
  }), 'effect_already_attempted');
  return { stepId, fingerprint: print, previewDigest, effect, allowed: true };
}

function updateField(state, event) {
  keys(event, ['type', 'expectedSequence', 'name', 'value', 'origin', 'status', 'evidenceRef', 'replace']);
  id(event.name);
  safe({ [event.name]: event.value });
  if (typeof event.value === 'string') text(event.value);
  requireThat(SOURCES.includes(event.origin), 'invalid_origin');
  requireThat(['provided', 'verified'].includes(event.status), 'invalid_field_status');
  if (event.status === 'verified') text(event.evidenceRef);
  if (event.name === 'priority') requireThat(['cost', 'recovery_time', 'setup_time'].includes(event.value), 'invalid_priority');
  if (event.name === 'storageMode') requireThat(['object', 'block'].includes(event.value), 'invalid_storage_mode');
  if (event.name === 'allowedStorageModes') {
    requireThat(Array.isArray(event.value) &&
      event.value.every(mode => ['object', 'block'].includes(mode)) &&
      new Set(event.value).size === event.value.length, 'invalid_allowed_storage_modes');
    requireThat(event.origin !== 'recommendation', 'hard_constraint_requires_customer_or_discovery');
  }
  if (event.name === 'provider') requireThat(['huawei', 'aliyun', 'openstack', 'custom'].includes(event.value), 'invalid_provider');
  if (event.name === 'product') {
    requireThat(['hyperbdr', 'hypermotion'].includes(event.value), 'invalid_product');
    requireThat(!state.executionContext || event.value === state.executionContext.product, 'new_context_session_required');
  }
  if (event.name === 'environmentUrl' && state.executionContext) {
    requireThat(event.value === state.executionContext.endpoint, 'new_context_session_required');
  }
  if (event.name === 'environmentUrl') {
    const url = new URL(event.value);
    requireThat(['https:', 'http:'].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash,
      'invalid_environment_url');
  }
  if (event.name === 'hostIds') requireThat(Array.isArray(event.value) && event.value.length && event.value.every(value => id(value)), 'invalid_hosts');
  const previous = state.fields[event.name];
  if (previous && same(previous.value, event.value) && previous.status === 'verified' && !previous.candidate) return;
  const changed = previous && (!same(previous.value, event.value) || previous.status === 'conflict');
  if (CONTEXT_FIELDS.includes(event.name) || event.name === 'product') requireThat(!pending(state), 'outcome_pending_readback');
  if (changed && !event.replace) {
    state.fields[event.name] = { ...previous, status: 'conflict', candidate: event.value };
  } else {
    state.fields[event.name] = {
      value: event.value, origin: event.origin, status: event.status,
      ...(event.evidenceRef ? { evidenceRef: text(event.evidenceRef) } : {}),
    };
  }
  if (CONTEXT_FIELDS.includes(event.name) || event.name === 'product') {
    state.capabilities = {};
    state.guidance = [];
  }
  invalidate(state);
}

function propose(state, event) {
  keys(event, ['type', 'expectedSequence', 'steps', 'stopAfter']);
  requireThat(state.binding, 'binding_required');
  requireThat(Array.isArray(event.steps) && event.steps.length > 0 && event.steps.length <= 32, 'invalid_steps');
  text(event.stopAfter);
  const seen = new Set();
  for (const step of event.steps) {
    keys(step, ['id', 'capability', 'action', 'targets', 'parameters', 'uses', 'dependsOn', 'cost', 'risks', 'invocation']);
    id(step.id);
    requireThat(!seen.has(step.id), 'duplicate_step');
    requireThat(specification(state, step.capability), 'unknown_capability');
    requireThat(capabilityReady(state, step.capability), 'capability_unverified');
    requireThat(['reuse', 'create', 'update', 'operate', 'delete'].includes(step.action), 'invalid_action');
    for (const name of ['targets', 'uses', 'dependsOn', 'risks']) {
      requireThat(Array.isArray(step[name]) && step[name].length <= 128, 'invalid_step_list');
      step[name].forEach(text);
    }
    requireThat(step.targets.length && step.uses.includes('environmentUrl'), 'exact_scope_required');
    if (['boot.apply', 'host.sync', STOP_SYNC_OPERATION, 'host.drill', 'host.takeover',
      'host.clean', 'host.deregister'].includes(step.capability)) {
      requireThat(step.uses.includes('hostIds') && state.fields.hostIds?.status === 'verified' &&
        step.targets.every(target => state.fields.hostIds.value.includes(target)), 'verified_host_scope_required');
    }
    requireThat(step.dependsOn.every(key => seen.has(key)), 'dependency_order_required');
    requireThat(object(step.parameters), 'parameters_required');
    safe(step.parameters);
    if (step.capability.startsWith('policy.')) {
      requireThat(step.uses.includes('policyScene') &&
        state.fields.policyScene?.status === 'verified' &&
        ['dr', 'migration'].includes(state.fields.policyScene.value) &&
        step.parameters.scene === state.fields.policyScene.value, 'verified_policy_scene_required');
      if (['policy.bind', 'policy.unbind'].includes(step.capability)) {
        requireThat(step.uses.includes('hostIds') && state.fields.hostIds?.status === 'verified' &&
          Array.isArray(step.parameters.hostIds) && step.parameters.hostIds.length > 0 &&
          step.parameters.hostIds.every(host => state.fields.hostIds.value.includes(host)),
        'verified_host_scope_required');
      }
      requireThat(step.invocation, 'policy_invocation_required');
    }
    if (step.invocation) {
      keys(step.invocation, ['route', 'argvDigest', 'displayArgs', 'inputs', 'force']);
      requireThat(/^[a-f0-9]{64}$/.test(step.invocation.argvDigest), 'invalid_invocation_digest');
      safe(step.invocation);
      const policy = require('./command-policy').commandPolicy(step.invocation.displayArgs);
      requireThat(policy.kind === 'write' && policy.capability === step.capability &&
        policy.route === step.invocation.route, 'invocation_capability_mismatch');
      requireThat(Array.isArray(step.invocation.inputs), 'invocation_inputs_required');
      for (const input of step.invocation.inputs) {
        keys(input, ['flag', 'file', 'sha256', 'force', 'publicBody']);
        requireThat(['--file', '--ddty-file'].includes(input.flag) &&
          path.isAbsolute(input.file) && /^[a-f0-9]{64}$/.test(input.sha256) &&
          typeof input.force === 'boolean', 'invalid_invocation_input');
      }
      requireThat(step.invocation.force === (policy.force || step.invocation.inputs.some(input => input.force)) &&
        step.invocation.force === (step.parameters.force === true), 'force_specification_mismatch');
      require('./command-policy').assertParameters(step);
    }
    for (const flag of ['force', 'insecure']) {
      if (own(step.parameters, flag)) requireThat(typeof step.parameters[flag] === 'boolean', 'boolean_risk_flag_required');
    }
    references(step.parameters, parent => {
      requireThat(step.dependsOn.includes(parent), 'dependency_reference_required');
      return parent;
    });
    text(step.cost);
    requireThat(step.risks.length > 0, 'risks_required');
    requireReadyFields(state, step);
    requireThat(!pendingConflicts(state, step, step.id), 'outcome_pending_readback');
    seen.add(step.id);
  }
  const previous = state.plan;
  const oldPrints = previous?.fingerprints || {};
  const revision = (previous?.revision || 0) + 1;
  state.plan = { revision, steps: structuredClone(event.steps), stopAfter: event.stopAfter };
  const newPrints = fingerprints(state);
  state.plan.fingerprints = newPrints;
  // Preserve consent only for unchanged steps and their unchanged dependencies.
  const diff = { added: [], changed: [], removed: [], unchanged: [] };
  for (const key of Object.keys(newPrints)) {
    diff[!oldPrints[key] ? 'added' : oldPrints[key] === newPrints[key] ? 'unchanged' : 'changed'].push(key);
  }
  diff.removed = Object.keys(oldPrints).filter(key => !newPrints[key]);
  state.plan.diff = diff;
  invalidate(state);
}

function transition(input, event) {
  requireThat(input?.schema === 1 && Number.isSafeInteger(input.sequence), 'invalid_session');
  requireThat(event?.expectedSequence === input.sequence, 'stale_sequence');
  const state = structuredClone(input);
  requireThat(typeof event.type === 'string', 'invalid_event');
  switch (event.type) {
    case 'bind-execution': {
      keys(event, ['type', 'expectedSequence', 'binding']);
      requireThat(!state.pluginExecution, 'execution_binding_already_set');
      requireThat(!Object.values(state.attempts || {}).some(attempt => PENDING_STATUSES.has(attempt.status)),
        'pending_execution_binding_migration');
      requireThat(checkExecutionBinding(event.binding).status === 'verified', 'execution_binding_unverified');
      state.pluginExecution = {
        release: event.binding.release, digest: event.binding.digest,
        plugin: event.binding.plugin, guidanceEntry: event.binding.guidanceEntry,
        guidanceDigest: checkExecutionBinding(event.binding).guidanceDigest,
      };
      break;
    }
    case 'bind-context': {
      keys(event, ['type', 'expectedSequence', 'contextFile']);
      requireThat(!state.executionContext && !state.legacyContextBinding &&
        !pending(state), 'new_context_session_required');
      const pin = require('./product-context').snapshot(event.contextFile);
      const product = state.fields.product;
      const environment = state.fields.environmentUrl;
      requireThat(!product || (product.status !== 'conflict' && product.value === pin.product), 'product_conflict');
      requireThat(!environment || (environment.status !== 'conflict' && environment.value === pin.endpoint), 'environment_conflict');
      const attempts = [...Object.values(state.attempts), ...(state.history || [])];
      if (state.plan || attempts.length) {
        requireThat(environment?.status === 'verified' && state.binding &&
          (product ? product.status === 'verified' : pin.product === 'hyperbdr'),
        'verified_legacy_scope_required');
        requireThat(attempts.every(attempt =>
          ['verified', 'failed'].includes(attempt.status) && !attempt.executionContext &&
          sameRegistrationScope(attempt, { binding: state.binding, environmentUrl: pin.endpoint })),
        'legacy_attempt_scope_conflict');
        state.legacyContextBinding = { binding: structuredClone(state.binding), endpoint: pin.endpoint,
          executionContext: structuredClone(pin) };
        state.approvals = {};
      }
      state.executionContext = pin;
      for (const [name, value] of Object.entries({ product: pin.product, environmentUrl: pin.endpoint })) {
        state.fields[name] = { value, origin: 'discovery', status: 'verified', evidenceRef: pin.contextFile };
      }
      state.capabilities = {};
      state.guidance = [];
      invalidate(state);
      break;
    }
    case 'interaction': {
      keys(event, ['type', 'expectedSequence', 'collection', 'detail', 'purpose', 'source']);
      requireThat(['explicit', 'inferred'].includes(event.source), 'invalid_preference_source');
      for (const [key, allowed] of Object.entries({
        collection: ['progressive', 'grouped', 'batch'], detail: ['brief', 'reasoned', 'technical'],
        purpose: ['beginner', 'operations', 'presales'],
      })) {
        if (event[key] === undefined) continue;
        requireThat(allowed.includes(event[key]), 'invalid_interaction');
        if (event.source === 'explicit' || state.interaction[key]?.source !== 'explicit') {
          state.interaction[key] = { value: event[key], source: event.source };
        }
      }
      break;
    }
    case 'field': updateField(state, event); break;
    case 'bind': {
      keys(event, ['type', 'expectedSequence', 'cliDigest', 'lockRef']);
      requireThat(/^[a-f0-9]{64}$/.test(event.cliDigest), 'invalid_cli_digest');
      const binding = { cliDigest: event.cliDigest, lockRef: text(event.lockRef) };
      if (!same(binding, state.binding)) {
        requireThat(!pending(state), 'outcome_pending_readback');
        state.binding = binding;
        state.capabilities = {};
        state.guidance = [];
        invalidate(state);
      }
      break;
    }
    case 'capability': {
      keys(event, ['type', 'expectedSequence', 'id', 'status', 'evidenceRef', 'evidenceDigest']);
      id(event.id);
      requireThat(specification(state, event.id) && state.binding, 'unknown_or_unbound_capability');
      const spec = specification(state, event.id);
      requireThat(['supported', 'unsupported', 'unknown', 'manual'].includes(event.status), 'invalid_capability_status');
      requireThat(event.status !== 'supported' || ['cli', 'helper'].includes(spec.channel), 'unsupported_implementation');
      if (event.status === 'supported') {
        requireThat(state.fields.product?.value !== 'hypermotion' ||
          !['host.drill', 'host.takeover', 'host.clean'].includes(event.id), 'product_operation_not_verified');
        requireThat(/^[a-f0-9]{64}$/.test(event.evidenceDigest), 'capability_digest_required');
      }
      state.capabilities[event.id] = {
        status: event.status, channel: spec.channel, context: context(state),
        evidenceRef: text(event.evidenceRef), ...(event.evidenceDigest ? { evidenceDigest: event.evidenceDigest } : {}),
      };
      invalidate(state);
      break;
    }
    case 'capability-definition': {
      keys(event, ['type', 'expectedSequence', 'id', 'channel', 'consent', 'route', 'evidenceRef', 'evidenceDigest']);
      id(event.id);
      requireThat(!specification(state, event.id), 'capability_already_defined');
      requireThat(['cli', 'helper', 'manual'].includes(event.channel), 'invalid_channel');
      requireThat(['configuration', 'discovery', 'registration', 'agent', 'remote-access', 'remote-control',
        'activation', 'sync', 'drill', 'destructive', 'purchase'].includes(event.consent), 'invalid_consent_group');
      requireThat(event.consent !== 'configuration', 'extension_requires_separate_consent');
      requireThat(/^[a-f0-9]{64}$/.test(event.evidenceDigest), 'existing_implementation_evidence_required');
      state.extensions ||= {};
      state.extensions[event.id] = {
        channel: event.channel, consent: event.consent, route: text(event.route),
        evidenceRef: text(event.evidenceRef), evidenceDigest: event.evidenceDigest,
      };
      break;
    }
    case 'guidance': {
      keys(event, ['type', 'expectedSequence', 'recipe', 'title', 'url', 'retrievedAt', 'applicability', 'limitations']);
      requireThat(Object.values(RECIPES).some(row => row.id === event.recipe), 'unknown_recipe');
      const url = new URL(event.url);
      requireThat(url.protocol === 'https:' && url.hostname === 'docs.oneprocloud.com' &&
        !url.username && !url.password && !url.search && !url.hash, 'official_guidance_required');
      requireThat(Number.isFinite(Date.parse(event.retrievedAt)), 'invalid_retrieval_time');
      const row = Object.fromEntries(['recipe', 'title', 'url', 'retrievedAt', 'applicability', 'limitations']
        .map(key => [key, text(event[key])]));
      state.guidance = state.guidance.filter(item => item.recipe !== event.recipe).concat(row);
      break;
    }
    case 'propose': propose(state, event); break;
    case 'review': {
      keys(event, ['type', 'expectedSequence', 'digest']);
      requireThat(state.plan && event.digest === planDigest(state), 'stale_plan');
      requireThat(same(state.plan.fingerprints, fingerprints(state)), 'plan_requires_revision');
      state.review = { digest: event.digest, sequence: state.sequence, revision: state.plan.revision };
      break;
    }
    case 'approve': {
      keys(event, ['type', 'expectedSequence', 'digest', 'stepIds', 'consentRef', 'forceConsentRef', 'tlsConsentRef', 'scope']);
      requireThat(!state.paused, 'explicit_resume_required');
      requireThat(event.scope === undefined || event.scope === 'bounded-workflow', 'invalid_approval_scope');
      requireThat(state.review && state.review.digest === event.digest && event.digest === planDigest(state), 'review_required');
      requireThat(Array.isArray(event.stepIds) && event.stepIds.length > 0, 'approval_scope_required');
      requireThat(new Set(event.stepIds).size === event.stepIds.length, 'duplicate_approval');
      text(event.consentRef);
      const prints = fingerprints(state);
      for (const stepId of event.stepIds) {
        const step = stepById(state, stepId);
        const group = specification(state, step.capability).consent;
        requireThat((group === 'configuration' && step.action !== 'delete') || event.stepIds.length === 1 ||
          event.scope === 'bounded-workflow',
          'separate_consent_required');
        requireThat(capabilityReady(state, step.capability), 'capability_unverified');
        requireReadyFields(state, step);
        if (step.parameters.force === true) {
          requireThat(event.forceConsentRef && event.forceConsentRef !== event.consentRef, 'separate_force_consent_required');
          text(event.forceConsentRef);
        }
        if (step.parameters.insecure === true) {
          requireThat(state.fields.nonproduction?.status === 'verified' && state.fields.nonproduction.value === true &&
            event.tlsConsentRef && event.tlsConsentRef !== event.consentRef, 'separate_test_tls_consent_required');
          text(event.tlsConsentRef);
        }
        state.approvals[stepId] = {
          fingerprint: prints[stepId], consentRef: event.consentRef, approvedAt: new Date().toISOString(),
          approvedSequence: state.sequence + 1,
          ...(event.forceConsentRef ? { forceConsentRef: event.forceConsentRef } : {}),
          ...(event.tlsConsentRef ? { tlsConsentRef: event.tlsConsentRef } : {}),
        };
      }
      state.review = null;
      break;
    }
    case 'pause': {
      keys(event, ['type', 'expectedSequence', 'source', 'reason', 'evidenceRef']);
      requireThat(['user', 'scheduler', 'failure', 'unknown'].includes(event.source), 'invalid_pause_source');
      state.paused = true;
      state.pause = { sequence: state.sequence + 1, source: event.source,
        reason: text(event.reason), evidenceRef: text(event.evidenceRef) };
      state.review = null;
      break;
    }
    case 'resume': {
      keys(event, ['type', 'expectedSequence', 'pauseSequence', 'digest', 'consentRef']);
      requireThat(state.paused && event.pauseSequence === (state.pause?.sequence ?? null), 'original_pause_required');
      requireThat(event.digest === (state.plan ? planDigest(state) : null), 'stale_plan');
      if (state.plan) requireThat(same(state.plan.fingerprints, fingerprints(state)), 'plan_requires_revision');
      text(event.consentRef);
      state.pauseHistory ||= [];
      state.pauseHistory.push({ ...(state.pause || { source: 'unknown' }),
        resumedAt: new Date().toISOString(), consentRef: event.consentRef });
      state.paused = false;
      delete state.pause;
      state.review = null;
      break;
    }
    case 'revoke':
      keys(event, ['type', 'expectedSequence']);
      state.approvals = {};
      state.paused = true;
      state.pause = { sequence: state.sequence + 1, source: 'user', reason: 'authorization-revoked',
        evidenceRef: 'explicit-revocation' };
      state.review = null;
      break;
    case 'reserve': {
      keys(event, ['type', 'expectedSequence', 'stepId', 'digest', 'preview']);
      requireThat(!attemptPending(state.attempts[event.stepId]), 'outcome_pending_readback');
      const checked = checkStep(state, event.stepId, event.digest, event.preview);
      const step = stepById(state, event.stepId);
      if (state.attempts[event.stepId]) {
        state.history ||= [];
        state.history.push({ ...state.attempts[event.stepId], stepId: event.stepId });
      }
      state.attempts[event.stepId] = {
        fingerprint: checked.fingerprint, status: 'submitting',
        effect: checked.effect, previewDigest: checked.previewDigest,
        reservedAt: new Date().toISOString(),
        reservedSequence: state.sequence + 1, capability: step.capability,
        targets: structuredClone(step.targets),
        ...(step.capability === 'host.deregister' && step.targets.length === 1
          ? { targetId: step.targets[0] } : {}),
        context: context(state), binding: structuredClone(state.binding),
        environmentUrl: state.fields.environmentUrl.value,
        ...(state.executionContext ? { executionContext: structuredClone(state.executionContext) } : {}),
      };
      break;
    }
    case 'receipt': {
      keys(event, ['type', 'expectedSequence', 'stepId', 'taskId', 'resourceId']);
      const attempt = state.attempts[event.stepId];
      requireThat(attempt && ['submitting', 'submitted', 'unknown'].includes(attempt.status), 'submission_required');
      requireThat(event.taskId || event.resourceId, 'receipt_required');
      for (const key of ['taskId', 'resourceId']) {
        if (!event[key]) continue;
        requireThat(!attempt[key] || attempt[key] === event[key], 'original_receipt_required');
        attempt[key] = id(event[key]);
      }
      attempt.receivedAt = new Date().toISOString();
      attempt.status = 'submitted';
      break;
    }
    case 'observe': {
      keys(event, ['type', 'expectedSequence', 'stepId', 'status', 'evidenceRef']);
      const attempt = state.attempts[event.stepId];
      requireThat(attempt && !['verified', 'failed'].includes(attempt.status), 'pending_submission_required');
      requireThat(attempt.context === context(state), 'original_context_required');
      requireThat(['submitted', 'verified', 'failed', 'unknown'].includes(event.status), 'invalid_observation');
      if (!['submitted', 'unknown'].includes(event.status)) {
        requireThat(attempt.taskId || attempt.resourceId, 'receipt_required');
      }
      attempt.evidenceRef = text(event.evidenceRef);
      attempt.status = event.status;
      attempt.observedAt = new Date().toISOString();
      attempt.observedSequence = state.sequence + 1;
      break;
    }
    default: throw new Error('unknown_event');
  }
  state.sequence++;
  state.updatedAt = new Date().toISOString();
  return state;
}

function view(state) {
  const advice = recommendation(state);
  const purpose = state.interaction.purpose?.value || 'beginner';
  const presales = purpose === 'presales';
  const beginner = purpose === 'beginner';
  const legacyOrder = presales ? FIELD_ORDER : beginner
    ? ['goal', 'environmentUrl', 'hostIds', 'provider', 'regionId']
    : ['goal', 'environmentUrl', 'hostIds', 'provider', 'regionId'];
  const order = presales ? legacyOrder : ['product', ...legacyOrder];
  const missing = order.filter(key => state.fields[key]?.status !== 'verified' &&
    !(key === 'priority' && (advice.blocked?.includes('allowedStorageModes') ||
      (advice.mode && !state.fields.priority))));
  const extra = Object.keys(state.fields).filter(key => !order.includes(key) && state.fields[key].status !== 'verified');
  const outstanding = [...missing, ...extra];
  const conflicts = outstanding.filter(key => state.fields[key]?.status === 'conflict');
  const questions = presales ? advice.clarifications.map(row => row.field)
    : [...new Set([...conflicts, ...outstanding.filter(key => !state.fields[key])])];
  const mode = state.interaction.collection.value;
  const prints = fingerprints(state);
  const next = nextPlanStep(state, prints);
  return {
    ...state,
    outstanding,
    needsValidation: outstanding.filter(key => state.fields[key]?.status === 'provided'),
    nextQuestions: mode === 'progressive' ? questions.slice(0, 1)
      : mode === 'grouped' ? questions.slice(0, 3) : questions,
    recommendation: advice,
    planDigest: state.plan ? planDigest(state) : null,
    steps: (state.plan?.steps || []).map(step => ({
      ...step, fingerprint: prints[step.id],
      approved: state.approvals[step.id]?.fingerprint === prints[step.id],
      outcome: !state.attempts[step.id] ? 'not-submitted'
        : state.attempts[step.id].fingerprint === prints[step.id] ? state.attempts[step.id].status
          : `previous-revision-${state.attempts[step.id].status}`,
    })),
    nextAction: state.paused ? 'wait-for-authorization' : 'collect-or-review',
  };
}

function guidanceStage(capability = '', hasPlan = false) {
  return capability.startsWith('host.') ? 'operations'
    : capability.startsWith('agent.') || capability.startsWith('source.') ? 'source'
      : capability.startsWith('license.') ? 'license'
        : /^(cloud-account|object|gateway)\./.test(capability) ? 'target'
          : hasPlan ? 'configuration' : 'onboarding';
}

function guidanceBoundary(state, capability = '') {
  if (!state.pluginExecution) return { status: 'legacy-unbound' };
  return checkExecutionBinding(state.pluginExecution, {
    stage: guidanceStage(capability, !!state.plan), session: state.id,
  });
}

function migrateExecutionBinding(state, binding) {
  requireThat(state?.schema === 1 && !state.pluginExecution, 'execution_binding_already_set');
  requireThat(!Object.values(state.attempts || {}).some(attempt => PENDING_STATUSES.has(attempt.status)),
    'pending_execution_binding_migration');
  requireThat(checkExecutionBinding(binding).status === 'verified', 'execution_binding_unverified');
  const next = structuredClone(state);
  const checked = checkExecutionBinding(binding);
  requireThat(checked.status === 'verified', 'execution_binding_unverified');
  next.pluginExecution = { release: binding.release, digest: binding.digest,
    plugin: binding.plugin, guidanceEntry: binding.guidanceEntry,
    guidanceDigest: checked.guidanceDigest };
  return next;
}

function summary(state) {
  const prints = fingerprints(state);
  const planSteps = state.plan?.steps || [];
  const steps = planSteps.map(step => {
    const attempt = state.attempts[step.id];
    return {
      id: step.id, capability: step.capability,
      outcome: !attempt ? 'not-submitted' : attempt.fingerprint === prints[step.id]
        ? attempt.status : `previous-revision-${attempt.status}`,
    };
  });
  const outstanding = Object.entries(state.attempts).filter(([, row]) => attemptPending(row));
  // Include attempts outside the current plan: a changed plan is not readback.
  const receipts = outstanding.slice(0, 32).map(([stepId, row]) => ({
    stepId, status: row.status,
    ...Object.fromEntries(['taskId', 'resourceId', 'reservedAt', 'receivedAt', 'observedAt']
      .filter(key => row[key] !== undefined).map(key => [key, row[key]])),
  }));
  const next = nextPlanStep(state, prints);
  const nextOutcome = next ? steps.find(row => row.id === next.id)?.outcome : null;
  const nextAttempt = next ? state.attempts[next.id] : null;
  const allVerified = !!state.plan && steps.every(step => step.outcome === 'verified');
  return {
    schema: state.schema, id: state.id, sequence: state.sequence,
    pluginExecution: guidanceBoundary(state, next?.capability),
    lastStateUpdateAt: state.updatedAt || null,
    paused: state.paused, pauseSequence: state.pause?.sequence ?? null,
    planRevision: state.plan?.revision ?? null,
    planDigest: state.plan ? planDigest(state) : null,
    fields: Object.fromEntries(Object.entries(state.fields).map(([key, row]) => [key, row.status])),
    steps, pending: receipts, pendingCount: outstanding.length,
    pendingTruncated: outstanding.length > receipts.length,
    historicalAttemptCount: (state.history || []).length,
    nextStepId: state.paused ? null : next?.id || null,
    nextAction: state.paused ? 'wait-for-authorization'
      : nextOutcome === 'failed' && !retryAfterObservation(state, next.id, nextAttempt)
        ? 'investigate-failure'
        : allVerified && !outstanding.length && !next ? 'plan-complete' : 'collect-or-review',
    executionAuthorized: false,
  };
}

function privateParent(directory, create = true) {
  const parsed = path.parse(directory);
  let current = parsed.root;
  for (const part of directory.slice(parsed.root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    try {
      requireThat(fs.lstatSync(current).isDirectory() && !fs.lstatSync(current).isSymbolicLink(), 'unsafe_state_path');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      requireThat(create, 'state_parent_missing');
      fs.mkdirSync(current, { mode: 0o700 });
      restrictWindows(current, { directory: true });
    }
  }
}
function readState(file) {
  requireThat(path.isAbsolute(file), 'absolute_state_path_required');
  privateParent(path.dirname(file), false);
  const stat = fs.lstatSync(file);
  requireThat(stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1 && stat.size <= 1024 * 1024, 'unsafe_state_file');
  if (process.platform === 'win32') restrictWindows(file);
  if (process.platform !== 'win32') requireThat((stat.mode & 0o077) === 0, 'private_state_required');
  const state = JSON.parse(fs.readFileSync(file, 'utf8'));
  requireThat(state.schema === 1 && Number.isSafeInteger(state.sequence), 'invalid_session');
  safe(state);
  return state;
}
function store(file, event, initialize = false) {
  requireThat(path.isAbsolute(file), 'absolute_state_path_required');
  privateParent(path.dirname(file));
  const lock = `${file}.lock`;
  // Cross-process callers may observe the lock for only the duration of the
  // winner's fsync/rename. Wait briefly for that operation, then let the
  // sequence check reject stale contenders. Never remove a lock we did not
  // acquire, and keep the wait bounded so crashed writers remain visible.
  let fd;
  const deadline = Date.now() + 2000;
  while (fd === undefined) {
    try {
      fd = fs.openSync(lock, 'wx', 0o600);
    } catch (error) {
      if (error.code !== 'EEXIST' || Date.now() >= deadline) throw error;
      const wait = new Int32Array(new SharedArrayBuffer(4));
      Atomics.wait(wait, 0, 0, 5);
    }
  }
  const temp = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    if (initialize) {
      try {
        fs.lstatSync(file);
        throw new Error('session_exists');
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
    const state = initialize ? createSession(require('./product-context').selectedContext())
      : transition(readState(file), event);
    if (initialize) {
      const binding = installedExecutionBinding();
      if (binding) state.pluginExecution = binding;
    }
    safe(state);
    const serialized = JSON.stringify(state, null, 2) + '\n';
    requireThat(Buffer.byteLength(serialized) <= 1024 * 1024, 'oversize_session');
    const tmp = fs.openSync(temp, 'wx', 0o600);
    try {
      restrictWindows(temp);
      fs.writeFileSync(tmp, serialized);
      fs.fsyncSync(tmp);
    } finally { fs.closeSync(tmp); }
    fs.renameSync(temp, file);
    return view(state);
  } finally {
    fs.closeSync(fd);
    if (fs.existsSync(temp)) fs.unlinkSync(temp);
    fs.unlinkSync(lock);
  }
}
if (require.main === module) {
  try {
    const [command, requested] = process.argv.slice(2);
    const file = requested || (command === 'init'
      ? path.join(configHome(), 'sessions', `${crypto.randomUUID()}.json`) : null);
    requireThat(file && path.isAbsolute(file), 'absolute_state_path_required');
    let result;
    if (command === 'init') result = { file, ...store(file, null, true) };
    else if (command === 'show' || command === 'summary') {
      privateParent(path.dirname(file), false);
      const state = readState(file);
      result = command === 'summary' ? summary(state) : view(state);
    } else {
      const buffer = fs.readFileSync(0);
      requireThat(buffer.length <= 1024 * 1024, 'oversize_input');
      const event = JSON.parse(buffer.toString('utf8'));
      if (command === 'target-plan') {
        safe(event);
        const state = readState(file);
        requireThat(state.executionContext?.id && event.contextId === state.executionContext.id,
          'target_context_mismatch');
        result = targetPlan(event);
      } else if (command === 'apply') result = store(file, event);
      else if (command === 'migrate-binding') {
        const state = readState(file);
        safe(event);
        result = store(file, { type: 'bind-execution', expectedSequence: state.sequence,
          binding: event.binding });
      }
      else if (command === 'check') result = checkStep(readState(file), event.stepId, event.digest, event.preview);
      else throw new Error('unknown_command');
    }
    console.log(JSON.stringify(result));
  } catch (_) {
    console.error('Workflow state operation refused; verify schema, private path, sequence, evidence and authorization. No input values were displayed.');
    process.exitCode = 1;
  }
}
module.exports = { createSession, transition, view, summary, checkStep, resolvedPreview, digest, readState, store,
  installedExecutionBinding, checkExecutionBinding, guidanceBoundary, migrateExecutionBinding };
