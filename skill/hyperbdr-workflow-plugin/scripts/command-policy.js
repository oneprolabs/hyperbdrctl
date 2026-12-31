'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { normalizeUrl } = require('./connection-settings');
const { restrictWindows } = require('./windows-permissions');

const READS = {
  config: ['get', 'check'], host: ['list', 'detail', 'snapshots', 'wait'],
  'cloud-account': ['list', 'detail', 'wait', 'fetch-block-resources', 'fetch-oss-resources'],
  'cloud-resource': ['fetch', 'catalog'],
  oss: ['list', 'detail', 'wait', 'catalog', 'buckets'],
  'cloud-sync-gateway': ['list', 'detail', 'wait', 'resources', 'subnet-config'],
  'transition-host': ['list', 'detail', 'wait'],
  'boot-config': ['get', 'fetch-block-resources', 'fetch-oss-resources'],
  'production-site': ['list', 'detail', 'vm-list'], 'sync-proxy': ['list', 'install'],
  agent: ['install'], license: ['list', 'reg-code'],
  policy: ['list', 'detail', 'hosts', 'eligible-hosts', 'check', 'preview', 'export'],
};
const WRITES = {
  'host sync': 'host.sync', 'host stop-sync': 'host.stop-sync',
  'host register': 'source.register', 'host boot': 'host.drill',
  'host clean': 'host.clean', 'host deregister': 'host.deregister',
  'cloud-account create': 'account.create', 'cloud-account delete': 'account.delete',
  'cloud-sync-gateway create': 'gateway.create', 'cloud-sync-gateway delete': 'gateway.delete',
  'boot-config apply': 'boot.apply', 'production-site create': 'site.create',
  'production-site delete': 'site.delete',
  'sync-proxy delete': 'proxy.delete',
  'license activate': 'license.activate', 'oss delete': 'object.delete',
  'license payment-link': 'license.payment-link',
  ...Object.fromEntries(['create', 'update', 'bind', 'unbind', 'enable', 'disable', 'delete']
    .map(verb => [`policy ${verb}`, `policy.${verb}`])),
};
const PREVIEWS = new Set(['cloud-account create', 'cloud-sync-gateway create',
  'boot-config apply', 'production-site create', 'oss create']);
const BOOT_PURPOSES = new Map([['drill', 'host.drill'], ['take over', 'host.takeover']]);
const BOOT_CAPABILITY_PURPOSES = Object.fromEntries(
  [...BOOT_PURPOSES].map(([purpose, capability]) => [capability, purpose]));
const SECRET_FLAG = /^--(?:.*password|.*secret|.*token|access-key-id|auth-key|auth-cert|api-key|ddty|ssh-pass)$/i;
const PRIVATE_FIELD = /password|secret|token|(?:access|api|private).?key|^access[_-]?id$|auth.?key|auth.?cert|cookie|ddty|activation.?code|^(?:ak|sk)$/i;
const VALUE_GLOBALS = new Set(['--lang', '--output', '-o']);
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
function need(condition) {
  if (!condition) throw new Error('Command does not match a supported execution policy');
}
function flagValues(args, name) {
  const values = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === name) values.push(args[i + 1]);
    else if (args[i].startsWith(name + '=')) values.push(args[i].slice(name.length + 1));
  }
  return values;
}
function enabled(args, name) {
  const values = args.filter(arg => arg === name || arg.startsWith(name + '='));
  need(values.length <= 1);
  if (!values.length) return false;
  need([name, name + '=true', name + '=false'].includes(values[0]));
  return values[0] !== name + '=false';
}
function bootCapability(args) {
  const cliValues = flagValues(args, '--boot-instance-purpose');
  need(cliValues.every(value => BOOT_PURPOSES.has(value)));
  const cliPurposes = [...new Set(cliValues)];
  need(cliPurposes.length <= 1);
  const files = flagValues(args, '--file');
  need(files.length <= 1);
  let filePurpose = null;
  if (files.length) {
    const body = JSON.parse(readInput(files[0]).toString('utf8'));
    need(body && typeof body === 'object' && !Array.isArray(body));
    need(Array.isArray(body.batch_boot) && body.batch_boot.length > 0);
    const purposes = body.batch_boot.map(row => {
      need(row && typeof row === 'object' && !Array.isArray(row));
      need(Object.hasOwn(row, 'boot_instance_purpose'));
      const purpose = row.boot_instance_purpose;
      need(BOOT_PURPOSES.has(purpose));
      return purpose;
    });
    const unique = [...new Set(purposes)];
    need(unique.length === 1);
    filePurpose = unique[0];
  }
  if (cliPurposes.length && filePurpose && cliPurposes[0] !== filePurpose) need(false);
  const purpose = cliPurposes[0] || filePurpose;
  need(purpose);
  return BOOT_PURPOSES.get(purpose);
}
function commandPolicy(args) {
  need(Array.isArray(args) && args.every(arg => typeof arg === 'string' && !arg.includes('\0')));
  // Match the CLI's global output/language options, not arbitrary option values.
  const words = [];
  for (let i = 0; i < args.length; i++) {
    const flag = args[i].split('=', 1)[0];
    if (VALUE_GLOBALS.has(flag)) {
      if (!args[i].includes('=')) { need(i + 1 < args.length); i++; }
    } else if (!['--vertical', '-G', '--debug', '--version'].includes(args[i])) words.push(args[i]);
  }
  if (words[0] === 'help' || words.includes('--help') || words.includes('-h') ||
      args.includes('--version') || !words.length) return { kind: 'read', route: 'help' };
  const [group, verb] = words;
  const route = `${group} ${verb}`;
  if (group === 'config' && verb === 'set' || group === 'login') return { kind: 'local', route };
  if (READS[group]?.includes(verb)) return { kind: 'read', route };
  if (group === 'host' && verb === 'boot-config' && words[2] === 'get') {
    return { kind: 'read', route: 'host boot-config get' };
  }
  let capability = WRITES[route];
  if (route === 'oss create') {
    const modes = flagValues(args, '--bucket-mode');
    need(modes.length <= 1 && (!modes.length || ['new', 'existing'].includes(modes[0])));
    capability = modes[0] === 'new' ? 'object.create' : 'object.register';
  }
  if (route === 'host boot') capability = bootCapability(args);
  need(capability);
  if (['policy create', 'policy update'].includes(route) && enabled(args, '--dry-run')) {
    return { kind: 'read', route };
  }
  if (PREVIEWS.has(route) && enabled(args, '--preview-request')) return { kind: 'read', route };
  return { kind: 'write', route, capability, force: enabled(args, '--force') };
}
function describeInvocation(args) {
  const policy = commandPolicy(args);
  need(policy.kind === 'write');
  const bootPurpose = BOOT_CAPABILITY_PURPOSES[policy.capability];
  if (bootPurpose) {
    need(flagValues(args, '--boot-instance-purpose').every(value => value === bootPurpose));
  }
  const displayArgs = [];
  for (let i = 0; i < args.length; i++) {
    const flag = args[i].split('=', 1)[0];
    if (SECRET_FLAG.test(flag)) {
      if (args[i].includes('=')) displayArgs.push(`${flag}=<private>`);
      else { need(i + 1 < args.length); displayArgs.push(flag, '<private>'); i++; }
    } else {
      need(flag !== '--body');
      displayArgs.push(args[i]);
    }
  }
  const inputs = [];
  for (const flag of ['--file', '--ddty-file']) {
    const files = flagValues(args, flag);
    need(files.length <= 1);
    if (files.length) {
      const bytes = readInput(files[0]);
      let force = false;
      const publicValue = item => {
        if (Array.isArray(item)) return item.map(publicValue);
        if (item && typeof item === 'object') return Object.fromEntries(Object.entries(item)
          .filter(([key]) => !PRIVATE_FIELD.test(key)).map(([key, child]) => {
            if (bootPurpose && key === 'boot_instance_purpose') need(child === bootPurpose);
            if (key.toLowerCase() === 'force') {
              need(typeof child === 'boolean');
              force ||= child;
            }
            return [key, publicValue(child)];
          }));
        if (typeof item === 'string' && /sl_agent_|Bearer\s|https?:\/\/[^/\s]*@|[?&](?:signature|token|key|credential|x-amz-|x-obs-)/i.test(item)) {
          return '<private>';
        }
        return item;
      };
      let publicBody = flag === '--ddty-file' ? '<private>' : publicValue(JSON.parse(bytes.toString('utf8')));
      // Account/site bodies can contain serialized provider metadata and arbitrary
      // credential field names. Never expose their bodies through plan inspection.
      if (['account.create', 'site.create'].includes(policy.capability)) publicBody = '<private>';
      inputs.push({ flag, file: files[0], sha256: sha(bytes), force, publicBody });
    }
  }
  // This binds exact bytes without persisting credential-bearing argv.
  return { route: policy.route, argvDigest: sha(JSON.stringify(args)), displayArgs, inputs,
    force: policy.force || inputs.some(input => input.force) };
}
function assertTargets(step, args, invocation) {
  const route = invocation.route;
  let ids = [];
  const files = invocation.inputs.filter(input => input.flag === '--file');
  if (route.startsWith('host ') && files.length) {
    const body = files[0].publicBody;
    if (route === 'host deregister') ids = body.ids;
    else {
      const key = { 'host sync': 'batch_sync', 'host boot': 'batch_boot',
        'host clean': 'batch_delete_instances' }[route];
      need(key && Array.isArray(body[key]));
      ids = body[key].map(item => item.migration_id);
    }
  } else {
    const flags = route === 'host register' ? ['--vm-id', '--vm-ids'] : ['--id', '--ids'];
    ids = flags.flatMap(flag => flagValues(args, flag).flatMap(value => value?.split(',').map(id => id.trim()) || []));
  }
  const scoped = route.startsWith('host ') || (route.startsWith('policy ') && route !== 'policy create') || ['cloud-account delete', 'oss delete',
    'cloud-sync-gateway delete', 'production-site delete', 'sync-proxy delete'].includes(route);
  if (scoped || ids.length) need(Array.isArray(ids) && ids.length > 0 &&
    ids.every(id => typeof id === 'string') &&
    JSON.stringify([...new Set(ids)].sort()) === JSON.stringify([...new Set(step.targets)].sort()));
}
function assertParameters(step) {
  const invocation = step.invocation;
  if (!invocation) return;
  const args = invocation.displayArgs;
  if (invocation.route.startsWith('policy ')) {
    const scenes = flagValues(args, '--scene');
    need(scenes.length === 1 && ['dr', 'migration'].includes(scenes[0]) &&
      step.parameters.scene === scenes[0]);
    if (invocation.route === 'policy create') {
      const names = flagValues(args, '--name');
      need(names.length === 1 && step.parameters.name === names[0] &&
        step.targets.length === 1 && step.targets[0] === names[0]);
    } else assertTargets(step, args, invocation);
    if (['policy bind', 'policy unbind'].includes(invocation.route)) {
      const hosts = flagValues(args, '--host-ids');
      need(hosts.length === 1 && hosts[0].split(',').every(id => id.trim()) &&
        Array.isArray(step.parameters.hostIds) && step.parameters.hostIds.length > 0 &&
        JSON.stringify(hosts[0].split(',').map(id => id.trim()).sort()) ===
        JSON.stringify([...new Set(step.parameters.hostIds)].sort()));
    }
  }
  const bodies = invocation.inputs.filter(input => input.flag === '--file').map(input => input.publicBody);
  for (const [name, expected] of Object.entries(step.parameters)) {
    const flag = '--' + name.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase());
    let actual = flagValues(args, flag);
    if (typeof expected === 'boolean' && args.some(arg => arg === flag || arg.startsWith(flag + '='))) {
      actual = [enabled(args, flag)];
    }
    if (invocation.route === 'host boot' && ['snapshotId', 'bootInstancePurpose'].includes(name)) {
      const key = name === 'snapshotId' ? 'snapshot_id' : 'boot_instance_purpose';
      actual = actual.concat(bodies.flatMap(body => (body.batch_boot || []).map(row => row[key]))
        .filter(value => value !== undefined));
      if (key === 'boot_instance_purpose') need(actual.length > 0);
    }
    if (invocation.route.startsWith('policy ') && name === 'hostIds') continue;
    if (invocation.route.startsWith('policy ') && Array.isArray(expected)) {
      need(JSON.stringify(actual) === JSON.stringify(expected));
      continue;
    }
    if (actual.length && !actual.includes('<private>')) {
      need(actual.every(value => String(value) === String(expected)));
    }
  }
}
function readInput(file) {
  need(typeof file === 'string' && path.isAbsolute(file));
  let current = path.parse(file).root;
  for (const part of file.slice(current.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    need(!fs.lstatSync(current).isSymbolicLink());
  }
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
  try {
    const stat = fs.fstatSync(fd);
    need(stat.isFile() && stat.nlink === 1 && stat.size <= 8 * 1024 * 1024);
    if (process.platform === 'win32') restrictWindows(file);
    else need((stat.mode & 0o077) === 0);
    return fs.readFileSync(fd);
  } finally { fs.closeSync(fd); }
}
function assertEnvironment(state, cliDigest, env) {
  need(state.binding?.cliDigest === cliDigest &&
    state.binding.lockRef === env.HYPERBDR_WORKFLOW_CLI_LOCK);
  need(state.fields.environmentUrl?.status === 'verified' &&
    normalizeUrl(env.HYPERBDR_HOST) === normalizeUrl(state.fields.environmentUrl.value));
  need(state.fields.product?.status === 'verified' &&
    ['hyperbdr', 'hypermotion'].includes(state.fields.product.value));
  const product = state.fields.product.value;
  need((env.HYPERBDR_SCENE || 'dr') === (product === 'hypermotion' ? 'migration' : 'dr'));
  if (state.executionContext) {
    need(env.HYPERBDR_WORKFLOW_CONTEXT === state.executionContext.contextFile);
  }
}

module.exports = { commandPolicy, describeInvocation, assertEnvironment, assertTargets, assertParameters,
  flagValues, SECRET_FLAG, readInput };
