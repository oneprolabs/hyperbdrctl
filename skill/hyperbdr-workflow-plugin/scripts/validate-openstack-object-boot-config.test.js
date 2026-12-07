'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { validateMetadata, extract, inspect } = require('./validate-openstack-object-boot-config');

function fixture() {
  const host = { id: 'host-new', os_type: 'Linux', os_bit: 'x86_64', boot_mode: 'bios',
    disks: [{ id: 'disk-new', is_protected: true, is_boot_disk: true },
      { id: 'excluded', is_protected: false, is_boot_disk: false }] };
  const metadata = {
    cloud_type: 'openstack', storage_type: 'objectstorage',
    cloud_account_id: 'account', storage_id: 'storage', region_id: 'region',
    project_id: 'project', project_domain_id: 'domain', compute_zone_id: 'zone',
    block_store_zone_id: 'volume-zone', flavor_id: 'flavor', flavors: 'id-flavor',
    boot_loader_flavor_id: 'loader', network_id: 'network', subnet_id: 'subnet',
    security_group_id: 'sg-user', default_pool_id: 'pool', default_pool_name: 'bucket',
    default_volume_type_id: 'DEFAULT_VOLUME_TYPE', volume_type_id: 'DEFAULT_VOLUME_TYPE',
    system_volume_type_id: 'DEFAULT_VOLUME_TYPE', disk_bus_type: 'virtio',
    network_addr_for_read_data: 'internal_endpoint', network_addr_for_read_data_name: 'Private Network',
    network_addr_for_write_data: 'public_endpoint', network_addr_for_write_data_name: 'Public Network',
    multi_nic_mode: '0', os_type: 'Linux',
    repair_host_mapper: { enable_dhcp_mode: '1', enable_inject_driver: '1',
      enable_repair_fs: '1', os_version: 'auto_check', pre_script: '', post_script: '' },
    nics: [{ index: 0, network_id: 'network', subnet_id: 'subnet',
      is_fixed_ip_input: 'false', is_fixed_ip_select: 'false',
      is_mac_address_input: 'false', is_mac_address_select: 'false',
      security_groups: [{ id: 'sg-user' }] }],
    disk_volume_mapper: [{ index: 0, disk_id: 'disk-new', is_boot_disk: true,
      is_synced_boot_disk: false, pool_id: 'pool', pool_name: 'bucket',
      volume_type_id: 'DEFAULT_VOLUME_TYPE', volume_type_name: 'DEFAULT_VOLUME_TYPE' }]
  };
  return { metadata, host };
}

test('manual Object profile passes without copied Block/image/architecture fields', () => {
  const { metadata, host } = fixture();
  assert.equal(validateMetadata(metadata, host).valid, true);
  metadata.flavors = 'flavor';
  assert.equal(validateMetadata(metadata, host).valid, true, 'Explicit flavor selection is valid too');
});

test('old generic preview missing Object routing, pool, NIC mode and disk flag is rejected', () => {
  const { metadata, host } = fixture();
  for (const key of ['network_addr_for_read_data', 'network_addr_for_write_data',
    'default_pool_id', 'default_pool_name', 'multi_nic_mode', 'block_store_zone_id']) delete metadata[key];
  delete metadata.disk_volume_mapper[0].is_synced_boot_disk;
  const result = validateMetadata(metadata, host);
  assert.equal(result.valid, false);
  assert(result.errors.includes('invalid:network_addr_for_read_data'));
  assert(result.errors.includes('missing:default_pool_id'));
  assert(result.errors.includes('multi_nic_mode_requires_string_0_or_1'));
  assert(result.errors.includes('is_synced_boot_disk_requires_boolean'));
});

test('re-registration invalidates old disk IDs, even when disk count matches', () => {
  const { metadata, host } = fixture();
  metadata.disk_volume_mapper[0].disk_id = 'disk-old';
  assert(validateMetadata(metadata, host).errors.includes('unknown_or_duplicate_disk_id'));
});

test('duplicate disks and missing boot role cannot pass count checks', () => {
  const { metadata, host } = fixture();
  host.disks.push({ id: 'data-new', is_protected: true, is_boot_disk: false });
  metadata.disk_volume_mapper.push({ ...metadata.disk_volume_mapper[0], index: 1 });
  metadata.disk_volume_mapper[0].is_boot_disk = false;
  const errors = validateMetadata(metadata, host).errors;
  for (const error of ['unknown_or_duplicate_disk_id', 'missing_source_disk_id', 'boot_disk_mismatch']) {
    assert(errors.includes(error));
  }
});

test('string flags and boolean disk flags retain their distinct wire types', () => {
  const { metadata, host } = fixture();
  metadata.multi_nic_mode = 0;
  metadata.nics[0].is_mac_address_input = false;
  metadata.disk_volume_mapper[0].is_synced_boot_disk = 'false';
  assert.equal(validateMetadata(metadata, host).valid, false);
});

test('pool, subnet and security-group mismatches are rejected without changing choices', () => {
  const { metadata, host } = fixture();
  metadata.disk_volume_mapper[0].pool_id = 'other-pool';
  metadata.nics[0].subnet_id = 'other-subnet';
  metadata.nics[0].security_groups[0].id = 'other-sg';
  const result = validateMetadata(metadata, host);
  assert.equal(result.valid, false);
  assert(result.errors.includes('disk_pool_mismatch'));
  assert(result.errors.includes('first_nic_mismatch:subnet_id'));
  assert(result.errors.includes('first_nic_security_group_mismatch'));
  assert.equal(metadata.security_group_id, 'sg-user');
});

test('explicit catalog-confirmed volume IDs are not silently replaced with the sentinel', () => {
  const { metadata, host } = fixture();
  metadata.default_volume_type_id = 'actual-volume-type';
  const result = validateMetadata(metadata, host);
  assert.equal(result.valid, true);
  assert(result.warnings.includes('non_default_volume_type_requires_current_object_catalog_confirmation'));
  assert.equal(metadata.default_volume_type_id, 'actual-volume-type');
});

test('unsupported providers, malformed shapes and boolean repairs fail closed', () => {
  assert.equal(validateMetadata(null, null).valid, false);
  const { metadata, host } = fixture();
  metadata.cloud_type = 'aliyun_obs';
  metadata.repair_host_mapper.enable_dhcp_mode = true;
  metadata.nics = [null];
  metadata.disk_volume_mapper = [null];
  metadata.extend_param = [];
  assert.equal(validateMetadata(metadata, host).valid, false);
});

test('extract refuses ambiguous batches and incomplete update diffs', () => {
  const { metadata } = fixture();
  assert.equal(extract({ batch_create: [{ metadata }] }).metadata, metadata);
  assert.throws(() => extract({ batch_create: [{}, {}] }));
  assert.throws(() => extract({ batch_update: [{}] }));
});

test('CLI supports saved responses and BOM; rejects a different migration without leaking values', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'object-boot-validation-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { metadata, host } = fixture();
  const config = path.join(dir, 'config.json'), source = path.join(dir, 'host.json');
  const write = id => fs.writeFileSync(config, '\uFEFF' + JSON.stringify({
    data: { boot_configs: [{ migration_id: id, metadata }] }
  }));
  fs.writeFileSync(source, JSON.stringify({ data: host }));
  write(host.id);
  assert.equal(inspect(config, source).valid, true);
  write('different-host');
  assert(inspect(config, source).errors.includes('migration_id_mismatch'));
  metadata.cloud_account_username = 'sensitive-fixture-value';
  fs.writeFileSync(config, JSON.stringify({ ...metadata, network_addr_for_read_data: 'sensitive-fixture-value' }));
  const run = spawnSync(process.execPath, [path.join(__dirname, 'validate-openstack-object-boot-config.js'), config, source],
    { encoding: 'utf8' });
  assert.equal(run.status, 1);
  assert(!`${run.stdout}${run.stderr}`.includes('sensitive-fixture-value'));
});
