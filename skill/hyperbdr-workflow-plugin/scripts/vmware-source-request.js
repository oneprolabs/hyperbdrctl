#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { parseArgs, parseEnv } = require('node:util');
const { spawnSync } = require('node:child_process');
const { configHome } = require('./init-private-input');
const { restrictWindows } = require('./windows-permissions');
const { normalizeUrl, connectionEnvironment } = require('./connection-settings');
const { readInput, describeInvocation } = require('./command-policy');

const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const need = condition => {
  if (!condition) throw new Error('VMware private request is invalid or not approved');
};

function readEnv(file) {
  const bytes = readInput(file);
  const text = bytes.toString('utf8');
  const values = parseEnv(text);
  for (const key of ['VMWARE_AUTH_URL', 'VMWARE_USERNAME', 'VMWARE_PASSWORD']) {
    const declarations = text.split(/\r?\n/).filter(line =>
      new RegExp(`^\\s*(?:export\\s+)?${key}\\s*=`).test(line));
    need(declarations.length === 1);
    need(typeof values[key] === 'string' && values[key].trim() && !/[\r\n\0]/.test(values[key]));
  }
  const url = new URL(values.VMWARE_AUTH_URL);
  need(['http:', 'https:'].includes(url.protocol) && !url.username && !url.password &&
    !url.search && !url.hash);
  return { bytes, values };
}

function privateRoot(env) {
  const directory = path.join(configHome(env), 'vmware-requests');
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const stat = fs.lstatSync(directory);
  need(stat.isDirectory() && !stat.isSymbolicLink());
  if (process.platform !== 'win32') need((stat.mode & 0o077) === 0);
  restrictWindows(directory, { directory: true });
  return directory;
}

function writePrivate(file, bytes) {
  const fd = fs.openSync(file, 'wx', 0o600);
  try {
    restrictWindows(file);
    fs.writeFileSync(fd, bytes);
  } finally {
    fs.closeSync(fd);
  }
}

function register({ input, environment, product, proxyId, env = process.env }) {
  need(typeof input === 'string' && path.isAbsolute(input));
  need(['hyperbdr', 'hypermotion'].includes(product));
  need(typeof proxyId === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(proxyId));
  const host = normalizeUrl(environment);
  const { bytes, values } = readEnv(input);
  const body = Buffer.from(JSON.stringify({
    type: 'vmware',
    synch_node_id: proxyId,
    auth_url: values.VMWARE_AUTH_URL,
    auth_key: values.VMWARE_USERNAME,
    auth_cert: values.VMWARE_PASSWORD,
  }));
  const directory = privateRoot(env);
  const ref = 'vmware_' + crypto.randomBytes(24).toString('hex');
  try {
    writePrivate(path.join(directory, ref + '.input'), body);
    writePrivate(path.join(directory, ref + '.meta'),
      Buffer.from(JSON.stringify({ schema: 1, host, product, sha256: sha(body), source: sha(bytes) })));
  } catch (error) {
    fs.rmSync(path.join(directory, ref + '.input'), { force: true });
    fs.rmSync(path.join(directory, ref + '.meta'), { force: true });
    throw error;
  }
  return { ref, action: 'site.create', environment: host, product, ready: true };
}

function resolve({ ref, environment, product, env = process.env }) {
  need(typeof ref === 'string' && /^vmware_[a-f0-9]{48}$/.test(ref));
  const directory = privateRoot(env);
  const meta = JSON.parse(readInput(path.join(directory, ref + '.meta')).toString('utf8'));
  need(meta.schema === 1 && meta.product === product && meta.host === normalizeUrl(environment));
  const file = path.join(directory, ref + '.input');
  const bytes = readInput(file);
  need(sha(bytes) === meta.sha256);
  const args = ['production-site', 'create', '--file', file, '-o', 'json'];
  const context = connectionEnvironment(args, env);
  need(normalizeUrl(context.HYPERBDR_HOST) === meta.host &&
    (context.HYPERBDR_SCENE || 'dr') === (product === 'hypermotion' ? 'migration' : 'dr'));
  return { args, env: context };
}

function describe(options) {
  return describeInvocation(resolve(options).args);
}

function run({ ref, environment, product, cli, env = process.env }) {
  need(typeof cli === 'string' && path.isAbsolute(cli));
  const resolved = resolve({ ref, environment, product, env });
  const executor = require('./workflow-executor');
  executor.validateExecution(cli, resolved.args, resolved.env);
  const result = spawnSync(process.execPath, [
    path.join(__dirname, 'connection-settings.js'), cli, ...resolved.args,
  ], { env: resolved.env, stdio: 'inherit', shell: false, windowsHide: true });
  if (result.error) throw new Error('Cannot start managed VMware site request');
  return Number.isInteger(result.status) ? result.status : 1;
}

if (require.main === module) {
  try {
    const { values, positionals } = parseArgs({
      options: {
        input: { type: 'string' }, environment: { type: 'string' }, product: { type: 'string' },
        proxy: { type: 'string' }, ref: { type: 'string' }, cli: { type: 'string' },
      },
      allowPositionals: true,
    });
    need(positionals.length === 1);
    if (positionals[0] === 'register') {
      console.log(JSON.stringify(register({
        input: values.input, environment: values.environment, product: values.product,
        proxyId: values.proxy,
      })));
    } else if (positionals[0] === 'describe') {
      console.log(JSON.stringify(describe(values)));
    } else if (positionals[0] === 'run') {
      process.exitCode = run(values);
    } else {
      need(false);
    }
  } catch {
    console.error('VMware private request rejected. No credential contents were printed.');
    process.exitCode = 1;
  }
}

module.exports = { register, resolve, describe, run };
