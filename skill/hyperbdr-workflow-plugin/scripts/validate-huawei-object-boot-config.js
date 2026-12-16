#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const text = x => typeof x === 'string' && x.trim().length > 0;
const integer = (x, minimum) => (typeof x === 'number' ||
  (typeof x === 'string' && /^\d+$/.test(x))) &&
  Number.isSafeInteger(Number(x)) && Number(x) >= minimum;
const bandwidth = x => x === '' || integer(x, 0);

// This is a console-baseline compatibility gate, not a backend required-field schema.
function validateMetadata(metadata, host) {
  const errors = [], warnings = [
    'structural_compatibility_only_not_backend_schema_or_recovery_acceptance',
    'verify_fresh_account_storage_catalog_quota_network_tls_and_prices_separately'
  ];
  if (!object(metadata) || !object(host)) return { valid: false, errors: ['metadata_and_host_required'], warnings };
  const m = metadata;
  const required = (value, keys, prefix = '') => {
    for (const key of keys) if (!text(value[key])) errors.push(`missing:${prefix}${key}`);
  };
  if (m.cloud_type !== 'huawei_obs' || m.storage_type !== 'objectstorage') errors.push('unsupported_profile');
  required(m, ['cloud_account_id', 'storage_id', 'region_id', 'zone_id',
    'flavor_id', 'flavor_name', 'boot_loader_flavor_id', 'boot_loader_flavor_name',
    'arch', 'network_id', 'network_name', 'network_display_name',
    'subnet_id', 'subnet_name', 'subnet_display_name', 'security_group_id', 'security_group_name',
    'default_pool_id', 'default_pool_name', 'default_volume_type_id',
    'default_volume_type_name', 'default_volume_type_display_name', 'volume_type_id', 'system_volume_type_id']);
  for (const key of ['flavor_vcpus', 'flavor_ram', 'max_nic_num']) {
    if (!integer(m[key], 1)) errors.push(`positive_integer_required:${key}`);
  }
  if (!bandwidth(m.bandwidth_size)) errors.push('empty_or_nonnegative_integer_required:bandwidth_size');
  if (!['0', '1'].includes(m.multi_nic_mode)) errors.push('invalid:multi_nic_mode');
  if (!['0', '1'].includes(m.cloud_account_use_public)) errors.push('invalid:cloud_account_use_public');
  for (const key of ['scheduler_hints_tenancy', 'scheduler_hints_tenancy_name']) {
    if (typeof m[key] !== 'string') errors.push(`string_required:${key}`);
  }
  if (!text(m.flavor_id) || ![m.flavor_id, `id-${m.flavor_id}`].includes(m.flavors)) {
    errors.push('flavors_must_match_flavor_id');
  }
  if (!['Linux', 'Windows'].includes(host.os_type) || m.os_type !== host.os_type) errors.push('source_os_mismatch');
  if (!['bios', 'uefi'].includes(host.boot_mode) || m.dest_boot_mode !== host.boot_mode) {
    errors.push('source_boot_mode_mismatch');
  }
  if (text(host.os_bit) && m.arch !== host.os_bit) errors.push('source_arch_mismatch');
  if (!text(host.os_bit)) warnings.push('source_arch_requires_independent_evidence');
  for (const key of ['network_addr_for_read_data', 'network_addr_for_write_data']) {
    if (!['internal_endpoint', 'public_endpoint'].includes(m[key])) errors.push(`invalid:${key}`);
    if (!text(m[`${key}_name`])) errors.push(`missing:${key}_name`);
  }
  warnings.push('endpoint_selector_is_not_private_routing_or_zero_transfer_cost_proof');
  // A host-level image override is absent in the observed Huawei baseline.
  if ('boot_loader_image_id' in m || 'boot_loader_image_name' in m) {
    warnings.push('explicit_loader_image_override_requires_account_and_boot_compatibility_review');
  }
  const repair = m.repair_host_mapper;
  if (!object(repair)) errors.push('repair_host_mapper_required');
  else {
    for (const key of ['enable_dhcp_mode', 'enable_inject_driver', 'enable_repair_fs']) {
      if (!['0', '1'].includes(repair[key])) errors.push(`invalid:repair_host_mapper.${key}`);
    }
    required(repair, ['os_version'], 'repair_host_mapper.');
    for (const key of ['pre_script', 'post_script']) {
      if (typeof repair[key] !== 'string') errors.push(`string_required:repair_host_mapper.${key}`);
    }
    if (repair.pre_script || repair.post_script) warnings.push('custom_repair_scripts_require_explicit_review');
  }
  const fixedIp = (value, prefix) => {
    for (const key of ['is_fixed_ip_input', 'is_fixed_ip_select']) {
      if (!['true', 'false'].includes(value[key])) errors.push(`invalid:${prefix}${key}`);
    }
    if (value.is_fixed_ip_input === 'true' && !text(value.fixed_ip)) errors.push('fixed_ip_required');
    if (value.is_fixed_ip_select === 'true' && !text(value.fixed_ip_id)) errors.push('fixed_ip_id_required');
    if (value.is_fixed_ip_input === 'true' && value.is_fixed_ip_select === 'true') errors.push('fixed_ip_mode_conflict');
  };
  fixedIp(m, '');
  if (!Array.isArray(m.nics) || !m.nics.length) errors.push('nics_required');
  else {
    if (integer(m.max_nic_num, 1) && m.nics.length > Number(m.max_nic_num)) errors.push('flavor_nic_limit_exceeded');
    m.nics.forEach((nic, i) => {
      if (!object(nic)) { errors.push('invalid_nic'); return; }
      if (nic.index !== i) errors.push('nic_index_mismatch');
      required(nic, ['network_id', 'network_name', 'network_display_name',
        'subnet_id', 'subnet_name', 'subnet_display_name'], 'nic.');
      if (i === 0) {
        for (const key of ['network_id', 'network_name', 'network_display_name',
          'subnet_id', 'subnet_name', 'subnet_display_name',
          'is_fixed_ip_input', 'is_fixed_ip_select']) {
          if (nic[key] !== m[key]) errors.push(`first_nic_mismatch:${key}`);
        }
        for (const key of ['fixed_ip', 'fixed_ip_id']) {
          if ((nic[key] ?? '') !== (m[key] ?? '')) errors.push(`first_nic_mismatch:${key}`);
        }
      }
      fixedIp(nic, 'nic.');
      if (!Array.isArray(nic.security_groups) || !nic.security_groups.length ||
          nic.security_groups.some(sg => !object(sg) || !text(sg.id) || !text(sg.name))) {
        errors.push('nic_security_groups_with_names_required');
      } else if (i === 0 && !nic.security_groups.some(sg =>
        sg.id === m.security_group_id && sg.name === m.security_group_name)) {
        errors.push('first_nic_security_group_mismatch');
      }
      if (!bandwidth(nic.bandwidth_size)) errors.push('invalid:nic.bandwidth_size');
      else if (i === 0 && (nic.bandwidth_size === '' || m.bandwidth_size === ''
        ? nic.bandwidth_size !== m.bandwidth_size : Number(nic.bandwidth_size) !== Number(m.bandwidth_size))) {
        errors.push('nic_bandwidth_mismatch');
      }
    });
  }
  const disks = Array.isArray(host.disks) ? host.disks.filter(d => object(d) && d.is_protected === true) : [];
  if (!disks.length) errors.push('protected_source_disks_required');
  if (disks.some(d => !text(d.id) || typeof d.is_boot_disk !== 'boolean') ||
      new Set(disks.map(d => d.id)).size !== disks.length) errors.push('invalid_source_disks');
  const rows = m.disk_volume_mapper;
  if (!Array.isArray(rows) || rows.length !== disks.length) errors.push('disk_mapping_count_mismatch');
  if (Array.isArray(rows)) {
    const seen = new Set();
    rows.forEach((row, i) => {
      if (!object(row)) { errors.push('invalid_disk_mapping'); return; }
      const disk = disks.find(d => d.id === row.disk_id);
      if (!disk || seen.has(row.disk_id)) errors.push('unknown_or_duplicate_disk_id');
      seen.add(row.disk_id);
      if (row.index !== i) errors.push('disk_index_mismatch');
      if (typeof row.is_boot_disk !== 'boolean' || (disk && row.is_boot_disk !== disk.is_boot_disk)) {
        errors.push('boot_disk_mismatch');
      }
      if ('is_synced_boot_disk' in row && typeof row.is_synced_boot_disk !== 'boolean') {
        errors.push('is_synced_boot_disk_requires_boolean');
      }
      if (row.pool_id !== m.default_pool_id || row.pool_name !== m.default_pool_name) errors.push('disk_pool_mismatch');
      required(row, ['volume_type_id', 'volume_type_name', 'volume_type_display_name'], 'disk.');
      for (const key of ['default_volume_type_id', 'default_volume_type_name', 'default_volume_type_display_name']) {
        if (row[key] !== m[key]) errors.push(`disk_default_mismatch:${key}`);
      }
    });
    if (disks.some(d => !seen.has(d.id))) errors.push('missing_source_disk_id');
  }
  return { valid: !errors.length, errors: [...new Set(errors)], warnings };
}

function extract(document) {
  if (!object(document) || 'batch_update' in document) throw new Error('Complete metadata required');
  const create = 'batch_create' in document;
  const saved = object(document.data) && 'boot_configs' in document.data;
  if (create && saved) throw new Error('Ambiguous configuration');
  if (create || saved) {
    const rows = create ? document.batch_create : document.data.boot_configs;
    if (!Array.isArray(rows) || rows.length !== 1 || !object(rows[0]) ||
        !text(rows[0].migration_id)) throw new Error('One identified configuration required');
    return { metadata: rows[0].metadata, hostId: rows[0].migration_id };
  }
  return { metadata: document };
}

function inspect(configFile, hostFile) {
  const read = file => {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 4 * 1024 * 1024) throw new Error('Regular bounded JSON required');
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  };
  const config = extract(read(configFile));
  const source = read(hostFile);
  const host = source?.data || source;
  const result = validateMetadata(config.metadata, host);
  if (config.hostId && config.hostId !== host?.id) {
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
