#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { parseEnv } = require('node:util');

const FIELDS = [
  'ALIYUN_OSS_ACCESS_KEY_ID', 'ALIYUN_OSS_ACCESS_KEY_SECRET', 'ALIYUN_OSS_REGION_ID',
];

function validateText(text, { allowMissingRegion = false } = {}) {
  const values = parseEnv(text);
  const required = allowMissingRegion ? FIELDS.slice(0, 2) : FIELDS;
  const missing = required.filter(field => !values[field]?.trim());
  const invalid = FIELDS.filter(field => {
    const declarations = text.split(/\r?\n/).filter(line =>
      new RegExp(`^\\s*(?:export\\s+)?${field}\\s*=`).test(line));
    return declarations.length > 1 || /[\r\n\0]/.test(values[field] || '');
  });
  const region = values.ALIYUN_OSS_REGION_ID;
  // Account region syntax is not proof of membership in the current region list.
  if (region && (!/^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(region) || region.startsWith('oss-'))) {
    invalid.push('ALIYUN_OSS_REGION_ID');
  }
  return { valid: !missing.length && !invalid.length, missing, invalid: [...new Set(invalid)] };
}

function inspect(file, options) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Input must be a regular file');
  if (process.platform !== 'win32' && stat.mode & 0o077) {
    throw new Error('Initialize the private file again to restrict its permissions');
  }
  return validateText(fs.readFileSync(file, 'utf8'), options);
}

if (require.main === module) {
  try {
    const [file, ...flags] = process.argv.slice(2);
    if (!file || file.startsWith('--') ||
        flags.some(flag => flag !== '--allow-missing-region') || flags.length > 1) {
      throw new Error('Provide a private input path and optional --allow-missing-region');
    }
    const result = inspect(path.resolve(file), { allowMissingRegion: flags.length === 1 });
    console.log(JSON.stringify(result));
    process.exitCode = result.valid ? 0 : 1;
  } catch (_) {
    console.error('Cannot validate private input; check path, format and permissions. No credentials were displayed.');
    process.exitCode = 1;
  }
}

module.exports = { inspect, validateText };
