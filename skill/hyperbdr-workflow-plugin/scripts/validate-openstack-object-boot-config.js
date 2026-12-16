#!/usr/bin/env node
'use strict';

const fs = require('node:fs');

function validateMetadata(metadata, host) {
  const errors = [];
  const warnings = [];
  const object = x => x && typeof x === 'object' && !Array.isArray(x);
  const text = x => typeof x === 'string' && x.trim().length > 0;
  if (!object(metadata) || !object(host)) return { valid: false, errors: ['metadata_and_host_required'], warnings };
  const m = metadata;
  if (m.cloud_type !== 'openstack' || m.storage_type !== 'objectstorage') {
    errors.push('unsupported_profile');
  }
  for (const key of ['cloud_account_id', 'storage_id', 'region_id', 'project_id',
    'project_domain_id', 'compute_zone_id', 'block_store_zone_id', 'flavor_id',
    'boot_loader_flavor_id', 'network_id', 'subnet_id', 'security_group_id',
    'default_pool_id', 'default_pool_name', 'default_volume_type_id',
    'volume_type_id', 'system_volume_type_id', 'disk_bus_type']) {
    if (!text(m[key])) errors.push(`missing:${key}`);
  }
  for (const key of ['network_addr_for_read_data', 'network_addr_for_write_data']) {
    if (!['internal_endpoint', 'public_endpoint'].includes(m[key])) errors.push(`invalid:${key}`);
    if (!text(m[`${key}_name`])) errors.push(`missing:${key}_name`);
  }
  if (![m.flavor_id, `id-${m.flavor_id}`].includes(m.flavors) || !text(m.flavors)) {
    errors.push('flavors_must_match_flavor_id');
  }
  if (!['0', '1'].includes(m.multi_nic_mode)) errors.push('multi_nic_mode_requires_string_0_or_1');
  for (const key of ['metadata', 'extend_param', 'cinder_metadata', 'instance_config_mapper']) {
    if (key in m && !object(m[key])) errors.push(`object_required:${key}`);
  }
  if (m.arch && m.arch !== host.os_bit) errors.push('source_arch_mismatch');
  if (m.dest_boot_mode && m.dest_boot_mode !== host.boot_mode) errors.push('source_boot_mode_mismatch');
  if (m.os_type !== host.os_type) errors.push('source_os_mismatch');
  const repair = m.repair_host_mapper;
  if (!object(repair)) errors.push('repair_host_mapper_required');
  else {
    for (const key of ['enable_dhcp_mode', 'enable_inject_driver', 'enable_repair_fs']) {
      if (!['0', '1'].includes(repair[key])) errors.push(`invalid:repair_host_mapper.${key}`);
    }
    if (!text(repair.os_version)) errors.push('missing:repair_host_mapper.os_version');
    for (const key of ['pre_script', 'post_script']) {
      if (typeof repair[key] !== 'string') errors.push(`string_required:repair_host_mapper.${key}`);
    }
  }
  const nics = m.nics;
  if (!Array.isArray(nics) || !nics.length) errors.push('nics_required');
  else {
    if (m.multi_nic_mode === '0' && nics.length !== 1) errors.push('single_nic_count_mismatch');
    nics.forEach((nic, i) => {
      if (!object(nic)) { errors.push('invalid_nic'); return; }
      if (nic.index !== i) errors.push('nic_index_mismatch');
      for (const key of ['network_id', 'subnet_id']) {
        if (!text(nic[key])) errors.push(`missing:nic.${key}`);
        if (i === 0 && nic[key] !== m[key]) errors.push(`first_nic_mismatch:${key}`);
      }
      for (const key of ['is_fixed_ip_input', 'is_fixed_ip_select', 'is_mac_address_input', 'is_mac_address_select']) {
        if (!['true', 'false'].includes(nic[key])) errors.push(`invalid:nic.${key}`);
      }
      if (!Array.isArray(nic.security_groups) || !nic.security_groups.length ||
          nic.security_groups.some(sg => !object(sg) || !text(sg.id))) errors.push('nic_security_groups_required');
      else if (i === 0 && !nic.security_groups.some(sg => sg.id === m.security_group_id)) {
        errors.push('first_nic_security_group_mismatch');
      }
    });
  }
  const disks = Array.isArray(host.disks) ? host.disks.filter(d => d.is_protected === true) : [];
  const rows = m.disk_volume_mapper;
  if (!disks.length) errors.push('protected_source_disks_required');
  if (!Array.isArray(rows) || rows.length !== disks.length) errors.push('disk_mapping_count_mismatch');
  if (Array.isArray(rows)) {
    const seen = new Set();
    rows.forEach((row, i) => {
      if (!object(row)) { errors.push('invalid_disk_mapping'); return; }
      const disk = disks.find(d => d.id === row.disk_id);
      if (!disk || seen.has(row.disk_id)) errors.push('unknown_or_duplicate_disk_id');
      seen.add(row.disk_id);
      if (row.index !== i) errors.push('disk_index_mismatch');
      if (disk && row.is_boot_disk !== disk.is_boot_disk) errors.push('boot_disk_mismatch');
      if (typeof row.is_synced_boot_disk !== 'boolean') errors.push('is_synced_boot_disk_requires_boolean');
      if (row.pool_id !== m.default_pool_id || row.pool_name !== m.default_pool_name) {
        errors.push('disk_pool_mismatch');
      }
      if (!text(row.volume_type_id) || !text(row.volume_type_name)) errors.push('disk_volume_type_required');
    });
    if (disks.some(d => !seen.has(d.id))) errors.push('missing_source_disk_id');
  }
  if (m.default_volume_type_id !== 'DEFAULT_VOLUME_TYPE') {
    warnings.push('non_default_volume_type_requires_current_object_catalog_confirmation');
  }
  warnings.push('structural_check_only_verify_resources_and_console_separately');
  return { valid: !errors.length, errors: [...new Set(errors)], warnings };
}

function extract(document) {
  if (document?.batch_update) throw new Error('Validate complete merged metadata, not an update diff');
  const rows = document?.batch_create || document?.data?.boot_configs;
  if (rows) {
    if (!Array.isArray(rows) || rows.length !== 1) throw new Error('Provide exactly one config');
    return { metadata: rows[0].metadata, hostId: rows[0].migration_id };
  }
  return { metadata: document, hostId: undefined };
}

function inspect(configFile, hostFile) {
  const read = file => {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Regular JSON files required');
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  };
  const config = extract(read(configFile));
  const source = read(hostFile);
  const host = source?.data || source;
  const result = validateMetadata(config.metadata, host);
  if (config.hostId && config.hostId !== host.id) {
    result.valid = false;
    result.errors.push('migration_id_mismatch');
  }
  return result;
}

if (require.main === module) {
  try {
    if (process.argv.length !== 4) throw new Error('Config and host JSON paths required');
    const result = inspect(process.argv[2], process.argv[3]);
    console.log(JSON.stringify(result));
    process.exitCode = result.valid ? 0 : 1;
  } catch (_) {
    console.error('Cannot validate config. Provide one complete metadata/create/saved JSON and current host detail; no input values were displayed.');
    process.exitCode = 1;
  }
}

module.exports = { validateMetadata, extract, inspect };
