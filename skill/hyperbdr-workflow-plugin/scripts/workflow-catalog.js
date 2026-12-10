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
  ['account.create', 'cli', 'configuration', 'cloud-account create'],
  ['object.register', 'cli', 'configuration', 'oss create'],
  ['gateway.create', 'cli', 'configuration', 'cloud-sync-gateway create'],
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
  ['host.drill', 'cli', 'drill', 'host boot'],
  ['host.clean', 'cli', 'destructive', 'host clean'],
  ['host.deregister', 'cli', 'destructive', 'host deregister'],
  ['license.purchase', 'manual', 'purchase', 'User completes the confirmed vendor flow manually'],
  ['policy.schedule', 'unverified', 'policy', 'No verified scheduling implementation'],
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
    prerequisites: ['sourceReady', 'storageReady', 'networkReady', 'quotaReady', 'compatibilityReady'],
    costs: ['Stored data and versions', 'API requests', 'Retrieval and transfer', 'Restore compute and image preparation'],
    limitations: ['No guaranteed savings', 'No guaranteed RTO/RPO', 'An account alone does not prove storage readiness'],
    reference: 'object-storage-onboarding.md',
  },
  block: {
    id: 'recovery-time-first-block',
    preference: 'recovery_time',
    reason: 'Evaluate a ready Block recovery path against its continuing gateway and volume investment.',
    prerequisites: ['sourceReady', 'storageReady', 'networkReady', 'quotaReady', 'compatibilityReady'],
    costs: ['Gateway compute', 'Block volumes', 'Networking', 'Recovery compute'],
    limitations: ['No guaranteed RTO/RPO', 'Validate images, boot mode and all disk mappings', 'Setup speed is not recovery speed'],
    reference: 'target-cloud.md',
  },
};

function recommendation(state) {
  const verified = key => state.fields[key]?.status === 'verified';
  const value = key => state.fields[key]?.value;
  if (state.fields.storageMode?.status === 'conflict') {
    return { status: 'needs-choice', missing: ['storageMode_conflict'], explicitChoicePreserved: true, guarantees: false };
  }
  const explicit = !!state.fields.storageMode && state.fields.storageMode.origin === 'user';
  const mode = explicit ? value('storageMode')
    : value('priority') === 'cost' ? 'object'
      : value('priority') === 'recovery_time' ? 'block' : null;
  if (!mode || !RECIPES[mode]) {
    return { status: 'needs-choice', missing: ['priority_or_storageMode'], guarantees: false };
  }
  const recipe = RECIPES[mode];
  const required = [explicit ? 'storageMode' : 'priority', 'environmentUrl', 'hostIds', 'provider', 'regionId', ...recipe.prerequisites];
  const missing = required.filter(key => !verified(key));
  const blocked = recipe.prerequisites.filter(key => verified(key) && value(key) !== true);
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
  return {
    status: blocked.length ? 'blocked' : missing.length ? 'candidate' : 'validated',
    mode, recipe: recipe.id, reason: recipe.reason, explicitChoicePreserved: explicit,
    missing, blocked, costs: recipe.costs, limitations: recipe.limitations,
    guidance: GUIDANCE, evidence, reference: recipe.reference, guarantees: false,
  };
}

module.exports = { CAPABILITIES, RECIPES, GUIDANCE, recommendation };
