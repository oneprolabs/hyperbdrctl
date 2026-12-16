'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { configHome } = require('./init-private-input');
const { restrictWindows } = require('./windows-permissions');

function safePath(file) {
  let current = path.parse(path.resolve(file)).root;
  for (const part of path.resolve(file).slice(current.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    let stat;
    try { stat = fs.lstatSync(current); } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    if (stat.isSymbolicLink()) throw new Error('Connection settings cannot use symlink paths');
  }
}

function normalizeUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('HyperBDR URL must be an absolute HTTP or HTTPS address'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.search || url.hash || url.pathname !== '/' || /[\x00-\x20\x7f]/.test(value)) {
    throw new Error('HyperBDR URL must be an origin without credentials, paths, query parameters or fragments');
  }
  return url.href.replace(/\/+$/, '');
}

function settingsFile(env = process.env) {
  const home = configHome(env);
  if (!path.isAbsolute(home)) throw new Error('Connection configuration home must be absolute');
  const plugin = path.resolve(__dirname, '..');
  const relative = path.relative(plugin, home);
  if (relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))) {
    throw new Error('Connection settings must be outside the plugin payload');
  }
  const file = path.join(home, 'installer-connection.json');
  safePath(file);
  return file;
}

function validate(value) {
  if (!value || value.schema !== 1 || typeof value.host !== 'string' ||
      typeof value.insecure !== 'boolean' ||
      (value.apiKey !== undefined && (typeof value.apiKey !== 'string' ||
        value.apiKey.length !== 73 || !/^sl_agent_[0-9a-f]{64}$/.test(value.apiKey)))) {
    throw new Error('Invalid private connection settings');
  }
  return { schema: 1, host: normalizeUrl(value.host), insecure: value.insecure,
    ...(value.apiKey ? { apiKey: value.apiKey } : {}) };
}

function readConnection(env = process.env) {
  const file = settingsFile(env);
  let stat;
  try { stat = fs.lstatSync(file); } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new Error('Cannot read private connection settings');
  }
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 16384) {
    throw new Error('Connection settings must be a small private regular file');
  }
  if (process.platform === 'win32') restrictWindows(file);
  else if ((stat.mode & 0o077) !== 0) throw new Error('Connection settings require owner-only permissions');
  try { return validate(JSON.parse(fs.readFileSync(file, 'utf8'))); } catch {
    throw new Error('Invalid private connection settings; contents were not printed');
  }
}

function writeConnection({ url, apiKey, insecure, env = process.env, dryRun = false } = {}) {
  const file = settingsFile(env);
  const previous = readConnection(env);
  const host = url === undefined ? previous?.host : normalizeUrl(url);
  if (!host) throw new Error('Set --url before configuring an ApiKey or TLS policy');
  if (apiKey === undefined && previous?.apiKey && previous.host !== host) {
    throw new Error('Changing the HyperBDR address requires a new ApiKey; the previous key will not be reused');
  }
  const value = validate({ schema: 1, host, apiKey: apiKey ?? previous?.apiKey,
    insecure: insecure ?? previous?.insecure ?? true });
  const summary = { file, host: value.host, apiKeyConfigured: Boolean(value.apiKey),
    insecure: value.insecure, connectionVerified: false };
  if (dryRun) return summary;
  const home = path.dirname(file);
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  safePath(file);
  // Protect the temporary file before writing credentials, including on Windows.
  const temp = path.join(home, `.connection-${crypto.randomUUID()}.tmp`);
  try {
    fs.closeSync(fs.openSync(temp, 'wx', 0o600));
    restrictWindows(temp);
    fs.writeFileSync(temp, JSON.stringify(value) + '\n', { flag: 'r+' });
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
  return summary;
}

function connectionEnvironment(args, env = process.env) {
  env = require('./product-context').contextEnvironment(args, env);
  const value = readConnection(env);
  if (!value) return { ...env };
  const targets = [env.HYPERBDR_HOST].filter(Boolean);
  for (let index = 0; index < args.length; index++) {
    if (args[index] === '--host') targets.push(args[index + 1] || '');
    else if (args[index].startsWith('--host=')) targets.push(args[index].slice(7));
  }
  if (targets.some(target => normalizeUrl(target) !== value.host)) {
    throw new Error('Requested target differs from saved connection; use a separate private configuration home');
  }
  return { ...env, HYPERBDR_HOST: value.host,
    HYPERBDR_INSECURE: env.HYPERBDR_INSECURE || String(value.insecure),
    ...(value.apiKey ? { HYPERBDR_API_KEY: env.HYPERBDR_API_KEY || value.apiKey } : {}) };
}

async function main() {
  try {
    const [cli, ...args] = process.argv.slice(2);
    if (!cli || !path.isAbsolute(cli)) throw new Error('An absolute workflow CLI path is required');
    await require('./npm-update').remind();
    const env = connectionEnvironment(args);
    if (env.HYPERBDR_API_KEY) {
      const help = spawnSync(cli, ['config', 'set', '--help'], {
        env: { ...env, HYPERBDR_API_KEY: '', HYPERBDR_PASSWORD: '' },
        encoding: 'utf8', timeout: 10000, maxBuffer: 1024 * 1024, shell: false, windowsHide: true,
      });
      if (help.error || help.status !== 0 || !/--api-key(?:[\s=]|$)/.test(help.stdout || '')) {
        throw new Error('Workflow CLI does not advertise ApiKey support');
      }
    }
    const result = spawnSync(cli, args, {
      env, stdio: 'inherit', shell: false, windowsHide: true,
    });
    if (result.error) throw new Error('Cannot start the workflow CLI');
    process.exitCode = Number.isInteger(result.status) ? result.status : 1;
  } catch {
    console.error('Cannot use private connection settings or start a compatible workflow CLI. ApiKey requires CLI help advertising --api-key; no private contents were printed.');
    process.exitCode = 1;
  }
}

if (require.main === module) main();

module.exports = { writeConnection, readConnection, settingsFile, connectionEnvironment, normalizeUrl };
