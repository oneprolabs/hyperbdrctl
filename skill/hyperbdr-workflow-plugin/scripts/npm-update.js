'use strict';

const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const crypto = require('node:crypto');
const { configHome } = require('./init-private-input');
const { restrictWindows } = require('./windows-permissions');

const PACKAGE = '@oneprolabs/hyperbdr-workflow';
const ENDPOINT = 'https://registry.npmjs.org/@oneprolabs%2fhyperbdr-workflow/latest';
const TTL = 24 * 60 * 60 * 1000;
const FAILURE_TTL = 15 * 60 * 1000;
const TIMEOUT = 2000;
const MAX_BYTES = 65536;

function versionParts(value) {
  if (typeof value !== 'string' || value.length > 100 ||
      !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(value)) return null;
  const numbers = value.split(/[+-]/, 1)[0].split('.').map(Number);
  return numbers.every(Number.isSafeInteger) ? numbers : null;
}

function stableVersion(value) {
  return versionParts(value) && /^\d+\.\d+\.\d+$/.test(value);
}

function compareLatest(current, latest) {
  const left = versionParts(current);
  if (!left || !stableVersion(latest)) return 'unknown';
  const right = versionParts(latest);
  for (let i = 0; i < 3; i++) {
    if (left[i] < right[i]) return 'update-available';
    if (left[i] > right[i]) return 'ahead';
  }
  return current.split('+')[0].includes('-') ? 'update-available' : 'up-to-date';
}

function upgradeCommand(version) {
  return stableVersion(version)
    ? `npx --prefer-online ${PACKAGE}@${version} update --yes` : null;
}

function fetchLatest({ timeout = TIMEOUT, transport = https.get } = {}) {
  return new Promise((resolve, reject) => {
    let request;
    let response;
    let finished = false;
    const finish = (error, value) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (error) {
        reject(new Error('npm latest query unavailable'));
        response?.destroy();
        request?.destroy();
      } else resolve(value);
    };
    // A wall-clock deadline also bounds DNS/TLS setup, unlike a socket timeout.
    const timer = setTimeout(() => finish(true), timeout);
    try {
      request = transport(ENDPOINT, {
        headers: { accept: 'application/json', 'accept-encoding': 'identity' },
        agent: false,
      }, incoming => {
        response = incoming;
        if (incoming.statusCode !== 200 || incoming.headers['content-encoding'] ||
            Number(incoming.headers['content-length']) > MAX_BYTES) {
          finish(true);
          return;
        }
        const chunks = [];
        let size = 0;
        incoming.on('error', () => finish(true));
        incoming.on('aborted', () => finish(true));
        incoming.on('data', chunk => {
          size += chunk.length;
          if (size > MAX_BYTES) finish(true);
          else chunks.push(chunk);
        });
        incoming.on('end', () => {
          try {
            const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            if (value.name !== PACKAGE || !stableVersion(value.version)) throw new Error();
            finish(null, value.version);
          } catch { finish(true); }
        });
      });
      request.on('error', () => finish(true));
      if (finished) request.destroy();
    } catch { finish(true); }
  });
}

function safeCache(env) {
  const home = configHome(env);
  if (!path.isAbsolute(home)) throw new Error('Update cache requires an absolute configuration home');
  const plugin = path.resolve(__dirname, '..');
  const relative = path.relative(plugin, home);
  if (relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))) {
    throw new Error('Update cache must be outside the payload');
  }
  const file = path.join(home, 'npm-update-cache.json');
  let current = path.parse(file).root;
  for (const part of file.slice(current.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    try {
      if (fs.lstatSync(current).isSymbolicLink()) throw new Error('Unsafe update cache path');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  return file;
}

function readCache(file, now) {
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 4096 ||
        (process.platform !== 'win32' && (stat.mode & 0o077))) return null;
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (value.schema !== 1 || !Number.isSafeInteger(value.checkedAt) ||
        value.checkedAt < 0 || value.checkedAt > now ||
        !(value.latest === null || stableVersion(value.latest))) return null;
    const ttl = value.latest === null ? FAILURE_TTL : TTL;
    return now - value.checkedAt < ttl ? value : null;
  } catch { return null; }
}

function writeCache(file, value, env) {
  const temporary = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    safeCache(env);
    fs.closeSync(fs.openSync(temporary, 'wx', 0o600));
    restrictWindows(temporary);
    fs.writeFileSync(temporary, JSON.stringify(value) + '\n', { flag: 'r+' });
    fs.renameSync(temporary, file);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

async function checkUpdate({ currentVersion, force = false, env = process.env,
  now = Date.now(), query = fetchLatest } = {}) {
  const result = { package: PACKAGE, currentVersion: currentVersion || null,
    latestVersion: null, status: 'unknown', checkedAt: null, cached: false,
    upgradeCommand: null };
  if (env.HYPERBDR_UPDATE_CHECK === '0') return { ...result, disabled: true };
  let file;
  try { file = safeCache(env); } catch {
    return { ...result, reason: 'unsafe-cache' };
  }
  let record = force ? null : readCache(file, now);
  if (record) result.cached = true;
  else {
    let latest = null;
    try {
      const value = await query();
      if (stableVersion(value)) latest = value;
    } catch { /* Offline operation must not block workflows. */ }
    record = { schema: 1, checkedAt: now, latest };
    try { writeCache(file, record, env); } catch { /* Cache persistence is optional. */ }
  }
  const status = compareLatest(currentVersion, record.latest);
  return { ...result, latestVersion: record.latest, status,
    checkedAt: new Date(record.checkedAt).toISOString(),
    upgradeCommand: status === 'update-available' ? upgradeCommand(record.latest) : null,
    ...(record.latest === null ? { reason: 'registry-unavailable' } : {}) };
}

async function remind(options = {}) {
  try {
    const currentVersion = require('../.codex-plugin/plugin.json').version;
    const result = await checkUpdate({ currentVersion, ...options });
    if (result.status === 'update-available' && !result.cached) {
      console.error(`HyperBDR plugin ${currentVersion}: npm latest is ${result.latestVersion}. After active conversations finish, run: ${result.upgradeCommand}`);
    }
    return result;
  } catch { return null; }
}

module.exports = { checkUpdate, compareLatest, fetchLatest, upgradeCommand, remind, TTL, FAILURE_TTL };
