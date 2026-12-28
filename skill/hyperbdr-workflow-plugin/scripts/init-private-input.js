#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { restrictWindows } = require('./windows-permissions');

const INPUTS = {
  environment: ['hyperbdr-environment', 'environment.env', 'HYPERBDR_LOGIN_FILE'],
  source: ['source-host', 'source-host.env', 'HYPERBDR_SOURCE_INPUT_FILE'],
  'source-windows': ['source-host-windows', 'source-host-windows.env', 'HYPERBDR_SOURCE_INPUT_FILE'],
  'vmware-source': ['vmware-source', 'vmware-source.env', 'HYPERBDR_VMWARE_INPUT_FILE'],
  license: [null, 'license.activation', 'HYPERBDR_ACTIVATION_FILE'],
  ...Object.fromEntries([
    'openstack-block', 'openstack-object', 'huawei-block', 'aliyun-block',
    'huawei-object', 'huawei-object-account', 'aliyun-object', 'aliyun-object-account', 'custom-object',
  ].map((provider) => [provider, [provider, `${provider}.env`, 'HYPERBDR_CLOUD_INPUT_FILE']])),
};

function configHome(env = process.env) {
  return env.HYPERBDR_WORKFLOW_CONFIG_HOME
    || path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'hyperbdr-tool');
}

function initialize(kind, explicitPath, env = process.env) {
  if (!Object.hasOwn(INPUTS, kind)) throw new Error('Unknown input type');
  const [template, filename, override] = INPUTS[kind];
  const target = path.resolve(explicitPath || env[override] || path.join(configHome(env), filename));
  fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  try {
    const stat = fs.lstatSync(target);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Input path must be a regular file');
    // Never overwrite completed input, but repair broad POSIX permissions.
    if (process.platform !== 'win32') fs.chmodSync(target, 0o600);
    restrictWindows(target);
    return target;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const source = template
    ? fs.readFileSync(path.join(__dirname, '..', 'templates', `${template}.env.example`))
    : Buffer.alloc(0);
  const fd = fs.openSync(target, 'wx', 0o600);
  try {
    restrictWindows(target);
    fs.writeFileSync(fd, source);
  } finally {
    fs.closeSync(fd);
  }
  return target;
}

if (require.main === module) {
  try {
    console.log(initialize(process.argv[2], process.argv[3]));
  } catch (_) {
    console.error('Cannot prepare private input file; check input type, path and permissions.');
    process.exitCode = 1;
  }
}

module.exports = { configHome, initialize };
