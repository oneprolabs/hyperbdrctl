'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validate, validateSaved } = require('./validate-aliyun-block-boot-config');

function fixture() {
  const host = { data: { id: 'host', disks: [
    { id: 'boot', is_boot_disk: true, is_protected: true },
    { id: 'data', is_boot_disk: false, is_protected: true },
    { id: 'excluded', is_boot_disk: false, is_protected: false },
  ] } };
  const gateway = { data: { storage: {
    uuid: 'gateway', cloud_account_uuid: 'account', type: 'HyperGate', cloud_type: 'aliyun_bs',
    status: 'available', online: 1, display_name: 'Gateway',
    metadata: { region_id: 'region', bandwidth_size: '50', flavor_id: 'ecs.c6e.large', flavor_name: 'Gateway 2C4G' },
    storage_pools: ['auto', 'essd'].map(type => ({ uuid: `${type}-pool`, name: `cloud_${type}`, status: 'available' })),
  } } };
  const m = {
    cloud_type: 'aliyun_bs', cloud_account_id: 'account', storage_id: 'gateway', storage_name: 'Gateway',
    region_id: 'region', zone_id: 'zone', flavor_id: 'ecs.c6.large', flavor_name: '2C4G',
    flavor_vcpus: '2', flavor_ram: '4', default_pool_id: 'auto-pool', default_pool_name: 'cloud_auto',
    flavors: 'ecs.c6.large', flavor_id_storage: 'ecs.c6e.large', flavor_name_storage: 'Gateway 2C4G',
    volume_type_id: 'cloud_auto', default_volume_type_id: 'cloud_auto', default_volume_type_name: 'cloud_auto',
    network_id: 'vpc', subnet_id: 'subnet', security_group_id: 'sg',
    nics: [{ network_id: 'vpc', subnet_id: 'subnet', security_groups: [{ id: 'sg' }], bandwidth_size: '' }],
    disk_volume_mapper: [
      { disk_id: 'boot', index: 0, is_boot_disk: true, volume_type_id: 'cloud_auto', pool_id: 'auto-pool', pool_name: 'cloud_auto' },
      { disk_id: 'data', index: 1, is_boot_disk: false, volume_type_id: 'cloud_auto', pool_id: 'auto-pool', pool_name: 'cloud_auto' },
    ],
  };
  return { host, gateway, m, preview: { batch_create: [{ migration_id: 'host', metadata: m }] } };
}

test('accepts the reference disk profile without copying gateway bandwidth into recovery', () => {
  const { preview, host, gateway, m } = fixture();
  assert.equal(validate(preview, host, gateway).valid, true);
  assert.equal(m.nics[0].bandwidth_size, '');
});

test('checks explicit recovery bandwidth independently of the gateway bandwidth', () => {
  for (const [top, nic, valid] of [
    [undefined, '', true], [null, '', true], ['50', 50, true], [50, 50, true],
    [0, '0', true], [50, '', false], [undefined, 50, false], [50, 100, false],
    [false, false, false], [-1, -1, false], ['50Mbps', '50Mbps', false],
  ]) {
    const { preview, host, gateway, m } = fixture();
    m.bandwidth_size = top;
    m.nics[0].bandwidth_size = nic;
    assert.equal(validate(preview, host, gateway).valid, valid);
  }
});

test('accepts a different recovery flavor and separate boot/data volume types from the same gateway', () => {
  const { preview, host, gateway, m } = fixture();
  Object.assign(m, {
    flavor_id: 'ecs.c6.xlarge', flavors: 'ecs.c6.xlarge', flavor_name: '4C8G', flavor_vcpus: 4, flavor_ram: 8,
    system_volume_type_id: 'cloud_auto', volume_type_id: 'cloud_essd',
    default_pool_id: 'essd-pool', default_pool_name: 'cloud_essd',
    default_volume_type_id: 'cloud_essd', default_volume_type_name: 'cloud_essd',
  });
  assert.ok(validate(preview, host, gateway).errors.includes('disk_volume_type_mismatch'));
  Object.assign(m.disk_volume_mapper[1], { volume_type_id: 'cloud_essd', pool_id: 'essd-pool', pool_name: 'cloud_essd' });
  assert.equal(validate(preview, host, gateway).valid, true);
});

test('requires all three editor fields even when preview and saved omit the same values', () => {
  for (const key of ['flavors', 'flavor_id_storage', 'flavor_name_storage']) {
    const { host, gateway, m } = fixture();
    host.data.boot_config_id = 'config';
    delete m[key];
    const saved = { data: { boot_configs: [{ id: 'config', migration_id: 'host', metadata: m }] } };
    const update = { batch_update: [{ id: 'config', migration_id: 'host', metadata: {} }] };
    for (const result of [validate(update, host, gateway, saved), validateSaved(saved, host, gateway)]) {
      assert.equal(result.valid, false);
      assert.ok(result.errors.includes(`missing:${key}`));
    }
  }
});

test('checks selection token and gateway descriptors independently of recovery capacity', () => {
  const { host, gateway, m, preview } = fixture();
  m.flavors = `id-${m.flavor_id}`;
  assert.equal(validate(preview, host, gateway).valid, true);
  m.flavors = 'stale-flavor';
  assert.ok(validate(preview, host, gateway).errors.includes('editor_flavor_selection_mismatch'));
  m.flavors = m.flavor_id;
  m.flavor_id_storage = m.flavor_id;
  assert.ok(validate(preview, host, gateway).errors.includes('gateway_flavor_mismatch'));
  m.flavor_id_storage = gateway.data.storage.metadata.flavor_id;
  m.flavor_name_storage = 'stale-label';
  assert.ok(validate(preview, host, gateway).errors.includes('gateway_flavor_name_mismatch'));
  m.flavor_name_storage = gateway.data.storage.metadata.flavor_name;
  delete gateway.data.storage.metadata.flavor_id;
  assert.ok(validate(preview, host, gateway).errors.includes('gateway_flavor_inventory_incomplete'));
});

test('uses equivalent top-level gateway descriptors when metadata descriptors are absent', () => {
  const { host, gateway, m, preview } = fixture();
  Object.assign(gateway.data.storage, { flavor_id: m.flavor_id_storage, flavor_name: m.flavor_name_storage });
  delete gateway.data.storage.metadata.flavor_id;
  delete gateway.data.storage.metadata.flavor_name;
  assert.equal(validate(preview, host, gateway).valid, true);
});

test('rejects stale identities, a foreign gateway pool, and incorrect boot marker', () => {
  const { preview, host, gateway, m } = fixture();
  m.cloud_account_id = 'other-account';
  m.storage_id = 'other-gateway';
  m.default_pool_id = 'other-pool';
  Object.assign(m.disk_volume_mapper[0], { disk_id: 'old-boot', pool_id: 'other-pool' });
  m.disk_volume_mapper[1].is_boot_disk = true;
  const result = validate(preview, host, gateway);
  assert.equal(result.valid, false);
  for (const error of ['cloud_account_mismatch', 'gateway_mismatch', 'default_pool_mismatch',
    'unknown_or_duplicate_disk_id', 'disk_pool_mismatch', 'boot_disk_mismatch']) assert.ok(result.errors.includes(error));
});

test('checks updates against the saved metadata and rejects stale or unmatched baselines', () => {
  const { host, gateway, m } = fixture();
  host.data.boot_config_id = 'config';
  const saved = { data: { boot_configs: [{ id: 'config', migration_id: 'host', metadata: m }] } };
  const preview = { batch_update: [{ id: 'config', migration_id: 'host', metadata: {} }] };
  assert.equal(validate(preview, host, gateway, saved).valid, true);
  preview.batch_update[0].metadata.nics = [{ network_id: 'other-vpc' }];
  assert.ok(validate(preview, host, gateway, saved).errors.includes('primary_nic_mismatch'));
  assert.throws(() => validate(preview, host, gateway));
  saved.data.boot_configs[0].migration_id = 'other-host';
  assert.throws(() => validate(preview, host, gateway, saved));
});

test('checks saved config against fresh pool inventory even when the gateway is online', () => {
  const { host, gateway, m } = fixture();
  host.data.boot_config_id = 'config';
  const saved = { data: { boot_configs: [{ id: 'config', migration_id: 'host', metadata: m }] } };
  assert.equal(validateSaved(saved, host, gateway).valid, true);
  const pools = gateway.data.storage.storage_pools;
  for (const invalid of [[], undefined, [{ ...pools[0], uuid: 'replacement' }],
    [{ ...pools[0], status: 'unavailable' }], [{ ...pools[0], status: undefined }],
    [{ ...pools[0], name: 'cloud_essd' }], [pools[0], pools[0]]]) {
    gateway.data.storage.storage_pools = invalid;
    const result = validateSaved(saved, host, gateway);
    assert.equal(result.valid, false);
    assert.ok(result.errors.includes('default_pool_mismatch'));
    assert.ok(result.errors.includes('disk_pool_mismatch'));
    if (!invalid?.length) assert.ok(result.errors.includes('gateway_pool_inventory_empty'));
  }
  gateway.data.storage.storage_pools = pools;
  m.disk_volume_mapper[1].pool_id = 'stale-data-pool';
  assert.ok(validateSaved(saved, host, gateway).errors.includes('disk_pool_mismatch'));
  host.data.boot_config_id = 'different';
  assert.throws(() => validateSaved(saved, host, gateway));
});
