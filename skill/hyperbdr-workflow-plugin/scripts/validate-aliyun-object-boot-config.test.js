'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { validateMetadata, extract, inspect } = require('./validate-aliyun-object-boot-config');

function fixture() {
  const host = { id: 'source-current', os_type: 'Linux', boot_mode: 'bios', os_bit: 'x86_64',
    disks: [{ id: 'boot-current', is_protected: true, is_boot_disk: true },
      { id: 'data-current', is_protected: true, is_boot_disk: false },
      { id: 'excluded', is_protected: false, is_boot_disk: false }] };
  const metadata = {
    cloud_type: 'aliyun_obs', storage_type: 'objectstorage',
    cloud_account_id: 'object-account', storage_id: 'oss-storage', region_id: 'cn-example',
    zone_id: 'zone-example', flavor_id: 'ecs.recovery', flavors: 'id-ecs.recovery',
    flavor_name: 'Recovery', flavor_vcpus: 4, flavor_ram: 8, max_nic_num: 4,
    boot_loader_flavor_id: 'ecs.loader', boot_loader_flavor_name: 'Loader',
    boot_loader_image_id: 'windows-preparation-bios', boot_loader_image_name: 'Windows preparation',
    os_type: 'Linux', dest_boot_mode: 'bios', bandwidth_size: '5',
    network_id: 'vpc-user', subnet_id: 'subnet-user', security_group_id: 'sg-user',
    default_pool_id: 'pool-user', default_pool_name: 'bucket-user',
    default_volume_type_id: 'cloud_auto', volume_type_id: 'cloud_auto', system_volume_type_id: 'cloud_auto',
    network_addr_for_read_data: 'internal_endpoint', network_addr_for_read_data_name: 'private.example.test',
    network_addr_for_write_data: 'public_endpoint', network_addr_for_write_data_name: 'public.example.test',
    repair_host_mapper: { enable_dhcp_mode: '1', enable_inject_driver: '1', enable_repair_fs: '1',
      os_version: 'auto_check', pre_script: '', post_script: '' },
    nics: [{ index: 0, network_id: 'vpc-user', subnet_id: 'subnet-user',
      is_fixed_ip_input: 'false', is_fixed_ip_select: 'false',
      security_groups: [{ id: 'sg-user' }], bandwidth_size: '5' }],
    disk_volume_mapper: host.disks.filter(d => d.is_protected).map((d, index) => ({
      index, disk_id: d.id, is_boot_disk: d.is_boot_disk,
      pool_id: 'pool-user', pool_name: 'bucket-user', default_volume_type_id: 'cloud_auto',
      volume_type_id: 'cloud_auto', volume_type_name: 'ESSD AutoPL'
    }))
  };
  return { metadata, host };
}

test('Alibaba profile accepts separate Windows loader for Linux and omits OpenStack-only fields', () => {
  const { metadata, host } = fixture();
  const before = JSON.stringify(metadata);
  assert.equal(validateMetadata(metadata, host).valid, true);
  assert.equal(JSON.stringify(metadata), before);
  metadata.flavors = metadata.flavor_id;
  assert.equal(validateMetadata(metadata, host).valid, true);
});

test('provider and storage mode cannot be copied from Block, OpenStack or Huawei', () => {
  for (const change of [{ cloud_type: 'aliyun' }, { cloud_type: 'openstack' },
    { cloud_type: 'huaweicloud' }, { storage_type: 'blockstorage' }]) {
    const { metadata, host } = fixture();
    assert(validateMetadata({ ...metadata, ...change }, host).errors.includes('unsupported_profile'));
  }
});

test('missing account, zone, loader, pool and routing fields fail closed', () => {
  const { metadata, host } = fixture();
  for (const key of ['cloud_account_id', 'zone_id', 'boot_loader_image_id', 'boot_loader_flavor_id',
    'default_pool_id', 'network_addr_for_write_data', 'network_addr_for_read_data_name']) delete metadata[key];
  const r = validateMetadata(metadata, host);
  assert.equal(r.valid, false);
  assert(r.errors.includes('missing:boot_loader_image_id'));
  assert(r.errors.includes('invalid:network_addr_for_write_data'));
  assert(r.errors.includes('missing:network_addr_for_read_data_name'));
});

test('OSS region is not a compute region and recovery selection must match its flavor', () => {
  const { metadata, host } = fixture();
  metadata.region_id = 'oss-cn-example';
  metadata.flavors = 'id-ecs.other';
  const r = validateMetadata(metadata, host);
  assert(r.errors.includes('account_region_required_not_oss_region'));
  assert(r.errors.includes('flavors_must_match_flavor_id'));
});

test('numeric readback strings pass without relaxing boolean or string flags', () => {
  const { metadata, host } = fixture();
  for (const key of ['flavor_vcpus', 'flavor_ram', 'max_nic_num']) metadata[key] = String(metadata[key]);
  metadata.bandwidth_size = 5;
  assert.equal(validateMetadata(metadata, host).valid, true);
  metadata.repair_host_mapper.enable_dhcp_mode = true;
  metadata.nics[0].is_fixed_ip_input = false;
  metadata.disk_volume_mapper[0].is_boot_disk = 'true';
  const r = validateMetadata(metadata, host);
  assert(r.errors.includes('invalid:repair_host_mapper.enable_dhcp_mode'));
  assert(r.errors.includes('invalid:nic.is_fixed_ip_input'));
  assert(r.errors.includes('boot_disk_mismatch'));
});

test('invalid numeric types and NIC capacity cannot pass coercion', () => {
  for (const bad of ['', null, true, false, [], '4 GiB', ' 4 ', -1, 0, 1.5]) {
    const { metadata, host } = fixture();
    metadata.flavor_ram = bad;
    assert.equal(validateMetadata(metadata, host).valid, false);
  }
  const { metadata, host } = fixture();
  metadata.max_nic_num = 1;
  metadata.nics.push({ ...metadata.nics[0], index: 1 });
  metadata.bandwidth_size = -1;
  const r = validateMetadata(metadata, host);
  assert(r.errors.includes('flavor_nic_limit_exceeded'));
  assert(r.errors.includes('nonnegative_integer_required:bandwidth_size'));
});

test('source OS, architecture and boot mode must match, independently of loader name', () => {
  for (const change of [{ os_type: 'Windows' }, { dest_boot_mode: 'uefi' }, { arch: 'aarch64' }]) {
    const { metadata, host } = fixture();
    assert.equal(validateMetadata({ ...metadata, ...change }, host).valid, false);
  }
  const { metadata, host } = fixture();
  host.os_type = metadata.os_type = 'Windows';
  host.boot_mode = metadata.dest_boot_mode = 'uefi';
  metadata.arch = host.os_bit;
  assert.equal(validateMetadata(metadata, host).valid, true);
});

test('reregistered, excluded, duplicate and missing disks do not pass counts alone', () => {
  for (const id of ['boot-old', 'excluded', 'data-current']) {
    const { metadata, host } = fixture();
    metadata.disk_volume_mapper[0].disk_id = id;
    const r = validateMetadata(metadata, host);
    assert.equal(r.valid, false);
    assert(r.errors.includes('missing_source_disk_id'));
  }
  const { metadata, host } = fixture();
  metadata.disk_volume_mapper.pop();
  assert(validateMetadata(metadata, host).errors.includes('disk_mapping_count_mismatch'));
  host.disks = [];
  assert(validateMetadata(metadata, host).errors.includes('protected_source_disks_required'));
});

test('disk order is explicit, source inventory order is not a mapping requirement', () => {
  const { metadata, host } = fixture();
  host.disks.reverse();
  assert.equal(validateMetadata(metadata, host).valid, true);
  metadata.disk_volume_mapper[0].index = 3;
  metadata.disk_volume_mapper[1].is_boot_disk = true;
  const r = validateMetadata(metadata, host);
  assert(r.errors.includes('disk_index_mismatch'));
  assert(r.errors.includes('boot_disk_mismatch'));
});

test('pool consistency and foreign disk enums are checked without forcing cloud_auto', () => {
  const { metadata, host } = fixture();
  metadata.disk_volume_mapper[1].volume_type_id = 'cloud_essd';
  metadata.disk_volume_mapper[1].volume_type_name = 'ESSD';
  assert.equal(validateMetadata(metadata, host).valid, true);
  metadata.disk_volume_mapper[0].pool_id = 'another-pool';
  metadata.default_volume_type_id = 'DEFAULT_VOLUME_TYPE';
  const r = validateMetadata(metadata, host);
  assert(r.errors.includes('disk_pool_mismatch'));
  assert(r.errors.includes('foreign_volume_type'));
  assert(r.errors.includes('disk_default_volume_type_mismatch'));
});

test('NIC subnet, security group, bandwidth and fixed-IP selection remain consistent', () => {
  const { metadata, host } = fixture();
  const nic = metadata.nics[0];
  nic.subnet_id = 'another-subnet';
  nic.security_groups = [{ id: 'another-sg' }];
  nic.bandwidth_size = 0;
  nic.is_fixed_ip_input = nic.is_fixed_ip_select = 'true';
  const r = validateMetadata(metadata, host);
  for (const e of ['first_nic_mismatch:subnet_id', 'first_nic_security_group_mismatch',
    'nic_bandwidth_mismatch', 'fixed_ip_required', 'fixed_ip_id_required', 'fixed_ip_mode_conflict']) {
    assert(r.errors.includes(e));
  }
  assert.equal(metadata.security_group_id, 'sg-user');
});

test('optional synchronized boot/MAC fields are preserved but typed when supplied', () => {
  const { metadata, host } = fixture();
  metadata.disk_volume_mapper[0].is_synced_boot_disk = true;
  metadata.nics[0].is_mac_address_input = 'false';
  assert.equal(validateMetadata(metadata, host).valid, true);
  metadata.disk_volume_mapper[0].is_synced_boot_disk = 'false';
  metadata.nics[0].is_mac_address_input = false;
  assert.equal(validateMetadata(metadata, host).valid, false);
});

test('malformed shapes and serialized object arrays are rejected without throwing', () => {
  assert.equal(validateMetadata(null, {}).valid, false);
  for (const change of [{ nics: [null] }, { nics: ['{}'] },
    { disk_volume_mapper: [null, null] }, { disk_volume_mapper: ['{}', '{}'] },
    { repair_host_mapper: [] }]) {
    const { metadata, host } = fixture();
    assert.equal(validateMetadata({ ...metadata, ...change }, host).valid, false);
  }
  const { metadata, host } = fixture();
  host.disks[0].id = host.disks[1].id;
  assert(validateMetadata(metadata, host).errors.includes('invalid_source_disks'));
});

test('custom repair scripts warn but never get erased or executed', () => {
  const { metadata, host } = fixture();
  metadata.repair_host_mapper.pre_script = 'reviewed-custom-command';
  const r = validateMetadata(metadata, host);
  assert.equal(r.valid, true);
  assert(r.warnings.includes('custom_repair_scripts_require_explicit_review'));
  assert.equal(metadata.repair_host_mapper.pre_script, 'reviewed-custom-command');
});

test('extract rejects missing identity, ambiguous batches and unmerged updates', () => {
  const { metadata } = fixture();
  assert.equal(extract(metadata).metadata, metadata);
  assert.equal(extract({ batch_create: [{ migration_id: 'host', metadata }] }).hostId, 'host');
  for (const value of [null, [], { batch_update: [] }, { batch_create: [] },
    { batch_create: [{ metadata }] }, { batch_create: [{}, {}] },
    { batch_create: [{ migration_id: 'host', metadata }], data: { boot_configs: [] } }]) {
    assert.throws(() => extract(value));
  }
});

test('CLI handles BOM/saved response, checks host identity and keeps secrets out of errors', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aliyun-boot-gate-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { metadata, host } = fixture();
  const config = path.join(dir, 'config.json'), source = path.join(dir, 'host.json');
  const script = path.join(__dirname, 'validate-aliyun-object-boot-config.js');
  fs.writeFileSync(source, JSON.stringify({ data: host }));
  const write = id => fs.writeFileSync(config, '\uFEFF' + JSON.stringify({
    data: { boot_configs: [{ migration_id: id, metadata }] }
  }));
  write(host.id);
  assert.equal(inspect(config, source).valid, true);
  assert.equal(spawnSync(process.execPath, [script, config, source]).status, 0);
  write('other-host');
  assert(inspect(config, source).errors.includes('migration_id_mismatch'));
  metadata.network_addr_for_read_data = 'private-sensitive-fixture';
  metadata.cloud_account_username = 'private-sensitive-fixture';
  fs.writeFileSync(config, JSON.stringify(metadata));
  const run = spawnSync(process.execPath, [script, config, source], { encoding: 'utf8' });
  assert.equal(run.status, 1);
  assert(!`${run.stdout}${run.stderr}`.includes('private-sensitive-fixture'));
  fs.writeFileSync(config, '{"broken":"private-sensitive-fixture"');
  const broken = spawnSync(process.execPath, [script, config, source], { encoding: 'utf8' });
  assert.equal(broken.status, 1);
  assert(!`${broken.stdout}${broken.stderr}`.includes('private-sensitive-fixture'));
  assert.throws(() => inspect(dir, source));
  if (process.platform !== 'win32') {
    const link = path.join(dir, 'linked.json');
    fs.symlinkSync(config, link);
    assert.throws(() => inspect(link, source));
  }
});
