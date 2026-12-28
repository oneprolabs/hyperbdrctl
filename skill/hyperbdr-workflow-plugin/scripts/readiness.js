#!/usr/bin/env node
'use strict';

const { spawn } = require('node:child_process');
const { connectionEnvironment } = require('./connection-settings');
const {
  resolveWorkflowBinary, isolatedEnvironment,
} = require('./wait-resource');

const PAGE_SIZE = 100;
const MAX_PAGES = 50;
const MAX_ROWS = 5000;
const MAX_PAGE_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_BYTES = 32 * 1024 * 1024;
const COMMAND_TIMEOUT_MS = 180000;
const COMMAND_KILL_GRACE_MS = 2000;
const HEARTBEAT_MS = 30000;

const CHANNELS = Object.freeze([
  Object.freeze({ name: 'host', group: 'host', listKey: 'hosts' }),
  Object.freeze({ name: 'cloud-account', group: 'cloud-account', listKey: 'cloud_accounts' }),
  Object.freeze({ name: 'cloud-sync-gateway', group: 'cloud-sync-gateway', listKey: 'storages' }),
  Object.freeze({ name: 'oss', group: 'oss', listKey: 'storages' }),
]);
const CHANNEL_BY_NAME = new Map(CHANNELS.map(channel => [channel.name, channel]));
const CONFIG_ARGV = Object.freeze(['config', 'check', '-o', 'json']);

class ReadinessError extends Error {
  constructor(kind, message) {
    super(message);
    this.name = 'ReadinessError';
    this.kind = kind;
  }
}

const failed = message => new ReadinessError('failed', message);
const incomplete = message => new ReadinessError('incomplete', message);
const validIdentifier = value =>
  typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(value);

function buildListArgv(channelName, page) {
  const channel = CHANNEL_BY_NAME.get(channelName);
  if (!channel || !Number.isSafeInteger(page) || page < 1 ||
      page > MAX_PAGES) {
    throw new Error('Invalid readiness query.');
  }
  return [channel.group, 'list', '--page', String(page),
    '--page-size', String(PAGE_SIZE), '-o', 'json'];
}

function parseObject(stdout) {
  const text = Buffer.isBuffer(stdout) ? stdout.toString('utf8')
    : typeof stdout === 'string' ? stdout : '';
  if (!text.trim()) throw failed('Readiness output is empty.');
  let parsed;
  try { parsed = JSON.parse(text); }
  catch { throw failed('Readiness output is invalid JSON.'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw failed('Readiness output is not an object.');
  }
  return parsed;
}

function parseConfigOutput(stdout) {
  const parsed = parseObject(stdout);
  if (parsed.status !== 'ok') throw failed('Configuration is not ready.');
  return true;
}

function rowIdentifier(row) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) {
    throw failed('Inventory row is invalid.');
  }
  if (validIdentifier(row.id)) return row.id;
  if (validIdentifier(row.uuid)) return row.uuid;
  throw failed('Inventory row has no valid identifier.');
}

function optionalInteger(value, minimum, maximum, label) {
  if (value === undefined || value === null) return null;
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw failed(`Inventory ${label} is invalid.`);
  }
  return value;
}

function parsePageOutput(stdout, channelName) {
  const channel = CHANNEL_BY_NAME.get(channelName);
  if (!channel) throw failed('Unsupported readiness channel.');
  const parsed = parseObject(stdout);
  if (parsed.code !== '00000000') {
    throw failed('Inventory response code is not successful.');
  }
  if (!parsed.data || typeof parsed.data !== 'object' || Array.isArray(parsed.data)) {
    throw failed('Inventory response data is invalid.');
  }
  const rows = parsed.data[channel.listKey];
  if (!Array.isArray(rows) || rows.length > PAGE_SIZE) {
    throw failed('Inventory list is invalid.');
  }
  let pageSize = optionalInteger(parsed.data.page_size, 1, PAGE_SIZE, 'page size');
  const alternatePageSize = optionalInteger(parsed.data.pageSize, 1, PAGE_SIZE, 'page size');
  if (pageSize !== null && alternatePageSize !== null && pageSize !== alternatePageSize) {
    throw failed('Inventory page size is inconsistent.');
  }
  pageSize ??= alternatePageSize;
  if (pageSize !== null && rows.length > pageSize) {
    throw failed('Inventory page exceeds its declared size.');
  }
  const total = optionalInteger(
    parsed.data.total, 0, Number.MAX_SAFE_INTEGER, 'total');
  const ids = rows.map(rowIdentifier);
  return { ids, total, pageSize };
}

function outputBytes(result) {
  if (Number.isSafeInteger(result?.bytes) && result.bytes >= 0) return result.bytes;
  const stdout = Buffer.isBuffer(result?.stdout) ? result.stdout
    : typeof result?.stdout === 'string' ? Buffer.from(result.stdout, 'utf8') : Buffer.alloc(0);
  return stdout.length;
}

function configSucceeded(result, maxBytes) {
  if (!result || result.status !== 0 || result.signal ||
      outputBytes(result) > maxBytes) return false;
  try { return parseConfigOutput(result.stdout); }
  catch { return false; }
}

async function collectChannel(channelName, options = {}) {
  const channel = CHANNEL_BY_NAME.get(channelName);
  if (!channel) throw new Error('Unsupported readiness channel.');
  const run = options.run;
  if (typeof run !== 'function') throw new Error('Readiness runner is required.');
  const maxPages = options.maxPages ?? MAX_PAGES;
  const maxRows = options.maxRows ?? MAX_ROWS;
  const maxPageBytes = options.maxPageBytes ?? MAX_PAGE_BYTES;
  const maxTotalBytes = options.maxTotalBytes ?? MAX_TOTAL_BYTES;
  const seen = new Set();
  let declaredTotal = null;
  let totalBytes = 0;
  let page = 0;
  try {
    while (page < maxPages) {
      page++;
      let result;
      try { result = await run(buildListArgv(channelName, page)); }
      catch (error) {
        if (error?.kind === 'incomplete') {
          return { status: 'incomplete', count: seen.size };
        }
        throw failed('Inventory command failed.');
      }
      if (!result || result.status !== 0 || result.signal) {
        throw failed('Inventory command failed.');
      }
      const pageBytes = outputBytes(result);
      totalBytes += pageBytes;
      if (pageBytes > maxPageBytes || totalBytes > maxTotalBytes) {
        return { status: 'incomplete', count: seen.size };
      }
      const parsed = parsePageOutput(result.stdout, channelName);
      if (parsed.total !== null) {
        if (declaredTotal === null) declaredTotal = parsed.total;
        else if (declaredTotal !== parsed.total) {
          throw failed('Inventory total changed between pages.');
        }
      }
      if (new Set(parsed.ids).size !== parsed.ids.length) {
        throw failed('Inventory contains duplicate identifiers.');
      }
      if (parsed.ids.some(id => seen.has(id))) {
        throw failed('Inventory contains duplicate identifiers.');
      }
      const remaining = Math.max(0, maxRows - seen.size);
      if (parsed.ids.length > remaining) {
        for (const id of parsed.ids.slice(0, remaining)) seen.add(id);
        return { status: 'incomplete', count: seen.size };
      }
      for (const id of parsed.ids) seen.add(id);
      if (declaredTotal !== null && seen.size > declaredTotal) {
        throw failed('Inventory count exceeds its declared total.');
      }
      if (declaredTotal !== null && declaredTotal > maxRows) {
        return { status: 'incomplete', count: seen.size };
      }
      if (declaredTotal !== null && seen.size === declaredTotal) {
        return { status: 'complete', count: seen.size };
      }
      if (parsed.ids.length === 0) {
        if (declaredTotal !== null && seen.size < declaredTotal) {
          return { status: 'incomplete', count: seen.size };
        }
        return { status: 'complete', count: seen.size };
      }
      if (declaredTotal === null &&
          parsed.ids.length < (parsed.pageSize ?? PAGE_SIZE)) {
        return { status: 'complete', count: seen.size };
      }
    }
    return { status: 'incomplete', count: seen.size };
  } catch (error) {
    return {
      status: error?.kind === 'incomplete' ? 'incomplete' : 'failed',
      count: seen.size,
    };
  }
}

async function runReadiness({ run } = {}) {
  if (typeof run !== 'function') throw new Error('Readiness runner is required.');
  const counts = Object.fromEntries(CHANNELS.map(channel => [channel.name, 0]));
  let config;
  try { config = await run([...CONFIG_ARGV]); }
  catch { config = null; }
  if (!configSucceeded(config, MAX_PAGE_BYTES)) {
    return {
      ready: false,
      counts,
      complete: [],
      incomplete: [],
      failed: ['configuration'],
    };
  }
  const results = await Promise.all(CHANNELS.map(async channel => ({
    name: channel.name,
    ...await collectChannel(channel.name, { run }),
  })));
  const complete = [];
  const incompleteChannels = [];
  const failedChannels = [];
  for (const result of results) {
    counts[result.name] = result.count;
    if (result.status === 'complete') complete.push(result.name);
    else if (result.status === 'incomplete') incompleteChannels.push(result.name);
    else failedChannels.push(result.name);
  }
  return {
    ready: complete.length === CHANNELS.length &&
      incompleteChannels.length === 0 && failedChannels.length === 0,
    counts,
    complete,
    incomplete: incompleteChannels,
    failed: failedChannels,
  };
}

function captureCommand(binary, argv, env, options = {}) {
  const maxBytes = options.maxBytes ?? MAX_PAGE_BYTES;
  const timeoutMs = options.timeoutMs ?? COMMAND_TIMEOUT_MS;
  const killGraceMs = Number.isSafeInteger(options.killGraceMs) &&
    options.killGraceMs >= 0 ? options.killGraceMs : COMMAND_KILL_GRACE_MS;
  const spawnImpl = options.spawnImpl ?? spawn;
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawnImpl(binary, argv, {
        env, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
      });
    } catch {
      reject(failed('Cannot start the workflow CLI.'));
      return;
    }
    let settled = false;
    let bytes = 0;
    let timedOut = false;
    let overflow = false;
    let timer = null;
    let forceTimer = null;
    const chunks = [];
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(forceTimer);
      if (error) reject(error);
      else resolve(value);
    };
    const terminate = () => {
      try { child.kill('SIGTERM'); } catch {}
      if (forceTimer) return;
      forceTimer = setTimeout(() => {
        try { child.kill('SIGKILL'); } catch {}
        finish(incomplete(timedOut
          ? 'Readiness command timed out.'
          : 'Readiness output exceeds the limit.'));
      }, killGraceMs);
      forceTimer.unref?.();
    };
    timer = setTimeout(() => {
      timedOut = true;
      terminate();
    }, timeoutMs);
    timer.unref?.();
    child.on('error', () => finish(failed('Cannot start the workflow CLI.')));
    child.stdout.on('data', chunk => {
      if (overflow) return;
      bytes += Buffer.byteLength(chunk);
      if (bytes > maxBytes) {
        overflow = true;
        terminate();
        return;
      }
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    child.on('close', (status, signal) => {
      if (timedOut) return finish(incomplete('Readiness command timed out.'));
      if (overflow) return finish(incomplete('Readiness output exceeds the limit.'));
      finish(null, {
        status: status ?? 1,
        signal,
        stdout: Buffer.concat(chunks).toString('utf8'),
        bytes,
      });
    });
  });
}

function ageLabel(seconds) {
  const value = Math.max(0, Math.floor(seconds));
  return value < 60 ? `${value}s` : `${Math.floor(value / 60)}m ${value % 60}s`;
}

function formatProgress(kind, elapsedSeconds = 0) {
  const prefix = `[HyperBDR ${ageLabel(elapsedSeconds)}]`;
  if (kind === 'ready') return `${prefix} Readiness inventory complete. No changes were submitted.`;
  if (kind === 'incomplete') {
    return `${prefix} Readiness inventory is incomplete. No changes were submitted; inspect the reported channels.`;
  }
  if (kind === 'failed') {
    return `${prefix} Readiness check failed. No changes were submitted; inspect the reported channels.`;
  }
  return `${prefix} Read-only inventory in progress; no changes will be submitted.`;
}

async function main() {
  const binary = await resolveWorkflowBinary();
  const baseEnv = isolatedEnvironment();
  const startedAt = Date.now();
  const heartbeat = setInterval(() => {
    const elapsed = Math.floor((Date.now() - startedAt) / 1000);
    process.stderr.write(`${formatProgress('running', elapsed)}\n`);
  }, HEARTBEAT_MS);
  heartbeat.unref?.();
  try {
    const result = await runReadiness({
      run: argv => captureCommand(
        binary, argv, connectionEnvironment(argv, baseEnv)),
    });
    process.stdout.write(`${JSON.stringify(result)}\n`);
    const kind = result.ready ? 'ready' : result.failed.length ? 'failed' : 'incomplete';
    process.stderr.write(`${formatProgress(kind, Math.floor((Date.now() - startedAt) / 1000))}\n`);
    process.exitCode = result.ready ? 0 : result.failed.length ? 1 : 2;
  } finally {
    clearInterval(heartbeat);
  }
}

if (require.main === module) main().catch(() => {
  process.stderr.write('Cannot run the read-only readiness check. Check the workflow pin and private configuration; no changes were submitted.\n');
  process.exitCode = 1;
});

module.exports = {
  CHANNELS, CONFIG_ARGV, PAGE_SIZE, MAX_PAGES, MAX_ROWS, MAX_PAGE_BYTES,
  MAX_TOTAL_BYTES, COMMAND_TIMEOUT_MS, COMMAND_KILL_GRACE_MS, ReadinessError, buildListArgv,
  parseConfigOutput, parsePageOutput, collectChannel, runReadiness,
  captureCommand, formatProgress,
};
