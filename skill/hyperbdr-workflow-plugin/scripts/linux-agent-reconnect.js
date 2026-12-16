'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { isIP } = require('node:net');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const state = require('./workflow-state');
const exec = promisify(execFile);
const root = path.resolve(__dirname, '..');
const units = ['hyper-exporter-agent.service', 'egisplus-agent.service'];
const fail = code => { throw new Error(code); };
const need = (value, code) => { if (!value) fail(code); };

function validate(input) {
  const keys = ['target', 'ip', 'mac', 'interface', 'endpoint', 'origins', 'filesystems',
    'previousHostId', 'passwordEnv', 'enableAtBoot', 'insecure', 'expectedDisks'];
  need(input && typeof input === 'object' && !Array.isArray(input), 'invalid_input');
  need(Object.keys(input).every(k => keys.includes(k)), 'unknown_input_field');
  need(isIP(input.ip) === 4, 'ipv4_required');
  need(typeof input.target === 'string' &&
    /^[a-zA-Z_][a-zA-Z0-9_.-]*@[\d.]+$/.test(input.target) &&
    input.target.split('@')[1] === input.ip, 'target_identity_mismatch');
  need(/^[a-f0-9]{2}(:[a-f0-9]{2}){5}$/.test(input.mac || ''), 'invalid_mac');
  need(/^[a-zA-Z0-9_.-]{1,32}$/.test(input.interface || ''), 'invalid_interface');
  const origin = value => {
    need(typeof value === 'string', 'invalid_origin');
    const u = new URL(value);
    need(u.protocol === 'https:' && /^[a-zA-Z0-9.-]+$/.test(u.hostname) &&
      value === u.origin && !u.username && !u.password,
      'https_origin_required');
    return u;
  };
  const endpoint = origin(input.endpoint);
  need(Array.isArray(input.origins) && input.origins.length > 0 && input.origins.length <= 8,
    'origins_required');
  need(new Set(input.origins).size === input.origins.length &&
    input.origins.includes(input.endpoint), 'invalid_origins');
  need(input.origins.every(x => origin(x).hostname === endpoint.hostname), 'foreign_origin');
  need(input.filesystems && Object.keys(input.filesystems).includes('/') &&
    Object.keys(input.filesystems).length <= 64, 'filesystems_required');
  for (const [mount, uuid] of Object.entries(input.filesystems)) {
    need(/^\/[a-zA-Z0-9_./-]*$/.test(mount) &&
      /^[a-fA-F0-9-]{8,64}$/.test(uuid), 'invalid_filesystem');
  }
  need(Array.isArray(input.expectedDisks) && input.expectedDisks.length > 0 &&
    input.expectedDisks.length <= 64 &&
    input.expectedDisks.every(d => d && Object.keys(d).sort().join(',') === 'name,size' &&
      typeof d.name === 'string' && /^\/dev\/[a-zA-Z0-9_./-]+$/.test(d.name) &&
      typeof d.size === 'string' && /^[1-9][0-9]{0,17}$/.test(d.size)) &&
    new Set(input.expectedDisks.map(d => d.name)).size === input.expectedDisks.length,
  'expected_disk_manifest_required');
  need(/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(input.previousHostId || ''),
    'previous_host_id_required');
  need(input.passwordEnv === undefined || /^[A-Z_][A-Z0-9_]*$/.test(input.passwordEnv),
    'invalid_password_env');
  need(typeof input.enableAtBoot === 'boolean' && typeof input.insecure === 'boolean',
    'autostart_tls_choices_required');
  return input;
}

function environment(source = process.env) {
  const env = {};
  for (const key of ['PATH', 'HOME', 'LANG', 'LC_ALL', 'TMPDIR',
    'SSH_AUTH_SOCK', 'HYPERBDR_WORKFLOW_CLI', 'HYPERBDR_WORKFLOW_CONFIG_HOME',
    'HYPERBDR_WORKFLOW_CONTEXT_ROOT', 'HYPERBDR_WORKFLOW_CONTEXT', 'HYPERBDR_WORKFLOW_SESSION',
    'HYPERBDR_WORKFLOW_CLI_LOCK', 'HYPERBDR_WORKFLOW_CLI_APPROVAL']) {
    if (source[key]) env[key] = source[key];
  }
  return env;
}

// All interpolated data passes validate(); credentials never enter this script.
function remoteScript(input, start = false) {
  const guards = Object.entries(input.filesystems).map(([mount, uuid]) =>
    `test "$(findmnt -n -o UUID --target '${mount}')" = '${uuid}'`).join('\n');
  return `set -eu
test "$(cat /sys/class/net/${input.interface}/address)" = '${input.mac}'
ip -4 -o addr show dev '${input.interface}' | awk '{split($4,a,"/"); print a[1]}' | grep -Fxq '${input.ip}'
${guards}
printf 'IDENTITY|match\\n'
test -r /usr/local/hyper_exporter/.setup_done
origins=$(grep -Eo 'https?://[^/[:space:]"<>]+' /usr/local/hyper_exporter/.setup_done | tr -d "'" | sort -u)
expected=$(printf '%s\\n' ${input.origins.map(x => `'${x}'`).join(' ')} | sort -u)
test "$origins" = "$expected"
printf 'ENDPOINTS|match\\n'
for m in registered protected; do
 if test -e "/var/lib/egisplus-agent/$m"; then v=present; else v=absent; fi
 printf 'MARKER|%s|%s\\n' "$m" "$v"
done
${start ? `test ! -e /var/lib/egisplus-agent/registered
test ! -e /var/lib/egisplus-agent/protected
for u in ${units.join(' ')}; do
 test "$(systemctl is-active "$u" || true)" = inactive
 test "$(systemctl is-enabled "$u" || true)" = disabled
done
printf 'WRITE_BOUNDARY|reached\\n'
${input.enableAtBoot ? `systemctl enable ${units.join(' ')} >/dev/null 2>&1` : ''}
systemctl start ${units[0]}
systemctl start ${units[1]}` : ''}
for u in ${units.join(' ')}; do
 printf 'SERVICE|%s|' "$u"; systemctl is-active "$u" || true
 printf 'AUTOSTART|%s|' "$u"; systemctl is-enabled "$u" || true
done
`;
}

function parseProbe(text) {
  const result = { services: {}, autostart: {}, markers: {} };
  const lines = text.trim().split('\n');
  need(lines.includes('IDENTITY|match') && lines.includes('ENDPOINTS|match'), 'identity_probe_failed');
  for (const line of lines) {
    const [kind, key, value] = line.split('|');
    if (kind === 'SERVICE' || kind === 'AUTOSTART') {
      need(units.includes(key) && value && line.split('|').length === 3, 'invalid_service_probe');
      const group = kind === 'SERVICE' ? result.services : result.autostart;
      need(!Object.hasOwn(group, key), 'duplicate_service_probe');
      group[key] = value;
    } else if (kind === 'MARKER') {
      need(['registered', 'protected'].includes(key) && ['present', 'absent'].includes(value),
        'invalid_marker_probe');
      need(!Object.hasOwn(result.markers, key), 'duplicate_marker_probe');
      result.markers[key] = value;
    } else need(['IDENTITY|match', 'ENDPOINTS|match', 'WRITE_BOUNDARY|reached'].includes(line),
      'unexpected_probe_output');
  }
  need(units.every(u => result.services[u] && result.autostart[u]) &&
    result.markers.registered && result.markers.protected, 'incomplete_probe');
  return result;
}

function dependencies(source = process.env) {
  const env = environment(source);
  async function invoke(file, args, options = {}) {
    try {
      return (await exec(file, args, { env, timeout: 30000, maxBuffer: 8 * 1024 * 1024,
        ...options })).stdout;
    } catch { fail('external_result_unconfirmed'); }
  }
  return {
    env,
    async cli(args) {
      const raw = await invoke(path.join(root, 'skills/hyperbdr-workflow/scripts/hyperbdrctl'),
        [...args, '-o', 'json']);
      let body;
      try { body = JSON.parse(raw); } catch { fail('invalid_cli_response'); }
      if (args[0] === 'config' && args[1] === 'get') return body;
      need(body.code === '00000000', 'cli_read_failed');
      return body.data;
    },
    async ssh(input, start) {
      const args = ['-T', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=10',
        '-o', 'NumberOfPasswordPrompts=1'];
      let command = 'ssh';
      const sshEnv = environment(source);
      if (input.passwordEnv) {
        const password = source[input.passwordEnv];
        need(password && !/[\r\n\0]/.test(password), 'private_password_missing');
        sshEnv.SSHPASS = password;
        args.push('-o', 'PreferredAuthentications=password', '-o', 'PubkeyAuthentication=no');
        command = 'sshpass';
        args.unshift('-e', 'ssh');
      } else args.push('-o', 'BatchMode=yes');
      args.push('--', input.target, input.target.startsWith('root@') ? 'bash -s' : 'sudo -n bash -s');
      // execFile has no stdin option; write only validated script via the pipe.
      return new Promise((resolve, reject) => {
        const child = execFile(command, args, { env: sshEnv, timeout: 60000,
          maxBuffer: 1024 * 1024 }, (error, stdout) => {
          if (error) reject(new Error('ssh_result_unconfirmed'));
          else {
            try { resolve(parseProbe(stdout)); }
            catch { reject(new Error('ssh_probe_invalid')); }
          }
        });
        child.stdin.on('error', () => {});
        child.stdin.end(remoteScript(input, start));
      });
    },
  };
}

async function inventory(deps) {
  const rows = [];
  let total;
  for (let page = 1; page <= 100; page++) {
    const d = await deps.cli(['host', 'list', '--page', String(page), '--page-size', '100']);
    need(Array.isArray(d.hosts) && Number.isInteger(d.total) && d.total >= 0, 'invalid_inventory');
    if (total === undefined) total = d.total;
    need(total === d.total, 'inventory_changed');
    rows.push(...d.hosts);
    need(rows.every(h => typeof h.id === 'string' && h.id.length > 0) &&
      new Set(rows.map(h => h.id)).size === rows.length && rows.length <= total,
      'inconsistent_inventory');
    if (rows.length === total) return rows;
    need(d.hosts.length > 0, 'incomplete_inventory');
  }
  fail('inventory_limit');
}

function preview(input) {
  return { targets: [input.ip], parameters: {
    target: input.target, endpoint: input.endpoint, origins: [...input.origins].sort(),
    mac: input.mac, interface: input.interface,
    filesystems: Object.entries(input.filesystems).sort(([a], [b]) => a.localeCompare(b))
      .map(([mount, uuid]) => ({ mount, uuid })),
    expectedDisks: [...input.expectedDisks].sort((a, b) => a.name.localeCompare(b.name)),
    previousHostId: input.previousHostId, services: units,
    enableAtBoot: input.enableAtBoot, insecure: input.insecure,
    install: false, configure: false, sync: false,
  } };
}

async function inspect(input, deps) {
  validate(input);
  const cfg = await deps.cli(['config', 'get']);
  need(cfg.host === input.endpoint && cfg.scene === 'dr' && !cfg.debug &&
    cfg.insecure === input.insecure, 'configured_environment_mismatch');
  // Platform discovery and one bounded SSH probe are independent read-only work.
  const [hosts, probe] = await Promise.all([inventory(deps), deps.ssh(input, false)]);
  const old = hosts.find(h => h.id === input.previousHostId);
  const matches = hosts.filter(h => h.ip_address === input.ip || h.mac_address === input.mac);
  let route = 'blocked';
  if (old) route = 'wait-original-deregistration';
  else if (matches.length === 1 && matches[0].ip_address === input.ip &&
    matches[0].mac_address === input.mac) route = 'verify-existing-registration';
  else if (matches.length === 0 && probe.markers.registered === 'absent' &&
    probe.markers.protected === 'absent' &&
    units.every(u => probe.services[u] === 'inactive' && probe.autostart[u] === 'disabled')) {
    route = 'ready-to-start';
  }
  return { route, probe, hostId: matches.length === 1 ? matches[0].id : null,
    preview: preview(input) };
}

async function start(input, session, stepId, deps) {
  validate(input);
  let s = state.readState(session);
  need(s.plan?.steps.find(x => x.id === stepId)?.capability === 'agent.service-start',
    'wrong_step_capability');
  need(s.capabilities['agent.service-start']?.evidenceDigest ===
    require('node:crypto').createHash('sha256').update(fs.readFileSync(__filename)).digest('hex'),
  'helper_review_digest_mismatch');
  need(s.fields.environmentUrl?.value === input.endpoint, 'session_endpoint_mismatch');
  const binary = deps.env.HYPERBDR_WORKFLOW_CLI;
  need(binary && path.isAbsolute(binary) &&
    require('node:crypto').createHash('sha256').update(fs.readFileSync(binary)).digest('hex') ===
    s.binding?.cliDigest, 'pinned_binary_required');
  need((await inspect(input, deps)).route === 'ready-to-start', 'start_preflight_blocked');
  s = state.readState(session);
  const digest = s.plan.fingerprints[stepId];
  const p = preview(input);
  state.checkStep(s, stepId, digest, p);
  const event = value => state.store(session, { ...value,
    expectedSequence: state.readState(session).sequence });
  event({ type: 'reserve', stepId, digest, preview: p });
  // A failed SSH call may have crossed the write boundary. Never auto-replay.
  try {
    const probe = await deps.ssh(input, true);
    need(units.every(u => probe.services[u] === 'active' &&
      (!input.enableAtBoot || probe.autostart[u] === 'enabled')), 'services_not_verified');
    event({ type: 'receipt', stepId, resourceId: input.ip });
    return { status: 'services-started-registration-unverified', probe, noReplay: true };
  } catch {
    return { status: 'unknown-readback-only', noReplay: true };
  }
}

async function verify(input, deps) {
  const result = await inspect(input, deps);
  if (result.route !== 'verify-existing-registration') return { verified: false, route: result.route };
  need(units.every(u => result.probe.services[u] === 'active' &&
    (!input.enableAtBoot || result.probe.autostart[u] === 'enabled')) &&
    result.probe.markers.registered === 'present' &&
    result.probe.markers.protected === 'absent', 'agent_final_state_mismatch');
  const [host, snapshots] = await Promise.all([
    deps.cli(['host', 'detail', '--id', result.hostId]),
    deps.cli(['host', 'snapshots', '--id', result.hostId]),
  ]);
  need(host.id === result.hostId && host.ip_address === input.ip && host.mac_address === input.mac &&
    host.status === 'host_register_done' && host.health_status === 'active' && host.is_doing === false,
  'host_final_state_mismatch');
  need(!host.boot_config_id && host.boot_config && Object.keys(host.boot_config).length === 0 &&
    Array.isArray(host.snapshots) && host.snapshots.length === 0 && !host.last_snapshots_at &&
    snapshots.total === 0 && Array.isArray(snapshots.snapshots) && snapshots.snapshots.length === 0,
  'not_registered_only');
  need(Array.isArray(host.disks) && host.disks.length > 0 &&
    new Set(host.disks.map(d => d.id)).size === host.disks.length &&
    host.disks.every(d => typeof d.id === 'string' && d.id.length > 0), 'disk_inventory_missing');
  const manifest = disks => disks.map(d => [d.name, String(d.size)])
    .sort((a, b) => a[0].localeCompare(b[0]));
  need(JSON.stringify(manifest(host.disks)) === JSON.stringify(manifest(input.expectedDisks)),
    'disk_manifest_mismatch');
  return { verified: true, hostId: host.id, status: host.status,
    diskIds: host.disks.map(d => d.id), diskMappingVerified: true,
    noBootConfig: true, snapshots: 0 };
}

async function main() {
  need(process.platform !== 'win32', 'linux_controller_required');
  const [mode, inputFile, session, stepId] = process.argv.slice(2);
  need(['inspect', 'start', 'verify'].includes(mode) && inputFile &&
    (mode === 'start' ? session && stepId && process.argv.length === 6 : process.argv.length === 4),
  'usage_inspect_start_verify');
  const st = fs.lstatSync(inputFile);
  need(st.isFile() && !st.isSymbolicLink() && !(st.mode & 0o077) &&
    st.uid === process.getuid(), 'private_input_required');
  const input = validate(JSON.parse(fs.readFileSync(inputFile, 'utf8')));
  const deps = dependencies();
  const result = mode === 'start' ? await start(input, session, stepId, deps)
    : await (mode === 'inspect' ? inspect : verify)(input, deps);
  console.log(JSON.stringify(result));
  if (result.status === 'unknown-readback-only') process.exitCode = 2;
}

if (require.main === module) main().catch(error => {
  const code = /^[a-z_]{1,80}$/.test(error.message) ? error.message : 'operation_stopped';
  console.error(JSON.stringify({ code, next: 'Inspect original state read-only; do not replay.' }));
  process.exitCode = 2;
});
module.exports = { validate, environment, remoteScript, parseProbe, inventory, preview,
  inspect, start, verify, dependencies };
