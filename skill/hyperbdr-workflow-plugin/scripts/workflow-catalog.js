'use strict';

// Descriptions are routing candidates, not claims about an installed CLI.
const CAPABILITIES = Object.fromEntries([
  ['environment.verify', 'cli', 'discovery', 'config get followed by authenticated host list'],
  ['source.inventory', 'cli', 'discovery', 'host list'],
  ['account.inventory', 'cli', 'discovery', 'cloud-account list'],
  ['resource.discovery', 'cli', 'discovery', 'cloud-resource fetch'],
  ['object.inventory', 'cli', 'discovery', 'oss list'],
  ['gateway.inventory', 'cli', 'discovery', 'cloud-sync-gateway list'],
  ['boot.read', 'cli', 'discovery', 'boot-config get'],
  ['license.inventory', 'cli', 'discovery', 'license list'],
  ['site.discovery', 'cli', 'discovery', 'production-site --help'],
  ['proxy.discovery', 'cli', 'discovery', 'sync-proxy --help'],
  ['proxy.install', 'helper', 'remote-installation', 'scripts/sync-proxy-ssh.js install'],
  ['account.create', 'cli', 'configuration', 'cloud-account create'],
  ['account.delete', 'cli', 'destructive', 'cloud-account delete'],
  ['object.register', 'cli', 'configuration', 'oss create'],
  ['object.create', 'cli', 'new-resource', 'oss create --bucket-mode new'],
  ['object.delete', 'cli', 'destructive', 'oss delete'],
  ['gateway.create', 'cli', 'configuration', 'cloud-sync-gateway create'],
  ['gateway.delete', 'cli', 'destructive', 'cloud-sync-gateway delete'],
  ['site.create', 'cli', 'configuration', 'production-site create'],
  ['site.delete', 'cli', 'destructive', 'production-site delete'],
  ['proxy.delete', 'cli', 'destructive', 'sync-proxy delete'],
  ['boot.apply', 'cli', 'configuration', 'boot-config apply'],
  ['source.register', 'cli', 'registration', 'host register'],
  ['agent.guidance', 'cli', 'discovery', 'agent install'],
  ['agent.linux', 'helper', 'agent', 'skills/hyperbdr-workflow/scripts/install-linux-agent-ssh.sh'],
  ['agent.windows', 'helper', 'agent', 'skills/hyperbdr-workflow/scripts/install-windows-agent-winrm.ps1'],
  ['agent.uninstall', 'helper', 'agent-removal', 'skills/hyperbdr-workflow/references/source-host.md'],
  ['agent.service-start', 'helper', 'service-start', 'skills/hyperbdr-workflow/references/source-host.md'],
  ['winrm.configure', 'helper', 'remote-access', 'skills/hyperbdr-workflow/scripts/configure-windows-winrm.ps1'],
  ['winrm.control', 'helper', 'remote-control', 'skills/hyperbdr-workflow/scripts/install-windows-agent-winrm.ps1'],
  ['license.activate', 'helper', 'activation', 'skills/hyperbdr-workflow/scripts/activate-license.sh'],
  ['host.sync', 'cli', 'sync', 'host sync'],
  ['host.stop-sync', 'cli', 'sync', 'host stop-sync'],
  ['host.drill', 'cli', 'drill', 'host boot'],
  ['host.takeover', 'cli', 'drill', 'host boot --boot-instance-purpose "take over"'],
  ['host.clean', 'cli', 'destructive', 'host clean'],
  ['host.deregister', 'cli', 'destructive', 'host deregister'],
  ['license.purchase', 'manual', 'purchase', 'User completes the confirmed vendor flow manually'],
  ['license.payment-link', 'cli', 'configuration', 'license payment-link'],
  ['policy.inventory', 'cli', 'discovery', 'policy list'],
  ['policy.schedule', 'unverified', 'policy', 'Legacy placeholder; verify specific policy commands instead'],
  ...['create', 'update', 'bind', 'enable', 'disable'].map(verb =>
    [`policy.${verb}`, 'cli', 'configuration', `policy ${verb}`]),
  ...['unbind', 'delete'].map(verb =>
    [`policy.${verb}`, 'cli', 'destructive', `policy ${verb}`]),
].map(([id, channel, consent, route]) => [id, { channel, consent, route }]));

const GUIDANCE = {
  title: 'HyperBDR RPO & RTO Best Practices',
  url: 'https://docs.oneprocloud.com/product-overview/presales/hyperbdr-rpo-rto-planning-best-practices.html',
  reviewedAt: '2026-12-08',
  scope: 'Business continuity, resource cost and recovery trade-offs; not a provider compatibility certificate.',
};

const RECIPES = {
  object: {
    id: 'cost-first-object',
    preference: 'cost',
    reason: 'Evaluate lower ongoing storage investment against restore-time provisioning and transfer costs.',
    applicability: 'Consider when ongoing cost matters and the workload can tolerate its verified restore path.',
    tradeoffs: ['Lower standby investment may increase recovery-time provisioning and data transfer work.',
      'RPO still depends on change rate, replication throughput and usable recovery points.'],
    prerequisites: ['sourceReady', 'storageReady', 'networkReady', 'quotaReady', 'compatibilityReady'],
    costs: ['Stored data and versions', 'API requests', 'Retrieval and transfer', 'Restore compute and image preparation'],
    limitations: ['No guaranteed savings', 'No guaranteed RTO/RPO', 'An account alone does not prove storage readiness'],
    reference: 'object-storage-onboarding.md',
  },
  block: {
    id: 'recovery-time-first-block',
    preference: 'recovery_time',
    reason: 'Evaluate a ready Block recovery path against its continuing gateway and volume investment.',
    applicability: 'Consider when recovery readiness matters and continuing gateway and volume costs are acceptable.',
    tradeoffs: ['A prepared recovery path consumes ongoing compute, storage and operational capacity.',
      'Faster infrastructure recovery does not prove application readiness or a business RTO.'],
    prerequisites: ['sourceReady', 'storageReady', 'networkReady', 'quotaReady', 'compatibilityReady'],
    costs: ['Gateway compute', 'Block volumes', 'Networking', 'Recovery compute'],
    limitations: ['No guaranteed RTO/RPO', 'Validate images, boot mode and all disk mappings', 'Setup speed is not recovery speed'],
    reference: 'target-cloud.md',
  },
};

const DECISION_FIELDS = ['goal', 'priority', 'storageMode', 'allowedStorageModes',
  'recoveryObjectives', 'budget', 'residency', 'networkConstraints', 'workloadProfile'];
const QUESTIONS = {
  goal: ['What outcome and workload scope should this recommendation address?', 'Different goals need different recovery paths.'],
  priority: ['Which is the binding priority: ongoing cost, recovery time, or the setup deadline?', 'Setup speed and business recovery time are different.'],
  storageMode: ['Which storage choice should be retained after resolving the conflicting requirements?', 'An explicit choice must not be silently replaced.'],
  allowedStorageModes: ['Which storage modes are permitted by the hard constraints?', 'Excluded modes cannot be made feasible by a cost preference.'],
  recoveryObjectives: ['What downtime and data loss are acceptable, and are these hard limits?', 'RTO and RPO can change whether a storage-only solution is suitable.'],
  budget: ['Which cost limit applies, including standby, recovery, transfer and operations?', 'Low standby cost does not establish lowest total cost.'],
  residency: ['Which data locations and recovery regions are permitted?', 'Residency can exclude otherwise compatible targets.'],
  networkConstraints: ['Which connectivity, isolation and exposure constraints must be preserved?', 'A recovery path must fit the permitted network boundary.'],
  workloadProfile: ['Which application dependencies and source compatibility requirements are binding?', 'Host recovery alone may not restore the business service.'],
};

function explain(state, result) {
  const missing = result.missing || [];
  const decisionFields = DECISION_FIELDS.filter(key => state.fields[key] &&
    state.fields[key].status !== 'verified');
  const unresolved = [...new Set([...missing.filter(key => DECISION_FIELDS.includes(key)), ...decisionFields])];
  const clarifications = unresolved.filter(key => !state.fields[key] || state.fields[key].status === 'conflict')
    .map(field => ({ field, question: QUESTIONS[field][0], impact: QUESTIONS[field][1] }));
  const needsValidation = unresolved.filter(key => state.fields[key]?.status === 'provided');
  return {
    ...result, clarifications, needsValidation,
    discoveryNeeded: missing.filter(key => !DECISION_FIELDS.includes(key)),
    basis: DECISION_FIELDS.filter(key => state.fields[key]).map(field => ({
      field, status: state.fields[field].status, origin: state.fields[field].origin,
      evidenceRef: state.fields[field].evidenceRef || null,
    })),
    nextSteps: clarifications.length ? ['Clarify the next decision-changing question before a final recommendation.']
      : needsValidation.length ? ['Validate the supplied decision facts without asking for them again.']
        : result.status === 'blocked' ? ['Explain the failed condition and compare alternatives; ask which constraint, if any, may change.']
          : result.status === 'validated' ? ['Present the bounded configuration proposal only if requested; obtain separate approval before writes.']
            : ['Resolve relevant evidence gaps with supported read-only discovery or clearly label the advice provisional.'],
    validationScope: 'Recorded recipe conditions only; not workload acceptance or a guaranteed service level.',
    executionAuthorized: false, guarantees: false,
  };
}

function recommendation(state) {
  if (state.fields.product?.value === 'hypermotion') {
    return {
      status: 'candidate', product: 'hypermotion', executionAuthorized: false, guarantees: false,
      clarifications: [], needsValidation: [], discoveryNeeded: [],
      reference: 'hypermotion-onboarding.md',
      nextSteps: ['Verify migration source/target and command capabilities in the selected context.',
        'Do not substitute DR Drill, production takeover, failover or DR license capacity for migration cutover.'],
    };
  }
  const verified = key => state.fields[key]?.status === 'verified';
  const value = key => state.fields[key]?.value;
  if (state.fields.storageMode?.status === 'conflict') {
    return explain(state, { status: 'needs-choice', missing: ['storageMode'],
      explicitChoicePreserved: true });
  }
  const explicit = !!state.fields.storageMode && state.fields.storageMode.origin === 'user';
  const conflicts = DECISION_FIELDS.filter(key => state.fields[key]?.status === 'conflict');
  if (conflicts.length) return explain(state, { status: 'needs-choice', missing: conflicts,
    explicitChoicePreserved: explicit });
  const allowed = verified('allowedStorageModes') ? value('allowedStorageModes') : null;
  if (allowed && allowed.length === 0) return explain(state, { status: 'blocked',
    missing: [], blocked: ['allowedStorageModes'], explicitChoicePreserved: explicit,
    reason: 'No storage mode is permitted by the recorded hard constraint.' });
  const preferred = value('priority') === 'cost' ? 'object'
    : value('priority') === 'recovery_time' ? 'block' : null;
  const mode = explicit ? value('storageMode')
    : allowed?.length === 1 ? allowed[0]
      : preferred;
  if (!mode || !RECIPES[mode]) {
    return explain(state, { status: 'needs-choice',
      missing: [...(!state.fields.goal ? ['goal'] : []), 'priority'], explicitChoicePreserved: explicit });
  }
  const recipe = RECIPES[mode];
  const required = ['goal', explicit ? 'storageMode' : allowed?.length === 1 ? 'allowedStorageModes' : 'priority',
    'environmentUrl', 'hostIds', 'provider', 'regionId', ...recipe.prerequisites,
    ...DECISION_FIELDS.filter(key => state.fields[key])];
  const missing = required.filter(key => !verified(key));
  const blocked = recipe.prerequisites.filter(key => verified(key) && value(key) !== true);
  if (allowed && !allowed.includes(mode)) blocked.push('allowedStorageModes');
  const needed = ['boot.apply'];
  if (!verified('accountId')) needed.push('account.create');
  if (!verified('storageId')) needed.push(mode === 'object' ? 'object.register' : 'gateway.create');
  for (const id of needed) {
    const cap = state.capabilities[id];
    if (cap?.status === 'unsupported') blocked.push(id);
    else if (cap?.status !== 'supported') missing.push(`capability:${id}`);
  }
  const evidence = state.guidance.filter(row => row.recipe === recipe.id);
  if (!evidence.length) missing.push('current_guidance_evidence');
  return explain(state, {
    status: blocked.length ? 'blocked' : missing.length ? 'candidate' : 'validated',
    mode, recipe: recipe.id,
    reason: !explicit && allowed?.length === 1 && preferred !== mode
      ? `The permitted storage modes take precedence over optimization preferences. ${recipe.reason}` : recipe.reason,
    explicitChoicePreserved: explicit,
    missing: [...new Set(missing)], blocked,
    applicability: recipe.applicability, tradeoffs: recipe.tradeoffs,
    alternatives: Object.keys(RECIPES).filter(other => other !== mode).map(other => ({
      mode: other, status: allowed && !allowed.includes(other) ? 'excluded' : 'not-assessed',
      reason: allowed && !allowed.includes(other) ? 'Excluded by the recorded hard constraint.'
        : 'Compare only after verifying its own compatibility, readiness, objectives and total cost.',
    })),
    objectiveValidation: 'Not assessed by this catalog; declared RTO/RPO targets are not measured recovery evidence.',
    costs: recipe.costs, limitations: recipe.limitations,
    guidance: GUIDANCE, evidence, reference: recipe.reference, guarantees: false,
  });
}

// Inventories are normalized, credential-free evidence from the pinned context,
// not raw API payloads. This proposes configuration; it never grants consent.
function targetPlan(input) {
  const base = { executionAuthorized: false, steps: [], decisions: {} };
  if (input.intent === 'source-only') return { ...base, status: 'source-only', stopAfter: 'source-readback' };
  if (input.intent !== 'configure' || !['object', 'block'].includes(input.mode) ||
      !input.contextId || !input.hostId) throw new Error('target_plan_scope_required');
  const decide = (kind, capability) => {
    const evidence = input.inventories?.[kind];
    const requested = input.selected?.[kind];
    const hint = input.previous?.contextId === input.contextId ? input.previous[kind] : null;
    if (!evidence || evidence.contextId !== input.contextId ||
        evidence.complete !== true || evidence.status !== 'verified' ||
        !Array.isArray(evidence.candidates)) return { action: 'discover', kind };
    const rows = evidence.candidates;
    if (rows.some(row => !row.id) || new Set(rows.map(row => row.id)).size !== rows.length) {
      throw new Error('invalid_target_candidates');
    }
    const choice = row => {
      if (row.pending === true) return { action: 'reconcile', kind, id: row.id };
      if (row.compatible !== true || row.ready !== true) return { action: 'validate', kind, id: row.id };
      return { action: 'reuse', kind, id: row.id, capability: null };
    };
    if (requested) {
      const row = rows.find(candidate => candidate.id === requested);
      return row ? choice(row) : { action: 'resolve-selected', kind, id: requested };
    }
    if (input.reusePrevious === true && hint) {
      const row = rows.find(candidate => candidate.id === hint);
      return row ? choice(row) : { action: 'resolve-selected', kind, id: hint };
    }
    const compatible = rows.filter(row => row.compatible === true && row.ready === true && row.pending !== true);
    if (compatible.length) return compatible.length === 1
      ? { ...choice(compatible[0]), approvalRequired: true }
      : { action: 'choose', kind, ids: compatible.map(row => row.id) };
    if (rows.some(row => row.pending === true)) return { action: 'reconcile', kind,
      ids: rows.filter(row => row.pending === true).map(row => row.id) };
    if (rows.some(row => row.compatible !== false)) return { action: 'validate', kind,
      ids: rows.filter(row => row.compatible !== false).map(row => row.id) };
    return { action: 'missing', kind, capability, approvalRequired: true };
  };
  base.decisions.account = decide('account', 'account.create');
  base.decisions.storage = decide('storage', input.mode === 'object' ? 'object.register' : 'gateway.create');
  // Cloud bucket presence and platform registration are separate decisions.
  const storage = base.decisions.storage;
  if (storage.action === 'missing' && input.mode === 'object') {
    const bucket = input.bucket;
    if (bucket?.contextId === input.contextId && bucket.status === 'verified' && bucket.exists === true && bucket.id) {
      Object.assign(storage, { action: 'register-existing', id: bucket.id, capability: 'object.register' });
    } else if (bucket?.contextId === input.contextId && bucket.status === 'verified' &&
        bucket.exists === false && input.createNewBucket === true) {
      Object.assign(storage, { action: 'create-new', capability: 'object.create' });
    } else Object.assign(storage, { action: 'resolve-bucket', capability: null });
  }
  const decisions = Object.values(base.decisions);
  const ready = decisions.every(row => ['reuse', 'missing', 'register-existing', 'create-new'].includes(row.action));
  if (ready) {
    base.steps = decisions.map(row => ({ ...row }));
    base.steps.push({ action: 'configure-host', capability: 'boot.apply', hostId: input.hostId,
      regenerate: ['hostId', 'disks', 'diskMappings', 'osArchitectureBootMode', 'capacities',
        'objectMetadata', 'instanceFields', 'ipFields'], approvalRequired: true });
  }
  return { ...base, status: ready ? 'proposal' : 'needs-evidence-or-choice',
    stopAfter: 'configuration-readback',
    recheckBeforeWrite: ['exact-target-details', 'compatibility', 'quota', 'complete-provider-preview'],
    sharedResourceChanges: false };
}

module.exports = { CAPABILITIES, RECIPES, GUIDANCE, DECISION_FIELDS, recommendation, targetPlan };
