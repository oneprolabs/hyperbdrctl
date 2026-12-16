'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const h = require('./linux-agent-reconnect');
const w = require('./workflow-state');
const units = ['hyper-exporter-agent.service', 'egisplus-agent.service'];
const input = () => ({
  target: 'root@203.0.113.20', ip: '203.0.113.20', mac: '00:50:56:00:00:01',
  interface: 'ens160', endpoint: 'https://bdr.example.com:10443',
  origins: ['https://bdr.example.com:10443', 'https://bdr.example.com:30080'],
  filesystems: { '/': '11111111-2222-3333-4444-555555555555' },
  expectedDisks: [{ name: '/dev/sda', size: '32768' }],
  previousHostId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', enableAtBoot: true, insecure: false,
});
const probe = (active = false) => ({
  services: Object.fromEntries(units.map(u => [u, active ? 'active' : 'inactive'])),
  autostart: Object.fromEntries(units.map(u => [u, active ? 'enabled' : 'disabled'])),
  markers: { registered: active ? 'present' : 'absent', protected: 'absent' },
});
function deps(options = {}) {
  const calls = [];
  return {
    calls, env: {},
    async cli(args) {
      calls.push(args);
      const op = args.slice(0, 2).join(' ');
      if (op === 'config get') return { host: input().endpoint, scene: 'dr',
        insecure: false, debug: false, ...options.config };
      if (op === 'host list') return { hosts: options.hosts || [], total: (options.hosts || []).length };
      if (op === 'host detail') return options.detail;
      if (op === 'host snapshots') return options.snapshots || { total: 0, snapshots: [] };
      throw Error('Unexpected CLI call');
    },
    async ssh(i, start) {
      calls.push(['ssh', start]);
      if (start) {
        options.onStart?.();
        if (options.failStart) throw Error('Disconnected');
        return probe(true);
      }
      return options.probe || probe(false);
    },
  };
}
function fixture(t, i = input(), approve = true, temporaryRoot = os.tmpdir()) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(temporaryRoot, 'hyperbdr-reconnect-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const binary = path.join(dir, 'pinned-cli');
  fs.writeFileSync(binary, 'fixture-reviewed-binary');
  let s = w.createSession();
  const apply = e => { s = w.transition(s, { ...e, expectedSequence: s.sequence }); };
  apply({ type: 'field', name: 'environmentUrl', value: i.endpoint, origin: 'discovery',
    status: 'verified', evidenceRef: 'fixture-config-read' });
  apply({ type: 'bind', cliDigest: crypto.createHash('sha256').update(
    fs.readFileSync(binary)).digest('hex'), lockRef: 'fixture-lock' });
  apply({ type: 'capability', id: 'agent.service-start', status: 'supported',
    evidenceRef: 'fixture-helper-review', evidenceDigest: crypto.createHash('sha256').update(
      fs.readFileSync(require.resolve('./linux-agent-reconnect'))).digest('hex') });
  const p = h.preview(i);
  apply({ type: 'propose', steps: [{
    id: 'agent-start', capability: 'agent.service-start', action: 'operate', ...p,
    uses: ['environmentUrl'], dependsOn: [], cost: 'No cloud instance',
    risks: ['Start exact existing Agent services; enable at boot'],
  }], stopAfter: 'Registered only, no configuration or Sync' });
  if (approve) {
    const digest = w.view(s).planDigest;
    apply({ type: 'review', digest });
    apply({ type: 'approve', digest, stepIds: ['agent-start'], consentRef: 'fixture-user-after-disclosure' });
  }
  const session = path.join(dir, 'session.json');
  fs.writeFileSync(session, JSON.stringify(s), { mode: 0o600 });
  return { dir, binary, session };
}
const host = () => ({
  id: 'new-host', ip_address: input().ip, mac_address: input().mac,
  status: 'host_register_done', health_status: 'active', is_doing: false,
  boot_config_id: null, boot_config: {}, snapshots: [], last_snapshots_at: null,
  disks: [{ id: 'new-disk', name: '/dev/sda', size: '32768' }],
});

test('input accepts multiple explicit same-host origins, not foreign endpoints or shell values', () => {
  assert.equal(h.validate(input()).origins.length, 2);
  for (const change of [
    { origins: ['https://other.example.com:30080', input().endpoint] },
    { endpoint: "https://bdr'example.com:10443" },
    { endpoint: 'https://bdr.example.com:10443/path' },
    { target: 'root@203.0.113.21' }, { interface: 'eth0;id' },
    { filesystems: { '/': 'x;id' } }, { passwordEnv: 'SECRET;id' },
    { enableAtBoot: undefined }, { extra: 'unsupported' },
  ]) assert.throws(() => h.validate({ ...input(), ...change }));
});

test('child environment excludes unrelated credentials and keeps workflow pin and SSH agent', () => {
  assert.deepEqual(h.environment({
    PATH: '/bin', HOME: '/home/test', AWS_SECRET_ACCESS_KEY: 'secret',
    SOURCE_PASSWORD: 'private', SSH_AUTH_SOCK: '/tmp/test-agent',
    HYPERBDR_WORKFLOW_CLI_LOCK: '/tmp/lock',
  }), { PATH: '/bin', HOME: '/home/test', SSH_AUTH_SOCK: '/tmp/test-agent',
    HYPERBDR_WORKFLOW_CLI_LOCK: '/tmp/lock' });
});

test('probe parser rejects partial, unexpected and duplicate records', () => {
  const text = 'IDENTITY|match\nENDPOINTS|match\nMARKER|registered|absent\nMARKER|protected|absent\n' +
    units.map(u => `SERVICE|${u}|inactive\nAUTOSTART|${u}|disabled\n`).join('');
  assert.deepEqual(h.parseProbe(text), probe());
  assert.throws(() => h.parseProbe(text + 'sensitive arbitrary output'));
  assert.throws(() => h.parseProbe(text.replace('ENDPOINTS|match\n', '')));
  assert.throws(() => h.parseProbe(text + `SERVICE|${units[0]}|active\n`));
});

test('inspect does no writes and selects the known stopped service pair', async () => {
  const d = deps();
  assert.equal((await h.inspect(input(), d)).route, 'ready-to-start');
  assert.equal(d.calls.some(c => c[0] === 'ssh' && c[1] === true), false);
  assert.deepEqual((await h.inspect(input(), d)).preview, h.preview(input()));
});

test('platform and SSH discovery run concurrently after environment validation', async () => {
  let sshStarted = false;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const d = deps();
  const cli = d.cli;
  d.cli = async args => {
    if (args[0] === 'host') {
      await gate;
      assert.equal(sshStarted, true);
    }
    return cli(args);
  };
  d.ssh = async () => { sshStarted = true; release(); return probe(); };
  assert.equal((await h.inspect(input(), d)).route, 'ready-to-start');
});

test('wrong configured endpoint or TLS mode stops before any SSH or host inventory', async () => {
  for (const config of [{ host: 'https://other.example.com' }, { insecure: true }, { debug: true }]) {
    const d = deps({ config });
    await assert.rejects(h.inspect(input(), d), /configured_environment_mismatch/);
    assert.deepEqual(d.calls, [['config', 'get']]);
  }
});

test('old record, exact new record, conflicts and running stale Agent have different routes', async () => {
  const i = input();
  assert.equal((await h.inspect(i, deps({ hosts: [{ ...host(), id: i.previousHostId }] }))).route,
    'wait-original-deregistration');
  assert.equal((await h.inspect(i, deps({ hosts: [host()], probe: probe(true) }))).route,
    'verify-existing-registration');
  assert.equal((await h.inspect(i, deps({ hosts: [{ ...host(), mac_address: '00:00:00:00:00:00' }] }))).route,
    'blocked');
  assert.equal((await h.inspect(i, deps({ probe: probe(true) }))).route, 'blocked');
  assert.equal((await h.inspect(i, deps({ hosts: [host(), { ...host(), id: 'duplicate' }] }))).route,
    'blocked');
  const partial = probe(); partial.services[units[0]] = 'active';
  assert.equal((await h.inspect(i, deps({ probe: partial }))).route, 'blocked');
});

test('inventory reads every page and rejects duplicates, changing totals and empty gaps', async () => {
  const pages = [{ total: 2, hosts: [{ id: 'a' }] }, { total: 2, hosts: [{ id: 'b' }] }];
  assert.deepEqual(await h.inventory({ cli: async () => pages.shift() }), [{ id: 'a' }, { id: 'b' }]);
  for (const broken of [
    [{ total: 2, hosts: [{ id: 'a' }] }, { total: 2, hosts: [{ id: 'a' }] }],
    [{ total: 2, hosts: [{ id: 'a' }] }, { total: 3, hosts: [{ id: 'b' }] }],
    [{ total: 2, hosts: [] }],
  ]) await assert.rejects(h.inventory({ cli: async () => broken.shift() }));
});

test('start needs real plan approval and matching pinned bytes; unauthorized calls do not start', async t => {
  const f = fixture(t, input(), false);
  const d = deps(); d.env.HYPERBDR_WORKFLOW_CLI = f.binary;
  await assert.rejects(h.start(input(), f.session, 'agent-start', d), /approval_required/);
  fs.writeFileSync(f.binary, 'changed-binary');
  await assert.rejects(h.start(input(), f.session, 'agent-start', d), /pinned_binary_required/);
  assert.equal(d.calls.some(c => c[0] === 'ssh' && c[1] === true), false);
});

test('approved start reserves BEFORE external write and preserves receipt on duplicate refusal', async t => {
  const f = fixture(t);
  const d = deps({ onStart: () => {
    assert.equal(w.readState(f.session).attempts['agent-start'].status, 'submitting');
  } });
  d.env.HYPERBDR_WORKFLOW_CLI = f.binary;
  const result = await h.start(input(), f.session, 'agent-start', d);
  assert.equal(result.status, 'services-started-registration-unverified');
  assert.equal(w.readState(f.session).attempts['agent-start'].resourceId, input().ip);
  await assert.rejects(h.start(input(), f.session, 'agent-start', d));
  assert.equal(d.calls.filter(c => c[0] === 'ssh' && c[1] === true).length, 1);
});

test('linked temporary roots use canonical fixture paths without permitting linked state writes',
  { skip: process.platform === 'win32' }, async t => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-linked-temp-')));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const target = path.join(root, 'target');
    const alias = path.join(root, 'alias');
    fs.mkdirSync(target);
    fs.symlinkSync(target, alias, 'dir');
    const f = fixture(t, input(), true, alias);
    assert.equal(f.dir, fs.realpathSync(f.dir));
    assert.equal(path.dirname(f.dir), target);
    const d = deps(); d.env.HYPERBDR_WORKFLOW_CLI = f.binary;
    const linkedSession = path.join(alias, path.basename(f.dir), 'session.json');
    await assert.rejects(h.start(input(), linkedSession, 'agent-start', d), /unsafe_state_path/);
    assert.equal(d.calls.some(c => c[0] === 'ssh' && c[1] === true), false);
    const result = await h.start(input(), f.session, 'agent-start', d);
    assert.equal(result.status, 'services-started-registration-unverified');
    assert.equal(d.calls.filter(c => c[0] === 'ssh' && c[1] === true).length, 1);
  });

test('timeout after reservation remains readback-only, with no automatic replay', async t => {
  const f = fixture(t);
  const d = deps({ failStart: true }); d.env.HYPERBDR_WORKFLOW_CLI = f.binary;
  assert.equal((await h.start(input(), f.session, 'agent-start', d)).status, 'unknown-readback-only');
  assert.equal(w.readState(f.session).attempts['agent-start'].status, 'submitting');
  await assert.rejects(h.start(input(), f.session, 'agent-start', d));
  assert.equal(d.calls.filter(c => c[0] === 'ssh' && c[1] === true).length, 1);
});

test('changed preview and newly appeared registration block a start', async t => {
  const f = fixture(t);
  const d = deps(); d.env.HYPERBDR_WORKFLOW_CLI = f.binary;
  await assert.rejects(h.start({ ...input(), enableAtBoot: false }, f.session, 'agent-start', d),
    /preview_changed/);
  const registered = deps({ hosts: [host()] });
  registered.env.HYPERBDR_WORKFLOW_CLI = f.binary;
  await assert.rejects(h.start(input(), f.session, 'agent-start', registered), /preflight_blocked/);
});

test('reordering origin, mount and disk sets cannot create a new completed effect', async t => {
  const i = input();
  i.filesystems['/home'] = '22222222-3333-4444-5555-666666666666';
  i.expectedDisks.push({ name: '/dev/sdb', size: '5120' });
  const reordered = { ...i, origins: [...i.origins].reverse(),
    filesystems: Object.fromEntries(Object.entries(i.filesystems).reverse()),
    expectedDisks: [...i.expectedDisks].reverse() };
  assert.deepEqual(h.preview(i), h.preview(reordered));
  const f = fixture(t, i);
  const d = deps(); d.env.HYPERBDR_WORKFLOW_CLI = f.binary;
  await h.start(i, f.session, 'agent-start', d);
  const s = w.readState(f.session);
  w.store(f.session, { type: 'observe', expectedSequence: s.sequence, stepId: 'agent-start',
    status: 'verified', evidenceRef: 'fixture-independent-readback' });
  await assert.rejects(h.start(reordered, f.session, 'agent-start', d));
  assert.equal(d.calls.filter(c => c[0] === 'ssh' && c[1] === true).length, 1);
});

test('verify requires exact newly registered idle host and independently empty configuration/snapshots', async () => {
  const d = deps({ hosts: [host()], probe: probe(true), detail: host() });
  const r = await h.verify(input(), d);
  assert.equal(r.verified, true);
  assert.equal(r.diskMappingVerified, true);
  assert.equal(r.hostId, 'new-host');
  assert.equal(d.calls.some(c => c[0] === 'ssh' && c[1] === true), false);
  for (const change of [
    { is_doing: true }, { health_status: 'offline' }, { status: 'sync_doing' },
    { boot_config_id: 'unexpected-config' }, { boot_config: { id: 'unexpected' } },
    { disks: [] }, { disks: [{ id: 'wrong-disk', name: '/dev/sdb', size: '32768' }] },
    { disks: [{ id: 'wrong-size', name: '/dev/sda', size: '1024' }] },
    { snapshots: [{ id: 'old-snapshot' }] },
  ]) await assert.rejects(h.verify(input(), deps({
    hosts: [host()], probe: probe(true), detail: { ...host(), ...change },
  })));
  await assert.rejects(h.verify(input(), deps({ hosts: [host()], probe: probe(true), detail: host(),
    snapshots: { total: 1, snapshots: [{ id: 'snapshot' }] } })), /not_registered_only/);
});

test('verify distinguishes pending discovery, unhealthy services and protected markers', async () => {
  assert.equal((await h.verify(input(), deps())).verified, false);
  const p = probe(true); p.markers.protected = 'present';
  await assert.rejects(h.verify(input(), deps({ hosts: [host()], probe: p, detail: host() })),
    /agent_final_state_mismatch/);
});

test('read-only probe script contains no service mutations; start guards precede write boundary', () => {
  const read = h.remoteScript(input());
  assert.equal(/systemctl (start|enable|restart|stop)/.test(read), false);
  const start = h.remoteScript(input(), true);
  assert.ok(start.indexOf('WRITE_BOUNDARY') > start.indexOf('test "$origins"'));
  assert.ok(start.indexOf('WRITE_BOUNDARY') < start.indexOf('systemctl enable'));
  assert.ok(start.indexOf(`systemctl start ${units[0]}`) < start.indexOf(`systemctl start ${units[1]}`));
  assert.equal(h.remoteScript({ ...input(), enableAtBoot: false }, true).includes('systemctl enable'), false);
  assert.equal(spawnSync('bash', ['-n'], { input: start }).status, 0);
});

function shellFixture(t, i, origins = i.origins, initial = 'inactive', marker = false) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-remote-script-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'mac'), i.mac + '\n');
  fs.writeFileSync(path.join(dir, 'config'), JSON.stringify({ urls: origins }));
  fs.writeFileSync(path.join(dir, 'active'), initial);
  fs.writeFileSync(path.join(dir, 'enabled'), 'disabled');
  if (marker) fs.writeFileSync(path.join(dir, 'registered'), '');
  const prefix = `systemctl() {
case "$1" in
is-active) cat '${dir}/active'; echo; test "$(cat '${dir}/active')" = active;;
is-enabled) cat '${dir}/enabled'; echo; test "$(cat '${dir}/enabled')" = enabled;;
enable) echo enable >> '${dir}/writes'; printf enabled > '${dir}/enabled';;
start) echo "start $2" >> '${dir}/writes'; printf active > '${dir}/active';;
*) return 1;;
esac
}
ip() { printf '2: ens160 inet ${i.ip}/20 scope global ens160\\n'; }
findmnt() { printf '%s\\n' '${i.filesystems['/']}'; }
`;
  return {
    dir,
    run(start) {
      const script = h.remoteScript(i, start)
        .replace('/sys/class/net/ens160/address', dir + '/mac')
        .replaceAll('/usr/local/hyper_exporter/.setup_done', dir + '/config')
        .replaceAll('/var/lib/egisplus-agent/', dir + '/');
      return spawnSync('bash', ['-s'], { input: prefix + script, encoding: 'utf8' });
    },
  };
}

test('actual remote shell accepts same-target dual ports and starts pair in order', {
  skip: process.platform === 'win32',
}, t => {
  const f = shellFixture(t, input());
  assert.equal(f.run(false).status, 0);
  assert.equal(fs.existsSync(path.join(f.dir, 'writes')), false);
  const r = f.run(true);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readFileSync(path.join(f.dir, 'writes'), 'utf8').trim().split('\n'),
    ['enable', `start ${units[0]}`, `start ${units[1]}`]);
  assert.equal(h.parseProbe(r.stdout).services[units[0]], 'active');
});

test('actual remote shell rejects endpoint mismatch, stale markers and active service before writing', {
  skip: process.platform === 'win32',
}, t => {
  for (const f of [
    shellFixture(t, input(), ['https://bdr.example.com:104430']),
    shellFixture(t, input(), input().origins, 'inactive', true),
    shellFixture(t, input(), input().origins, 'active'),
  ]) {
    assert.notEqual(f.run(true).status, 0);
    assert.equal(fs.existsSync(path.join(f.dir, 'writes')), false);
  }
});

test('actual remote shell leaves boot setting disabled when start-only was selected', {
  skip: process.platform === 'win32',
}, t => {
  const f = shellFixture(t, { ...input(), enableAtBoot: false });
  const r = f.run(true);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(h.parseProbe(r.stdout).autostart[units[0]], 'disabled');
  assert.equal(fs.readFileSync(path.join(f.dir, 'writes'), 'utf8').includes('enable'), false);
});

test('actual SSH child receives strict host-key checking and only selected password', {
  skip: process.platform === 'win32',
}, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-ssh-fixture-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const record = path.join(dir, 'record.json');
  const text = 'IDENTITY|match\nENDPOINTS|match\nMARKER|registered|absent\nMARKER|protected|absent\n' +
    units.map(u => `SERVICE|${u}|inactive\nAUTOSTART|${u}|disabled\n`).join('');
  const child = `#!${process.execPath}
const fs=require('node:fs');
let script='';process.stdin.on('data',b=>script+=b);process.stdin.on('end',()=>{
fs.writeFileSync(${JSON.stringify(record)},JSON.stringify({args:process.argv.slice(2),
password:process.env.SSHPASS,unrelated:process.env.UNRELATED_SECRET,script}));
process.stdout.write(${JSON.stringify(text)});});
`;
  fs.writeFileSync(path.join(dir, 'sshpass'), child, { mode: 0o700 });
  const d = h.dependencies({ PATH: dir, SOURCE_PASSWORD: 'fixture-private-password',
    UNRELATED_SECRET: 'must-not-pass' });
  await d.ssh({ ...input(), passwordEnv: 'SOURCE_PASSWORD' }, false);
  const r = JSON.parse(fs.readFileSync(record));
  assert.ok(r.args.includes('StrictHostKeyChecking=yes'));
  assert.ok(r.args.includes('PubkeyAuthentication=no'));
  assert.equal(r.password, 'fixture-private-password');
  assert.equal(r.unrelated, undefined);
  assert.equal(r.args.join(' ').includes(r.password), false);
  assert.equal(r.script.includes(r.password), false);
  fs.writeFileSync(path.join(dir, 'sshpass'),
    `#!${process.execPath}\nprocess.stdin.resume();process.stdin.on('end',()=>process.stdout.write('invalid probe'));`,
    { mode: 0o700 });
  await assert.rejects(d.ssh({ ...input(), passwordEnv: 'SOURCE_PASSWORD' }, false),
    /ssh_probe_invalid/);
});
