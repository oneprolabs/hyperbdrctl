#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { parseEnv } = require('node:util');

const FIELDS = [
  'OPENSTACK_AUTH_URL', 'OPENSTACK_USERNAME', 'OPENSTACK_PASSWORD', 'OPENSTACK_USER_DOMAIN_ID',
];

function validateText(text) {
  const values = parseEnv(text);
  const missing = FIELDS.filter(field => !values[field]?.trim());
  const invalid = FIELDS.filter(field => {
    const declarations = text.split(/\r?\n/).filter(line =>
      new RegExp(`^\\s*(?:export\\s+)?${field}\\s*=`).test(line));
    return declarations.length > 1 || /[\r\n\0]/.test(values[field] || '');
  });
  if (!missing.includes('OPENSTACK_AUTH_URL')) {
    try {
      const url = new URL(values.OPENSTACK_AUTH_URL);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
          url.search || url.hash) invalid.push('OPENSTACK_AUTH_URL');
    } catch (_) {
      invalid.push('OPENSTACK_AUTH_URL');
    }
  }
  return { valid: !missing.length && !invalid.length, missing, invalid: [...new Set(invalid)] };
}

function inspect(file) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Input must be a regular file');
  if (process.platform !== 'win32' && stat.mode & 0o077) {
    throw new Error('Initialize the private file again to restrict its permissions');
  }
  return validateText(fs.readFileSync(file, 'utf8'));
}

if (require.main === module) {
  try {
    if (!process.argv[2]) throw new Error('Provide the private input path returned by the initializer');
    const result = inspect(path.resolve(process.argv[2]));
    console.log(JSON.stringify(result));
    process.exitCode = result.valid ? 0 : 1;
  } catch (_) {
    console.error('Cannot validate private input; check the reported path, format and permissions. No credentials were displayed.');
    process.exitCode = 1;
  }
}

module.exports = { inspect, validateText };
