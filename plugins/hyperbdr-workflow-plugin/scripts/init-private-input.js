#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const INPUTS = {
  environment: ['hyperbdr-environment', 'environment.env', 'HYPERBDR_LOGIN_FILE'],
  source: ['source-host', 'source-host.env', 'HYPERBDR_SOURCE_INPUT_FILE'],
  license: [null, 'license.activation', 'HYPERBDR_ACTIVATION_FILE'],
  ...Object.fromEntries([
    'openstack-block', 'huawei-block', 'aliyun-block',
    'huawei-object', 'aliyun-object', 'custom-object',
  ].map((provider) => [provider, [provider, `${provider}.env`, 'HYPERBDR_CLOUD_INPUT_FILE']])),
};

function configHome(env = process.env) {
  return env.HYPERBDR_WORKFLOW_CONFIG_HOME
    || path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'hyperbdr-tool');
}

function restrictWindows(file) {
  if (process.platform !== 'win32') return;
  // Resolve a SID rather than a localized user name for the ACL.
  const sid = execFileSync('whoami.exe', ['/user', '/fo', 'csv', '/nh'], {
    encoding: 'utf8', windowsHide: true,
  }).match(/S-1-5-[0-9-]+/);
  if (!sid) throw new Error('Cannot resolve current Windows user SID');
  execFileSync('icacls.exe', [file, '/inheritance:r', '/grant:r', `*${sid[0]}:(F)`], {
    stdio: 'pipe', windowsHide: true,
  });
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
