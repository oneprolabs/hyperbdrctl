#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { isDeepStrictEqual: same, parseArgs } = require('node:util');
const { readInput } = require('./command-policy');
const { restrictWindows } = require('./windows-permissions');
const { validate, validateSaved } = require('./validate-aliyun-block-boot-config');

function need(condition) {
  if (!condition) throw new Error('Alibaba bandwidth evidence is incomplete or changed');
}

function plan(saved, host, gateway, bandwidth) {
  need((typeof bandwidth === 'number' || typeof bandwidth === 'string') &&
    /^[1-9]\d*$/.test(String(bandwidth)) && Number.isSafeInteger(Number(bandwidth)));
  need(validateSaved(saved, host, gateway).valid);
  const row = saved.data.boot_configs[0];
  const before = row.metadata;
  const mbps = Number(bandwidth);
  const nics = structuredClone(before.nics);
  const indexes = nics.map(nic => nic?.index);
  need(nics.length === 1 ? indexes[0] === undefined || indexes[0] === 0
    : indexes[0] === 0 && indexes.every(index => Number.isSafeInteger(index) && index >= 0) &&
      new Set(indexes).size === indexes.length);
  nics[0].bandwidth_size = mbps;
  const metadata = {
    bandwidth_size: before.bandwidth_size === String(mbps) ? before.bandwidth_size : mbps,
    nics,
  };
  const patch = Object.fromEntries(Object.entries(metadata).filter(([key, value]) => !same(before[key], value)));
  return {
    row, mbps, patch, expected: { ...before, ...metadata }, noOp: !Object.keys(patch).length,
    // Retaining existing disk labels prevents older CLIs from regenerating them.
    input: { ...metadata, disk_volume_mapper: structuredClone(before.disk_volume_mapper) },
  };
}

function verifyPreview(preview, saved, host, gateway, bandwidth) {
  const p = plan(saved, host, gateway, bandwidth);
  const checked = validate(preview, host, gateway, saved);
  const row = preview.batch_update?.[0];
  const exact = same(row?.metadata, p.patch);
  return { valid: checked.valid && exact, noOp: p.noOp,
    errors: [...checked.errors, ...(!exact ? ['unexpected_bandwidth_patch'] : [])] };
}

function verifySaved(after, saved, host, gateway, bandwidth) {
  const p = plan(saved, host, gateway, bandwidth);
  const checked = validateSaved(after, host, gateway);
  const actual = after.data.boot_configs[0].metadata;
  const expected = structuredClone(p.expected);
  // Only this observed backend conversion is accepted, not arbitrary coercion.
  if (typeof expected.bandwidth_size === 'number' && actual.bandwidth_size === String(p.mbps)) {
    expected.bandwidth_size = actual.bandwidth_size;
  }
  const exact = same(actual, expected);
  return { valid: checked.valid && exact,
    errors: [...checked.errors, ...(!exact ? ['saved_metadata_differs_from_bandwidth_update'] : [])] };
}

function writeInput(file, input) {
  need(typeof file === 'string' && path.isAbsolute(file));
  // Read the real parent through the same no-symlink checks as private inputs.
  let parent = path.parse(file).root;
  for (const part of path.dirname(file).slice(parent.length).split(path.sep).filter(Boolean)) {
    parent = path.join(parent, part);
    const stat = fs.lstatSync(parent);
    need(stat.isDirectory() && !stat.isSymbolicLink());
  }
  const fd = fs.openSync(file, 'wx', 0o600);
  try {
    restrictWindows(file);
    fs.writeFileSync(fd, JSON.stringify(input) + '\n');
  } finally {
    fs.closeSync(fd);
  }
}

function main(args) {
  const { values, positionals } = parseArgs({
    args, options: { mbps: { type: 'string' }, output: { type: 'string' } }, allowPositionals: true,
  });
  const [mode, ...files] = positionals;
  need(['prepare', 'preview', 'verify'].includes(mode));
  need(files.length === (mode === 'prepare' ? 3 : 4));
  need(mode === 'prepare' ? Boolean(values.output) : !values.output);
  const inputs = files.map(file => JSON.parse(readInput(file).toString('utf8').replace(/^\uFEFF/, '')));
  if (mode === 'prepare') {
    const p = plan(...inputs, values.mbps);
    if (!p.noOp) writeInput(values.output, p.input);
    return { valid: true, noOp: p.noOp, bandwidthMbps: p.mbps,
      ...(p.noOp ? {} : { inputFile: values.output }) };
  }
  return (mode === 'preview' ? verifyPreview : verifySaved)(...inputs, values.mbps);
}

if (require.main === module) {
  try {
    const result = main(process.argv.slice(2));
    console.log(JSON.stringify(result));
    process.exitCode = result.valid ? 0 : 1;
  } catch {
    console.error('Bandwidth check failed. Supply fresh private JSON files and an integer --mbps. No input contents displayed.');
    process.exitCode = 1;
  }
}

module.exports = { plan, verifyPreview, verifySaved, main };
