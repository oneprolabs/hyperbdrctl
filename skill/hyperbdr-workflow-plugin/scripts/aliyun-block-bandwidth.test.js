'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { plan, verifyPreview, verifySaved, main } = require('./aliyun-block-bandwidth');

function fixture() {
  const host = { data: { id: 'host', boot_config_id: 'config', disks: [
    { id: 'boot', is_boot_disk: true, is_protected: true },
    { id: 'data', is_boot_disk: false, is_protected: true },
  ] } };
  const gateway = { data: { storage: {
    uuid: 'gateway', cloud_account_uuid: 'account', type: 'HyperGate', cloud_type: 'aliyun_bs',
    status: 'available', online: 1, name: 'Gateway',
    metadata: { region_id: 'region', flavor_id: 'gateway-2c4g', flavor_name: 'Gateway 2C4G' },
    storage_pools: [{ uuid: 'ssd-pool', name: 'cloud_ssd', status: 'available' }],
  } } };
  const metadata = {
    cloud_type: 'aliyun_bs', cloud_account_id: 'account', storage_id: 'gateway', storage_name: 'Gateway',
    region_id: 'region', zone_id: 'zone', flavor_id: 'recovery-2c2g', flavor_name: 'Recovery 2C2G',
    flavor_vcpus: '2', flavor_ram: '2', flavors: 'recovery-2c2g',
    flavor_id_storage: 'gateway-2c4g', flavor_name_storage: 'Gateway 2C4G',
    volume_type_id: 'cloud_ssd', default_volume_type_id: 'cloud_ssd', default_volume_type_name: 'cloud_ssd',
    default_pool_id: 'ssd-pool', default_pool_name: 'cloud_ssd',
    network_id: 'vpc', subnet_id: 'subnet', security_group_id: 'sg',
    nics: [
      { index: 0, network_id: 'vpc', subnet_id: 'subnet', security_groups: [{ id: 'sg' }],
        fixed_ip: '10.0.0.10', bandwidth_size: '' },
      { index: 1, network_id: 'secondary-vpc', subnet_id: 'secondary-subnet', bandwidth_size: 10 },
    ],
    disk_volume_mapper: ['boot', 'data'].map((id, index) => ({
      disk_id: id, index, is_boot_disk: !index, volume_type_id: 'cloud_ssd',
      volume_type_display_name: 'Standard SSD', pool_id: 'ssd-pool', pool_name: 'cloud_ssd',
    })),
    repair_host_mapper: { enable_dhcp_mode: '1', os_version: 'auto_check' },
  };
  const saved = { data: { boot_configs: [{ id: 'config', migration_id: 'host', metadata }] } };
  return { host, gateway, saved, metadata };
}

test('prepares both bandwidth fields without losing disk labels or secondary NIC settings', () => {
  const { saved, host, gateway, metadata } = fixture();
  const before = structuredClone(saved);
  const p = plan(saved, host, gateway, '50');
  assert.equal(p.noOp, false);
  assert.equal(p.input.bandwidth_size, 50);
  assert.equal(p.input.nics[0].bandwidth_size, 50);
  assert.deepEqual(p.input.nics[1], metadata.nics[1]);
  assert.deepEqual(p.input.disk_volume_mapper, metadata.disk_volume_mapper);
  assert.deepEqual(saved, before);
  p.input.nics[0].fixed_ip = 'changed';
  assert.deepEqual(saved, before);
});

test('requires the exact minimal preview patch and correct current registration', () => {
  const { saved, host, gateway } = fixture();
  const p = plan(saved, host, gateway, 50);
  const preview = { batch_update: [{ id: 'config', migration_id: 'host', metadata: p.patch }] };
  assert.equal(verifyPreview(preview, saved, host, gateway, 50).valid, true);
  preview.batch_update[0].metadata.repair_host_mapper = {};
  assert.ok(verifyPreview(preview, saved, host, gateway, 50).errors.includes('unexpected_bandwidth_patch'));
  delete preview.batch_update[0].metadata.repair_host_mapper;
  preview.batch_update[0].metadata.nics[1].bandwidth_size = 50;
  assert.equal(verifyPreview(preview, saved, host, gateway, 50).valid, false);
  preview.batch_update[0].id = 'stale-config';
  assert.throws(() => verifyPreview(preview, saved, host, gateway, 50));
});

test('readback accepts only the observed top-level numeric-to-string normalization', () => {
  const { saved, host, gateway } = fixture();
  const p = plan(saved, host, gateway, 50);
  const after = structuredClone(saved);
  after.data.boot_configs[0].metadata = structuredClone(p.expected);
  assert.equal(verifySaved(after, saved, host, gateway, 50).valid, true);
  after.data.boot_configs[0].metadata.bandwidth_size = '50';
  assert.equal(verifySaved(after, saved, host, gateway, 50).valid, true);
  for (const mutate of [
    m => { m.nics[0].bandwidth_size = '50'; },
    m => { m.bandwidth_size = '050'; },
    m => { m.repair_host_mapper.enable_dhcp_mode = '0'; },
    m => { m.nics[1].subnet_id = 'changed'; },
    m => { delete m.disk_volume_mapper[0].volume_type_display_name; },
    m => { m.extra_backend_field = true; },
  ]) {
    const changed = structuredClone(after);
    mutate(changed.data.boot_configs[0].metadata);
    assert.equal(verifySaved(changed, saved, host, gateway, 50).valid, false);
  }
});

test('already configured bandwidth is a no-op, including backend-normalized top-level string', () => {
  const { saved, host, gateway, metadata } = fixture();
  metadata.bandwidth_size = '50';
  metadata.nics[0].bandwidth_size = 50;
  assert.equal(plan(saved, host, gateway, 50).noOp, true);
  assert.deepEqual(plan(saved, host, gateway, 50).patch, {});
});

test('rejects invalid bandwidth and incomplete or stale baseline evidence', () => {
  const { saved, host, gateway } = fixture();
  for (const value of [undefined, null, true, 0, -1, 0.5, '50Mbps', '050', '5e1', Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => plan(saved, host, gateway, value));
  }
  const otherHost = structuredClone(host);
  otherHost.data.id = 'other-host';
  assert.throws(() => plan(saved, otherHost, gateway, 50));
  gateway.data.storage.storage_pools = [];
  assert.throws(() => plan(saved, host, gateway, 50));
});

test('does not guess the primary NIC when multiple NIC indices are missing, duplicated or reordered', () => {
  for (const indexes of [[1, 0], [0, 0], [undefined, 1], [0, undefined]]) {
    const { saved, host, gateway, metadata } = fixture();
    metadata.nics.forEach((nic, index) => { nic.index = indexes[index]; });
    assert.throws(() => plan(saved, host, gateway, 50));
  }
});

test('CLI prepares a private file, refuses overwrite, and verifies without dispatch', () => {
  const { saved, host, gateway } = fixture();
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aliyun-bandwidth-')));
  try {
    const files = [saved, host, gateway].map((value, index) => {
      const file = path.join(dir, `${index}.json`);
      fs.writeFileSync(file, JSON.stringify(value), { mode: 0o600 });
      return file;
    });
    const output = path.join(dir, 'metadata.json');
    const args = ['prepare', ...files, '--mbps', '50', '--output', output];
    const result = main(args);
    assert.equal(result.noOp, false);
    assert.equal(result.inputFile, output);
    if (process.platform !== 'win32') assert.equal(fs.statSync(output).mode & 0o777, 0o600);
    assert.throws(() => main(args));
    const preview = { batch_update: [{
      id: 'config', migration_id: 'host', metadata: plan(saved, host, gateway, 50).patch,
    }] };
    const previewFile = path.join(dir, 'preview.json');
    fs.writeFileSync(previewFile, JSON.stringify(preview), { mode: 0o600 });
    assert.equal(main(['preview', previewFile, ...files, '--mbps', '50']).valid, true);
    const after = structuredClone(saved);
    after.data.boot_configs[0].metadata = plan(saved, host, gateway, 50).expected;
    after.data.boot_configs[0].metadata.bandwidth_size = '50';
    const afterFile = path.join(dir, 'after.json');
    fs.writeFileSync(afterFile, JSON.stringify(after), { mode: 0o600 });
    assert.equal(main(['verify', afterFile, ...files, '--mbps', '50']).valid, true);
    const noOpOutput = path.join(dir, 'no-op.json');
    assert.equal(main(['prepare', afterFile, ...files.slice(1), '--mbps', '50',
      '--output', noOpOutput]).noOp, true);
    assert.equal(fs.existsSync(noOpOutput), false);
    const bad = path.join(dir, 'bad.json');
    fs.writeFileSync(bad, '{"secret":"never-print-this-test-secret"}', { mode: 0o600 });
    const rejected = spawnSync(process.execPath, [
      path.join(__dirname, 'aliyun-block-bandwidth.js'), 'prepare', bad, ...files.slice(1),
      '--mbps', '50', '--output', path.join(dir, 'rejected.json'),
    ], { encoding: 'utf8', timeout: 30000 });
    assert.equal(rejected.status, 1);
    assert.ok(!rejected.stdout.includes('never-print-this-test-secret'));
    assert.ok(!rejected.stderr.includes('never-print-this-test-secret'));
    assert.equal(fs.existsSync(path.join(dir, 'rejected.json')), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
