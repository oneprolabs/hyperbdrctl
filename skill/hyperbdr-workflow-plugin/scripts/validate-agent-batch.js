#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const crypto = require('node:crypto');

const MAX_BYTES = 5 * 1024 * 1024;
const REQUIRED = ['host', 'port', 'user', 'transport', 'os', 'endpoint', 'group'];
const OPTIONAL = ['credential_ref', 'password', 'identity_file'];
const ALLOWED = [...REQUIRED, ...OPTIONAL];

function fail(code) {
  throw new Error(code);
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let closedQuote = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
          closedQuote = true;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (closedQuote && char !== ',' && char !== '\r' && char !== '\n') fail('invalid_csv');
    if (char === '"') {
      if (field !== '' || closedQuote) fail('invalid_csv');
      quoted = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
      closedQuote = false;
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field);
      if (row.some(value => value.trim() !== '')) rows.push(row);
      row = [];
      field = '';
      closedQuote = false;
    } else {
      field += char;
    }
  }
  if (quoted) fail('invalid_csv');
  if (row.length || field || closedQuote) {
    row.push(field);
    if (row.some(value => value.trim() !== '')) rows.push(row);
  }
  return rows;
}

function validHost(host) {
  if (host.length > 253 || host.startsWith('[') || host.endsWith(']')) {
    return /^\[[0-9a-fA-F:]+\]$/.test(host);
  }
  return host.split('.').every(label =>
    label.length > 0 && label.length <= 63 &&
    /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(label));
}

function parseManifest(text) {
  const rows = parseCsv(text.replace(/^\uFEFF/, ''));
  if (rows.length < 2) fail('header_and_host_required');

  const headers = rows[0].map(value => value.trim().toLowerCase());
  if (new Set(headers).size !== headers.length ||
      headers.some(header => !ALLOWED.includes(header)) ||
      REQUIRED.some(header => !headers.includes(header))) {
    fail('invalid_headers');
  }

  const entries = [];
  const seen = new Set();
  for (let index = 1; index < rows.length; index += 1) {
    const values = rows[index];
    if (values.length !== headers.length) fail(`invalid_row_${index + 1}`);
    const record = Object.fromEntries(headers.map((header, column) =>
      [header, header === 'password' ? values[column] : values[column].trim()]));
    for (const key of REQUIRED) {
      if (!record[key]) fail(`missing_field_row_${index + 1}`);
    }
    if (!validHost(record.host) ||
        !/^[A-Za-z0-9_.-]{1,64}$/.test(record.user) ||
        !/^[0-9]{1,5}$/.test(record.port) ||
        Number(record.port) < 1 || Number(record.port) > 65535 ||
        !/^[A-Za-z0-9_.-]{1,64}$/.test(record.group)) {
      fail(`invalid_value_row_${index + 1}`);
    }
    if (!['ssh', 'winrm'].includes(record.transport) ||
        !['linux', 'windows'].includes(record.os) ||
        (record.os === 'linux' && record.transport !== 'ssh') ||
        (record.os === 'windows' && record.transport !== 'winrm')) {
      fail(`unsupported_transport_row_${index + 1}`);
    }
    const endpointMatch = record.endpoint.match(
      /^https:\/\/[A-Za-z0-9.-]+(?::([0-9]{1,5}))?\/?$/,
    );
    if (!endpointMatch ||
        (endpointMatch[1] && Number(endpointMatch[1]) > 65535)) {
      fail(`invalid_endpoint_row_${index + 1}`);
    }
    if (record.credential_ref &&
        !/^[A-Za-z0-9_.:/-]{1,128}$/.test(record.credential_ref)) {
      fail(`invalid_credential_reference_row_${index + 1}`);
    }
    if (record.identity_file &&
        (!record.identity_file.startsWith('/') ||
         !/^\/[A-Za-z0-9_./-]+$/.test(record.identity_file))) {
      fail(`invalid_identity_file_row_${index + 1}`);
    }
    if (record.identity_file && (record.os !== 'linux' || record.transport !== 'ssh')) {
      fail(`identity_file_requires_linux_ssh_row_${index + 1}`);
    }
    if ([record.credential_ref, record.password, record.identity_file].filter(Boolean).length > 1) {
      fail(`multiple_credential_sources_row_${index + 1}`);
    }
    if (headers.includes('password') && !record.password) {
      fail(`missing_password_row_${index + 1}`);
    }

    const key = `${record.transport}|${record.host.toLowerCase()}|${record.port}`;
    if (seen.has(key)) fail(`duplicate_host_row_${index + 1}`);
    seen.add(key);
    entries.push(record);
  }

  if (!entries.length) fail('no_hosts');
  return entries;
}

function validateText(text) {
  const entries = parseManifest(text);
  const groups = new Map();
  for (const entry of entries) {
    const key = [entry.group, entry.os, entry.transport, entry.endpoint].join('|');
    groups.set(key, (groups.get(key) || 0) + 1);
  }
  return {
    hostCount: entries.length,
    groupCount: groups.size,
    groups: [...groups].map(([key, count]) => {
      const [name, os, transport, endpoint] = key.split('|');
      return { name, os, transport, endpoint, hostCount: count };
    }),
  };
}

function validateCredentialText(text) {
  const entries = parseManifest(text);
  const headers = parseCsv(text.replace(/^\uFEFF/, ''))[0]
    .map(value => value.trim().toLowerCase());
  if (!['password', 'credential_ref', 'identity_file'].some(header => headers.includes(header))) {
    fail('credential_source_required');
  }
  return validateText(text);
}

function validateFile(file) {
  const stat = fs.statSync(file);
  if (!stat.isFile() || stat.size > MAX_BYTES) fail('invalid_file');
  if (process.platform !== 'win32' && (stat.mode & 0o077) !== 0) {
    fail('file_permissions_must_be_owner_only');
  }
  const content = fs.readFileSync(file);
    const summary = validateCredentialText(content.toString('utf8'));
  return {
    ...summary,
    sha256: crypto.createHash('sha256').update(content).digest('hex'),
  };
}

if (require.main === module) {
  try {
    if (process.argv.length !== 3) fail('usage: node validate-agent-batch.js <private.csv>');
    process.stdout.write(`${JSON.stringify(validateFile(process.argv[2]), null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`Agent batch manifest rejected: ${error.message}\n`);
    process.exitCode = 2;
  }
}

module.exports = {
  parseCsv,
  parseManifest,
  validateText,
  validateCredentialText,
  validateFile,
};
