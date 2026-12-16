'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { validateMetadata, extract, inspect } = require('./validate-huawei-object-boot-config');

function fixture() {
  const host = { id: 'source-current', os_type: 'Linux', boot_mode: 'bios', os_bit: 'x86_64',
    disks: [{ id: 'boot-current', is_protected: true, is_boot_disk: true },
      { id: 'data-current', is_protected: true, is_boot_disk: false },
      { id: 'excluded', is_protected: false, is_boot_disk: false }] };
  const metadata = {
    cloud_type: 'huawei_obs', storage_type: 'objectstorage',
    cloud_account_id: 'huawei-account', storage_id: 'obs-storage', region_id: 'region-example',
    zone_id: 'recovery-zone', flavor_id: 'recovery-sku', flavors: 'id-recovery-sku',
    flavor_name: 'Recovery', flavor_vcpus: '2', flavor_ram: '4', max_nic_num: '2',
    boot_loader_flavor_id: 'loader-sku', boot_loader_flavor_name: 'Loader',
    os_type: 'Linux', dest_boot_mode: 'bios', arch: 'x86_64', bandwidth_size: '',
    multi_nic_mode: '0', cloud_account_use_public: '0',
    scheduler_hints_tenancy: 'shared', scheduler_hints_tenancy_name: 'Shared',
    network_id: 'vpc-user', network_name: 'VPC', network_display_name: 'VPC',
    subnet_id: 'subnet-user', subnet_name: 'Subnet', subnet_display_name: 'Subnet',
    security_group_id: 'sg-user', security_group_name: 'Security group',
    is_fixed_ip_input: 'false', is_fixed_ip_select: 'false', fixed_ip: '', fixed_ip_id: '',
    default_pool_id: 'pool-user', default_pool_name: 'Bucket',
    default_volume_type_id: 'volume-type-uuid', default_volume_type_name: 'GPSSD',
    default_volume_type_display_name: 'General Purpose SSD',
    volume_type_id: 'volume-type-uuid', system_volume_type_id: 'volume-type-uuid',
    network_addr_for_read_data: 'internal_endpoint', network_addr_for_read_data_name: 'obs.example.test',
    network_addr_for_write_data: 'public_endpoint', network_addr_for_write_data_name: 'obs.example.test',
    repair_host_mapper: { enable_dhcp_mode: '1', enable_inject_driver: '1', enable_repair_fs: '1',
      os_version: 'auto_check', pre_script: '', post_script: '' }
  };
  metadata.nics = [{ index: 0, ...Object.fromEntries([
    'network_id', 'network_name', 'network_display_name', 'subnet_id', 'subnet_name',
    'subnet_display_name', 'is_fixed_ip_input', 'is_fixed_ip_select', 'fixed_ip', 'fixed_ip_id',
    'bandwidth_size'
  ].map(key => [key, metadata[key]])), security_groups: [{ id: 'sg-user', name: 'Security group' }] }];
  metadata.disk_volume_mapper = host.disks.filter(d => d.is_protected).map((d, index) => ({
    index, disk_id: d.id, is_boot_disk: d.is_boot_disk,
    pool_id: 'pool-user', pool_name: 'Bucket', default_volume_type_id: 'volume-type-uuid',
    default_volume_type_name: 'GPSSD', default_volume_type_display_name: 'General Purpose SSD',
    volume_type_id: 'volume-type-uuid', volume_type_name: 'GPSSD', volume_type_display_name: 'General Purpose SSD'
  }));
  return { metadata, host };
}

test('Huawei baseline accepts empty bandwidth without host loader image or foreign fields', () => {
  const { metadata, host } = fixture();
  const before = JSON.stringify({ metadata, host });
  assert.equal(validateMetadata(metadata, host).valid, true);
  assert.equal(JSON.stringify({ metadata, host }), before);
  metadata.flavors = metadata.flavor_id;
  assert.equal(validateMetadata(metadata, host).valid, true);
});

test('provider and storage identities are independent from the OBS bucket provider', () => {
  for (const change of [{ cloud_type: 'huaweicloud' }, { cloud_type: 'huawei' },
    { cloud_type: 'aliyun_obs' }, { cloud_type: 'openstack' }, { storage_type: 'blockstorage' }]) {
    const { metadata, host } = fixture();
    assert(validateMetadata({ ...metadata, ...change }, host).errors.includes('unsupported_profile'));
  }
});

test('sparse logical input fails the compatibility gate, including missing display metadata', () => {
  for (const key of ['default_pool_id', 'default_volume_type_display_name', 'flavor_name',
    'boot_loader_flavor_name', 'network_display_name', 'subnet_name', 'security_group_name',
    'network_addr_for_write_data_name']) {
    const { metadata, host } = fixture();
    delete metadata[key];
    assert(validateMetadata(metadata, host).errors.includes(`missing:${key}`));
  }
  const { metadata, host } = fixture();
  delete metadata.nics[0].subnet_display_name;
  delete metadata.disk_volume_mapper[0].volume_type_display_name;
  const result = validateMetadata(metadata, host);
  assert(result.errors.includes('missing:nic.subnet_display_name'));
  assert(result.errors.includes('missing:disk.volume_type_display_name'));
});

test('endpoint choices are independent and equal hostnames do not prove a private path', () => {
  for (const read of ['public_endpoint', 'internal_endpoint']) {
    for (const write of ['public_endpoint', 'internal_endpoint']) {
      const { metadata, host } = fixture();
      metadata.network_addr_for_read_data = read;
      metadata.network_addr_for_write_data = write;
      const result = validateMetadata(metadata, host);
      assert.equal(result.valid, true);
      assert(result.warnings.includes('endpoint_selector_is_not_private_routing_or_zero_transfer_cost_proof'));
    }
  }
});

test('Huawei subnet AZ annotations do not impose OpenStack AZ membership', () => {
  const { metadata, host } = fixture();
  metadata.nics[0].subnet_zone_id = 'different-annotation-zone';
  assert.equal(validateMetadata(metadata, host).valid, true);
});

test('source roles are separate from optional loader image and unknown arch requires review', () => {
  const { metadata, host } = fixture();
  metadata.boot_loader_image_id = 'preparation-image';
  metadata.boot_loader_image_name = 'Windows preparation';
  assert.equal(validateMetadata(metadata, host).valid, true);
  for (const change of [{ os_type: 'Windows' }, { dest_boot_mode: 'uefi' }, { arch: 'aarch64' }]) {
    assert.equal(validateMetadata({ ...metadata, ...change }, host).valid, false);
  }
  delete host.os_bit;
  const result = validateMetadata(metadata, host);
  assert.equal(result.valid, true);
  assert(result.warnings.includes('source_arch_requires_independent_evidence'));
  assert(result.warnings.includes('explicit_loader_image_override_requires_account_and_boot_compatibility_review'));
});

test('numeric strings are allowed but empty bandwidth is not silently converted to zero', () => {
  const { metadata, host } = fixture();
  metadata.bandwidth_size = 0;
  assert(validateMetadata(metadata, host).errors.includes('nic_bandwidth_mismatch'));
  metadata.nics[0].bandwidth_size = '0';
  assert.equal(validateMetadata(metadata, host).valid, true);
  for (const value of [null, false, [], ' ', '-1', 1.5]) {
    assert.equal(validateMetadata({ ...metadata, bandwidth_size: value }, host).valid, false);
  }
  for (const value of ['', null, false, [], '4 GiB', 0, -1, 1.5]) {
    assert.equal(validateMetadata({ ...metadata, flavor_ram: value }, host).valid, false);
  }
});

test('source disk IDs and boolean boot role survive reenrollment and inventory reorder', () => {
  for (const id of ['old-disk', 'excluded', 'data-current']) {
    const { metadata, host } = fixture();
    metadata.disk_volume_mapper[0].disk_id = id;
    const result = validateMetadata(metadata, host);
    assert.equal(result.valid, false);
    assert(result.errors.includes('missing_source_disk_id'));
  }
  const { metadata, host } = fixture();
  host.disks.reverse();
  assert.equal(validateMetadata(metadata, host).valid, true);
  metadata.disk_volume_mapper[0].is_boot_disk = 'true';
  metadata.disk_volume_mapper[1].index = 8;
  const result = validateMetadata(metadata, host);
  assert(result.errors.includes('boot_disk_mismatch'));
  assert(result.errors.includes('disk_index_mismatch'));
});

test('pool defaults stay consistent while per-disk Huawei catalog overrides remain possible', () => {
  const { metadata, host } = fixture();
  Object.assign(metadata.disk_volume_mapper[1], {
    volume_type_id: 'another-catalog-type', volume_type_name: 'SSD', volume_type_display_name: 'SSD'
  });
  assert.equal(validateMetadata(metadata, host).valid, true);
  metadata.disk_volume_mapper[0].pool_id = 'wrong-pool';
  metadata.disk_volume_mapper[1].default_volume_type_name = 'wrong-default';
  const result = validateMetadata(metadata, host);
  assert(result.errors.includes('disk_pool_mismatch'));
  assert(result.errors.includes('disk_default_mismatch:default_volume_type_name'));
});

test('multiple NICs are preserved within actual flavor limits', () => {
  const { metadata, host } = fixture();
  metadata.multi_nic_mode = '1';
  metadata.nics.push({ ...structuredClone(metadata.nics[0]), index: 1,
    subnet_id: 'another-subnet', subnet_name: 'Another', subnet_display_name: 'Another' });
  assert.equal(validateMetadata(metadata, host).valid, true);
  metadata.max_nic_num = '1';
  assert(validateMetadata(metadata, host).errors.includes('flavor_nic_limit_exceeded'));
});

test('NIC fixed-IP flags, security groups and first-NIC fields must match the approved selection', () => {
  const { metadata, host } = fixture();
  metadata.nics[0].subnet_id = 'other';
  metadata.nics[0].security_groups[0].id = 'other';
  metadata.nics[0].is_fixed_ip_input = metadata.nics[0].is_fixed_ip_select = 'true';
  const result = validateMetadata(metadata, host);
  for (const code of ['first_nic_mismatch:subnet_id', 'first_nic_security_group_mismatch',
    'fixed_ip_mode_conflict', 'fixed_ip_required', 'fixed_ip_id_required']) assert(result.errors.includes(code));
});

test('typed repair/selection flags and optional synchronized flags are not coerced', () => {
  const { metadata, host } = fixture();
  metadata.repair_host_mapper.enable_dhcp_mode = true;
  metadata.nics[0].is_fixed_ip_input = false;
  metadata.disk_volume_mapper[0].is_synced_boot_disk = 'false';
  const result = validateMetadata(metadata, host);
  assert(result.errors.includes('invalid:repair_host_mapper.enable_dhcp_mode'));
  assert(result.errors.includes('invalid:nic.is_fixed_ip_input'));
  assert(result.errors.includes('is_synced_boot_disk_requires_boolean'));
});

test('custom scripts and server-added fields are preserved without execution', () => {
  const { metadata, host } = fixture();
  metadata.repair_host_mapper.pre_script = 'reviewed-command';
  metadata.grub_fix = '1';
  metadata.rebuild_bcd_before_driver_fix = '0';
  const before = JSON.stringify(metadata);
  const result = validateMetadata(metadata, host);
  assert.equal(result.valid, true);
  assert(result.warnings.includes('custom_repair_scripts_require_explicit_review'));
  assert.equal(JSON.stringify(metadata), before);
});

test('malformed shapes fail without throwing or accepting serialized arrays', () => {
  for (const change of [{ nics: [null] }, { nics: ['{}'] }, { repair_host_mapper: [] },
    { disk_volume_mapper: [null, null] }, { disk_volume_mapper: ['{}', '{}'] }]) {
    const { metadata, host } = fixture();
    assert.equal(validateMetadata({ ...metadata, ...change }, host).valid, false);
  }
  assert.equal(validateMetadata(null, {}).valid, false);
  const { metadata, host } = fixture();
  host.disks[0].id = host.disks[1].id;
  assert(validateMetadata(metadata, host).errors.includes('invalid_source_disks'));
  host.disks = [];
  assert(validateMetadata(metadata, host).errors.includes('protected_source_disks_required'));
});

test('complete metadata envelopes require exactly one identified host, never an update patch', () => {
  const { metadata } = fixture();
  assert.equal(extract(metadata).metadata, metadata);
  assert.equal(extract({ batch_create: [{ migration_id: 'host', metadata }] }).hostId, 'host');
  for (const value of [null, [], { batch_update: [] }, { batch_create: [] },
    { batch_create: [{ metadata }] }, { batch_create: [{}, {}] },
    { batch_create: [], data: { boot_configs: [] } }]) assert.throws(() => extract(value));
});

test('offline CLI supports BOM/readback identity with bounded files and value-free errors', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'huawei-boot-gate-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const config = path.join(dir, 'config.json'), source = path.join(dir, 'host.json');
  const script = path.join(__dirname, 'validate-huawei-object-boot-config.js');
  const { metadata, host } = fixture();
  fs.writeFileSync(source, JSON.stringify({ data: host }));
  const write = id => fs.writeFileSync(config, '\uFEFF' + JSON.stringify({
    data: { boot_configs: [{ migration_id: id, metadata }] }
  }));
  write(host.id);
  assert.equal(inspect(config, source).valid, true);
  assert.equal(spawnSync(process.execPath, [script, config, source]).status, 0);
  write('old-registration');
  assert(inspect(config, source).errors.includes('migration_id_mismatch'));
  metadata.cloud_account_username = 'private-sensitive-fixture';
  metadata.network_addr_for_read_data = 'private-sensitive-fixture';
  fs.writeFileSync(config, JSON.stringify(metadata));
  const run = spawnSync(process.execPath, [script, config, source], { encoding: 'utf8' });
  assert.equal(run.status, 1);
  assert(!`${run.stdout}${run.stderr}`.includes('private-sensitive-fixture'));
  fs.writeFileSync(config, '{"private-sensitive-fixture":');
  const broken = spawnSync(process.execPath, [script, config, source], { encoding: 'utf8' });
  assert.equal(broken.status, 1);
  assert(!`${broken.stdout}${broken.stderr}`.includes('private-sensitive-fixture'));
  assert.throws(() => inspect(dir, source));
  fs.writeFileSync(config, ' '.repeat(4 * 1024 * 1024 + 1));
  assert.throws(() => inspect(config, source));
  if (process.platform !== 'win32') {
    const link = path.join(dir, 'linked.json');
    fs.symlinkSync(source, link);
    assert.throws(() => inspect(link, source));
  }
});
