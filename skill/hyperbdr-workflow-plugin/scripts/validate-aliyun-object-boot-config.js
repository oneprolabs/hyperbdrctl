#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const text = x => typeof x === 'string' && x.trim().length > 0;
const number = (x, minimum) => (typeof x === 'number' ||
  (typeof x === 'string' && /^\d+$/.test(x))) && Number.isSafeInteger(Number(x)) && Number(x) >= minimum;
const foreignVolume = x => ['DEFAULT_VOLUME_TYPE', '__DEFAULT__', 'GPSSD'].includes(x);

function validateMetadata(metadata, host) {
  const errors = [], warnings = ['structural_check_only_verify_account_storage_catalog_network_and_console'];
  if (!object(metadata) || !object(host)) return { valid: false, errors: ['metadata_and_host_required'], warnings };
  const m = metadata;
  if (m.cloud_type !== 'aliyun_obs' || m.storage_type !== 'objectstorage') errors.push('unsupported_profile');
  for (const key of ['cloud_account_id', 'storage_id', 'region_id', 'zone_id',
    'flavor_id', 'flavor_name', 'boot_loader_flavor_id', 'boot_loader_flavor_name',
    'boot_loader_image_id', 'boot_loader_image_name', 'network_id', 'subnet_id',
    'security_group_id', 'default_pool_id', 'default_pool_name',
    'default_volume_type_id', 'volume_type_id', 'system_volume_type_id']) {
    if (!text(m[key])) errors.push(`missing:${key}`);
  }
  if (typeof m.region_id === 'string' && m.region_id.startsWith('oss-')) {
    errors.push('account_region_required_not_oss_region');
  }
  for (const key of ['flavor_vcpus', 'flavor_ram', 'max_nic_num']) {
    if (!number(m[key], 1)) errors.push(`positive_integer_required:${key}`);
  }
  if (!number(m.bandwidth_size, 0)) errors.push('nonnegative_integer_required:bandwidth_size');
  if (!text(m.flavor_id) || ![m.flavor_id, `id-${m.flavor_id}`].includes(m.flavors)) {
    errors.push('flavors_must_match_flavor_id');
  }
  if (!['Linux', 'Windows'].includes(host.os_type) || m.os_type !== host.os_type) errors.push('source_os_mismatch');
  if (!['bios', 'uefi'].includes(host.boot_mode) || m.dest_boot_mode !== host.boot_mode) {
    errors.push('source_boot_mode_mismatch');
  }
  if ('arch' in m && (!text(host.os_bit) || m.arch !== host.os_bit)) errors.push('source_arch_mismatch');
  for (const key of ['network_addr_for_read_data', 'network_addr_for_write_data']) {
    if (!['internal_endpoint', 'public_endpoint'].includes(m[key])) errors.push(`invalid:${key}`);
    if (!text(m[`${key}_name`])) errors.push(`missing:${key}_name`);
  }
  for (const key of ['default_volume_type_id', 'volume_type_id', 'system_volume_type_id']) {
    if (foreignVolume(m[key])) errors.push('foreign_volume_type');
  }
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
    if (repair.pre_script || repair.post_script) warnings.push('custom_repair_scripts_require_explicit_review');
  }
  if (!Array.isArray(m.nics) || !m.nics.length) errors.push('nics_required');
  else {
    if (number(m.max_nic_num, 1) && m.nics.length > Number(m.max_nic_num)) errors.push('flavor_nic_limit_exceeded');
    m.nics.forEach((nic, i) => {
      if (!object(nic)) { errors.push('invalid_nic'); return; }
      if (nic.index !== i) errors.push('nic_index_mismatch');
      for (const key of ['network_id', 'subnet_id']) {
        if (!text(nic[key])) errors.push(`missing:nic.${key}`);
        if (i === 0 && nic[key] !== m[key]) errors.push(`first_nic_mismatch:${key}`);
      }
      for (const key of ['is_fixed_ip_input', 'is_fixed_ip_select']) {
        if (!['true', 'false'].includes(nic[key])) errors.push(`invalid:nic.${key}`);
      }
      for (const key of ['is_mac_address_input', 'is_mac_address_select']) {
        if (key in nic && !['true', 'false'].includes(nic[key])) errors.push(`invalid:nic.${key}`);
      }
      if (nic.is_fixed_ip_input === 'true' && !text(nic.fixed_ip)) errors.push('fixed_ip_required');
      if (nic.is_fixed_ip_select === 'true' && !text(nic.fixed_ip_id)) errors.push('fixed_ip_id_required');
      if (nic.is_fixed_ip_input === 'true' && nic.is_fixed_ip_select === 'true') errors.push('fixed_ip_mode_conflict');
      if (!Array.isArray(nic.security_groups) || !nic.security_groups.length ||
          nic.security_groups.some(sg => !object(sg) || !text(sg.id))) errors.push('nic_security_groups_required');
      else if (i === 0 && !nic.security_groups.some(sg => sg.id === m.security_group_id)) {
        errors.push('first_nic_security_group_mismatch');
      }
      if ('bandwidth_size' in nic && (!number(nic.bandwidth_size, 0) ||
          (i === 0 && Number(nic.bandwidth_size) !== Number(m.bandwidth_size)))) {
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
      if (!text(row.volume_type_id) || !text(row.volume_type_name)) errors.push('disk_volume_type_required');
      if (foreignVolume(row.volume_type_id)) errors.push('foreign_volume_type');
      if ('default_volume_type_id' in row && row.default_volume_type_id !== m.default_volume_type_id) {
        errors.push('disk_default_volume_type_mismatch');
      }
    });
    if (disks.some(d => !seen.has(d.id))) errors.push('missing_source_disk_id');
  }
  warnings.push('loader_image_os_is_not_recovered_guest_os_verify_account_and_boot_compatibility');
  warnings.push('verify_volume_types_quota_stock_tls_and_public_ingress_separately');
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
