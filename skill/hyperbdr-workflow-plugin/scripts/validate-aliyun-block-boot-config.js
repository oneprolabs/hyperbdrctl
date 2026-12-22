#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const text = x => typeof x === 'string' && x.trim().length > 0;
const positive = x => (typeof x === 'number' || (typeof x === 'string' && /^\d+$/.test(x))) &&
  Number.isSafeInteger(Number(x)) && Number(x) > 0;

function one(rows) {
  if (!Array.isArray(rows) || rows.length !== 1 || !object(rows[0]) || !object(rows[0].metadata)) {
    throw new Error('Expected one boot configuration');
  }
  return rows[0];
}

function resolve(preview, host, saved) {
  if (Object.hasOwn(preview, 'batch_create') && !Object.hasOwn(preview, 'batch_update') && saved === undefined) {
    if (text(host.boot_config_id)) throw new Error('Existing boot configuration');
    return one(preview.batch_create);
  }
  if (Object.hasOwn(preview, 'batch_update') && !Object.hasOwn(preview, 'batch_create')) {
    const patch = one(preview.batch_update);
    const current = one(saved?.data?.boot_configs);
    if (!text(host.boot_config_id) || current.id !== host.boot_config_id || patch.id !== current.id ||
        current.migration_id !== host.id || patch.migration_id !== host.id) {
      throw new Error('Update baseline does not match current host and boot configuration');
    }
    return { ...patch, metadata: { ...current.metadata, ...patch.metadata } };
  }
  throw new Error('Expected a create preview, or update preview and matching saved baseline');
}

function validate(preview, hostResult, gatewayResult, saved) {
  const host = hostResult?.data;
  const gateway = gatewayResult?.data?.storage;
  if (!object(host) || !object(gateway) || !object(preview)) throw new Error('Missing input object');
  return validateRow(resolve(preview, host, saved), host, gateway);
}

function validateSaved(saved, hostResult, gatewayResult) {
  const host = hostResult?.data;
  const gateway = gatewayResult?.data?.storage;
  const row = one(saved?.data?.boot_configs);
  if (!object(host) || !object(gateway) || !text(host.boot_config_id) || row.id !== host.boot_config_id) {
    throw new Error('Saved boot configuration does not match current host');
  }
  return validateRow(row, host, gateway);
}

function validateRow(row, host, gateway) {
  const m = row.metadata;
  const errors = [];
  if (!text(host.id) || row.migration_id !== host.id) errors.push('migration_id_mismatch');
  if (gateway.cloud_type !== 'aliyun_bs' || gateway.type !== 'HyperGate' ||
      gateway.status !== 'available' || ![1, '1', true].includes(gateway.online)) errors.push('gateway_not_ready');
  if (m.cloud_type !== 'aliyun_bs' || !text(m.cloud_account_id) ||
      m.cloud_account_id !== gateway.cloud_account_uuid) errors.push('cloud_account_mismatch');
  if (!text(m.storage_id) || m.storage_id !== gateway.uuid) errors.push('gateway_mismatch');
  if (m.storage_name !== (gateway.display_name || gateway.name)) errors.push('gateway_name_mismatch');
  if (!text(m.region_id) || m.region_id !== gateway.metadata?.region_id) errors.push('gateway_region_mismatch');
  for (const key of ['zone_id', 'flavor_id', 'flavor_name', 'volume_type_id',
    'storage_name', 'network_id', 'subnet_id', 'security_group_id',
    'default_volume_type_id', 'default_volume_type_name', 'default_pool_id', 'default_pool_name']) {
    if (!text(m[key])) errors.push(`missing:${key}`);
  }
  if (!positive(m.flavor_vcpus) || !positive(m.flavor_ram)) errors.push('recovery_flavor_capacity_required');
  const selection = text(m.flavors) ? m.flavors.replace(/^id-/, '') : '';
  if (!text(m.flavors)) errors.push('missing:flavors');
  else if (!text(m.flavor_id) || selection !== m.flavor_id) errors.push('editor_flavor_selection_mismatch');
  const gatewayFlavor = gateway.metadata?.flavor_id || gateway.flavor_id;
  const gatewayFlavorName = gateway.metadata?.flavor_name || gateway.flavor_name;
  if (!text(gatewayFlavor) || !text(gatewayFlavorName)) errors.push('gateway_flavor_inventory_incomplete');
  for (const key of ['flavor_id_storage', 'flavor_name_storage']) {
    if (!text(m[key])) errors.push(`missing:${key}`);
  }
  if (text(gatewayFlavor) && m.flavor_id_storage !== gatewayFlavor) errors.push('gateway_flavor_mismatch');
  if (text(gatewayFlavorName) && m.flavor_name_storage !== gatewayFlavorName) {
    errors.push('gateway_flavor_name_mismatch');
  }
  if (m.default_volume_type_id !== m.volume_type_id) {
    errors.push('default_volume_type_mismatch');
  }
  const pools = Array.isArray(gateway.storage_pools) ? gateway.storage_pools.filter(object) : [];
  if (!pools.length) errors.push('gateway_pool_inventory_empty');
  const matchesPool = (type, id, name) => {
    if (!text(type) || !text(id) || name !== type) return false;
    const matchingID = pools.filter(p => (p.uuid || p.id) === id);
    return matchingID.length === 1 && matchingID[0].name === type && matchingID[0].status === 'available';
  };
  if (!matchesPool(m.default_volume_type_id, m.default_pool_id, m.default_pool_name)) {
    errors.push('default_pool_mismatch');
  }
  const disks = Array.isArray(host.disks) ? host.disks.filter(d => object(d) && d.is_protected === true) : [];
  if (!disks.length || disks.some(d => !text(d.id) || typeof d.is_boot_disk !== 'boolean') ||
      new Set(disks.map(d => d.id)).size !== disks.length) errors.push('invalid_protected_source_disks');
  const map = m.disk_volume_mapper;
  if (!Array.isArray(map) || map.length !== disks.length) errors.push('disk_mapping_count_mismatch');
  const seen = new Set(), indexes = new Set();
  for (const disk of Array.isArray(map) ? map : []) {
    if (!object(disk)) { errors.push('invalid_disk_mapping'); continue; }
    const source = disks.find(d => d.id === disk.disk_id);
    if (!source || seen.has(disk.disk_id)) errors.push('unknown_or_duplicate_disk_id');
    seen.add(disk.disk_id);
    if (typeof disk.is_boot_disk !== 'boolean' || (source && source.is_boot_disk !== disk.is_boot_disk)) {
      errors.push('boot_disk_mismatch');
    }
    if (!Number.isSafeInteger(disk.index) || disk.index < 0 || indexes.has(disk.index)) {
      errors.push('invalid_or_duplicate_disk_index');
    }
    indexes.add(disk.index);
    const expectedType = source?.is_boot_disk ? (m.system_volume_type_id || m.volume_type_id) : m.volume_type_id;
    if (disk.volume_type_id !== expectedType) errors.push('disk_volume_type_mismatch');
    if (!matchesPool(disk.volume_type_id, disk.pool_id, disk.pool_name)) errors.push('disk_pool_mismatch');
  }
  const nic = Array.isArray(m.nics) ? m.nics[0] : null;
  if (!object(nic) || nic.network_id !== m.network_id || nic.subnet_id !== m.subnet_id ||
      !Array.isArray(nic.security_groups) || !nic.security_groups.some(sg => sg?.id === m.security_group_id)) {
    errors.push('primary_nic_mismatch');
  }
  const bandwidth = value => {
    if (value === undefined || value === null || value === '') return null;
    return (typeof value === 'number' || typeof value === 'string') &&
      /^(0|[1-9]\d*)$/.test(String(value)) && Number.isSafeInteger(Number(value)) ? Number(value) : NaN;
  };
  const topBandwidth = bandwidth(m.bandwidth_size), nicBandwidth = bandwidth(nic?.bandwidth_size);
  if (topBandwidth !== nicBandwidth) errors.push('recovery_bandwidth_mismatch');
  return { valid: !errors.length, errors: [...new Set(errors)],
    warnings: ['structural_check_only_verify_live_catalog_disk_order_repair_and_bandwidth_availability'] };
}

if (require.main === module) {
  try {
    const paths = process.argv.slice(2);
    const savedMode = paths[0] === '--saved';
    if (savedMode) paths.shift();
    if (!(savedMode ? [3] : [3, 4]).includes(paths.length)) throw new Error('Invalid argument count');
    const result = (savedMode ? validateSaved : validate)(...paths.map(file => {
      const stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.size > 4 * 1024 * 1024) throw new Error('Regular bounded JSON required');
      return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    }));
    console.log(JSON.stringify(result));
    process.exitCode = result.valid ? 0 : 1;
  } catch {
    console.error('Cannot validate: supply preview host gateway [baseline], or --saved boot-config host gateway. No input values displayed.');
    process.exitCode = 1;
  }
}

module.exports = { validate, validateSaved };
