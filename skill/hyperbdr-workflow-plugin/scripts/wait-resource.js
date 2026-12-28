#!/usr/bin/env node
'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { parseArgs } = require('node:util');
const { createManager } = require('./cli-manager');
const { configHome } = require('./init-private-input');
const { connectionEnvironment } = require('./connection-settings');

const MAX_STDOUT_BYTES = 8 * 1024 * 1024;
const MAX_IDS = 50;
const DEFAULT_TIMEOUT_SECONDS = 1800;
const MAX_TIMEOUT_SECONDS = 3600;
const DEFAULT_INTERVAL_SECONDS = 30;
const MAX_INTERVAL_SECONDS = 60;
const identifier = value =>
  typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(value);

const RESOURCES = Object.freeze({
  host: {
    prefix: ['host', 'wait'],
    operations: new Set(['sync', 'boot', 'clean', 'deregister', 'stop-sync']),
    multiple: true,
    taskId: true,
    label: 'host operation',
    operation: options => options.operation,
  },
  'cloud-sync-gateway': {
    prefix: ['cloud-sync-gateway', 'wait'],
    operation: () => 'create-cloud-sync-gateway',
    label: 'cloud-sync-gateway readiness',
  },
  oss: {
    prefix: ['oss', 'wait'],
    operation: () => 'create-oss',
    label: 'object-storage readiness',
  },
  'transition-host': {
    prefix: ['transition-host', 'wait'],
    operation: () => 'create-common-gateway',
    label: 'transition-host readiness',
  },
});

const KNOWN_STATUSES = new Set([
  'available', 'active', 'ready', 'success', 'succeeded', 'successful',
  'completed', 'done', 'finished', 'attached', 'in-use', 'in_use', 'online',
  'normal', 'ok', 'valid', 'enabled', 'creating', 'checking', 'verifying',
  'pending', 'running', 'doing', 'processing', 'initializing', 'queued',
  'in_progress', 'progress', 'failed', 'failure', 'error', 'invalid', 'denied',
  'expired', 'exception', 'unavailable', 'stopped', 'cancelled', 'canceled',
  'aborted', 'not_found', 'not_boot', 'sync_doing', 'sync_stopping',
  'sync_stopped', 'sync_snapshot_done', 'boot_doing', 'boot_done', 'clean_doing',
  'clean_done', 'host_register_done', 'host_unregister_done',
]);

function strictInteger(value, name, fallback, minimum, maximum) {
  const text = value === undefined ? String(fallback) : value;
  if (typeof text !== 'string' || !/^(0|[1-9]\d*)$/.test(text)) {
    throw new Error(`Invalid ${name}.`);
  }
  const parsed = Number(text);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(`Invalid ${name}.`);
  }
  return parsed;
}

function validateOptions(values) {
  const resource = values.resource;
  const definition = RESOURCES[resource];
  if (!definition) throw new Error('Unsupported resource.');
  const rawIds = [];
  if (values.id !== undefined) rawIds.push(values.id);
  if (values.ids !== undefined) {
    if (!definition.multiple || typeof values.ids !== 'string') throw new Error('Invalid resource IDs.');
    rawIds.push(...values.ids.split(',').map(value => value.trim()));
  }
  if (rawIds.length < 1 || rawIds.length > MAX_IDS ||
      !rawIds.every(identifier) || new Set(rawIds).size !== rawIds.length) {
    throw new Error('Invalid resource IDs.');
  }
  let operation = null;
  if (definition.operations) {
    if (typeof values.operation !== 'string' || !definition.operations.has(values.operation)) {
      throw new Error('Invalid wait operation.');
    }
    operation = values.operation;
  } else if (values.operation !== undefined) {
    throw new Error('Unexpected wait operation.');
  }
  let storageType = null;
  if (resource === 'transition-host') {
    if (!['block', 'object'].includes(values['storage-type'])) {
      throw new Error('Invalid transition-host storage type.');
    }
    storageType = values['storage-type'];
  } else if (values['storage-type'] !== undefined) {
    throw new Error('Unexpected storage type.');
  }
  return {
    resource,
    ids: rawIds,
    operation,
    storageType,
    expectedOperation: definition.operation({ operation }),
    timeoutSeconds: strictInteger(values['timeout-seconds'], 'timeout', DEFAULT_TIMEOUT_SECONDS, 1,
      MAX_TIMEOUT_SECONDS),
    intervalSeconds: strictInteger(values['interval-seconds'], 'interval', DEFAULT_INTERVAL_SECONDS, 1,
      MAX_INTERVAL_SECONDS),
  };
}

function buildArgv(options) {
  const definition = RESOURCES[options.resource];
  if (!definition) throw new Error('Unsupported resource.');
  const argv = [...definition.prefix];
  if (options.ids.length === 1) argv.push('--id', options.ids[0]);
  else {
    if (!definition.multiple) throw new Error('Too many resource IDs.');
    argv.push('--ids', options.ids.join(','));
  }
  if (options.resource === 'host') argv.push('--operation', options.operation);
  if (options.resource === 'transition-host') {
    argv.push('--storage-type', options.storageType);
  }
  argv.push('--interval-seconds', String(options.intervalSeconds),
    '--timeout-seconds', String(options.timeoutSeconds), '-o', 'json');
  return argv;
}

function normalizeStatus(value) {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return KNOWN_STATUSES.has(normalized) ? normalized : 'unknown';
}

function normalizeResult(value) {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (normalized === 'success' || normalized === 'failed') return normalized;
  if (normalized === 'timeout' || normalized === 'pending') return 'pending';
  return 'unknown';
}

function normalizeRows(value, options) {
  const definition = RESOURCES[options.resource];
  if (!definition || !Array.isArray(value) || value.length !== options.ids.length) {
    throw new Error('Wait output is incomplete.');
  }
  const requested = new Set(options.ids);
  const byId = new Map();
  for (const row of value) {
    if (!row || typeof row !== 'object' || Array.isArray(row) ||
        !identifier(row.id) || !requested.has(row.id) || byId.has(row.id)) {
      throw new Error('Wait output contains an unverified resource row.');
    }
    if (row.operation !== options.expectedOperation) {
      throw new Error('Wait output contains an unexpected operation.');
    }
    const normalized = {
      id: row.id,
      operation: options.expectedOperation,
      result: normalizeResult(row.result),
      status: normalizeStatus(row.status),
      display_status: normalizeStatus(row.display_status),
      elapsed_seconds: Number.isSafeInteger(row.elapsed_seconds) && row.elapsed_seconds >= 0
        ? row.elapsed_seconds : null,
    };
    if (definition.taskId) {
      normalized.task_id = identifier(row.task_id) ? row.task_id : null;
    }
    byId.set(row.id, normalized);
  }
  if (byId.size !== options.ids.length) throw new Error('Wait output is incomplete.');
  return options.ids.map(id => byId.get(id));
}

function parseWaitOutput(stdout, options) {
  const text = typeof stdout === 'string' ? stdout : '';
  if (!text.trim() || Buffer.byteLength(text, 'utf8') > MAX_STDOUT_BYTES) {
    throw new Error('Wait output is unavailable or too large.');
  }
  let parsed;
  try { parsed = JSON.parse(text); }
  catch { throw new Error('Wait output is not valid JSON.'); }
  return normalizeRows(parsed, options);
}

function aggregateExitCode(rows, childCode = 1) {
  if (!Array.isArray(rows) || rows.length === 0) return 1;
  if (rows.some(row => row.result === 'failed' || row.result === 'unknown')) return 1;
  if (rows.every(row => row.result === 'pending')) return 2;
  if (rows.every(row => row.result === 'success') && childCode === 0) return 0;
  return 1;
}

function ageLabel(seconds) {
  const value = Math.max(0, Math.floor(seconds));
  return value < 60 ? `${value}s` : `${Math.floor(value / 60)}m ${value % 60}s`;
}

function formatProgress(event) {
  const prefix = `[HyperBDR ${ageLabel(event.elapsedSeconds)}]`;
  if (event.kind === 'started') {
    return `${prefix} Waiting for ${event.label}; read-only status polling. No new submission or cancellation was sent.`;
  }
  if (event.kind === 'heartbeat') {
    return `${prefix} Still observing ${event.label}; backend work continues if local monitoring stops.`;
  }
  if (event.kind === 'success') {
    return `${prefix} Observation succeeded. Verify the returned resource state before the next action.`;
  }
  if (event.kind === 'pending') {
    return `${prefix} Observation window ended; status remains pending. Backend work was not cancelled; reuse the original resource ID.`;
  }
  return `${prefix} Observation ended without verified completion${event.interrupted ? ' (interrupted)' : ''}. No retry, cancellation or cleanup was submitted; inspect the original resource.`;
}

function observeWait({
  binary, env, argv, options, signal, heartbeatMs = 30000, spawnImpl = spawn,
  emit = () => {}, now = Date.now, localTimeoutMs,
}) {
  const definition = RESOURCES[options.resource];
  const startedAt = now();
  const safeLocalTimeout = Number.isSafeInteger(localTimeoutMs) && localTimeoutMs > 0
    ? localTimeoutMs : options.timeoutSeconds * 1000 + 15000;
  return new Promise(resolve => {
    let child = null, settled = false, interrupted = false, timedOut = false;
    let overflow = false, spawnFailed = false, forceTimer = null;
    const chunks = [];
    let bytes = 0;
    const elapsedSeconds = () => Math.max(0, Math.floor((now() - startedAt) / 1000));
    const done = result => {
      if (settled) return;
      settled = true;
      clearInterval(heartbeat);
      clearTimeout(killTimer);
      if (forceTimer) clearTimeout(forceTimer);
      signal?.removeEventListener('abort', abort);
      resolve(result);
    };
    const terminate = () => {
      if (!child || settled) return;
      try { child.kill('SIGTERM'); } catch {}
      if (!forceTimer) {
        forceTimer = setTimeout(() => {
          try { child.kill('SIGKILL'); } catch {}
        }, 2000);
        forceTimer.unref?.();
      }
    };
    const abort = () => {
      if (settled) return;
      interrupted = true;
      terminate();
    };
    emit({ kind: 'started', elapsedSeconds: 0, label: definition.label });
    const heartbeat = setInterval(() => emit({
      kind: 'heartbeat', elapsedSeconds: elapsedSeconds(), label: definition.label,
    }), heartbeatMs);
    const killTimer = setTimeout(() => {
      if (settled) return;
      timedOut = true;
      terminate();
    }, safeLocalTimeout);
    if (signal?.aborted) {
      abort();
      done({ rows: [], exitCode: 1, interrupted: true, elapsedSeconds: elapsedSeconds() });
      return;
    }
    signal?.addEventListener('abort', abort, { once: true });
    try {
      child = spawnImpl(binary, argv, {
        env, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
      });
    } catch {
      spawnFailed = true;
      done({ rows: [], exitCode: 1, interrupted: false, elapsedSeconds: elapsedSeconds() });
      return;
    }
    child.on('error', () => {
      spawnFailed = true;
      done({ rows: [], exitCode: 1, interrupted, elapsedSeconds: elapsedSeconds() });
    });
    child.stdout.on('data', chunk => {
      bytes += Buffer.byteLength(chunk);
      if (bytes > MAX_STDOUT_BYTES) {
        overflow = true;
        terminate();
        return;
      }
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    child.on('close', code => {
      if (settled) return;
      let rows = [];
      let exitCode = 1;
      if (!interrupted && !timedOut && !overflow && !spawnFailed && !signal?.aborted) {
        try {
          rows = parseWaitOutput(Buffer.concat(chunks).toString('utf8'), options);
          exitCode = aggregateExitCode(rows, code);
        } catch {
          rows = [];
          exitCode = 1;
        }
      }
      done({ rows, exitCode, interrupted, elapsedSeconds: elapsedSeconds() });
    });
    if (interrupted || signal?.aborted) terminate();
  });
}

async function resolveWorkflowBinary() {
  let binary = process.env.HYPERBDR_WORKFLOW_CLI;
  if (!binary) {
    const lock = process.env.HYPERBDR_WORKFLOW_CLI_LOCK;
    if (!lock || !path.isAbsolute(lock)) {
      throw new Error('Original workflow CLI lock is required.');
    }
    const stat = await fs.lstat(lock);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      throw new Error('Original workflow CLI lock is unavailable.');
    }
    binary = await createManager().ensure({ lockFile: lock });
  }
  if (!path.isAbsolute(binary)) throw new Error('Workflow CLI path must be absolute.');
  return binary;
}

function isolatedEnvironment() {
  const home = configHome();
  const env = {
    ...process.env,
    XDG_CONFIG_HOME: home,
    XDG_CACHE_HOME: path.join(home, 'cache'),
    HYPERBDR_DEBUG: 'false',
  };
  if (process.platform === 'win32') {
    env.APPDATA = home;
    env.LOCALAPPDATA = path.join(home, 'cache');
  } else if (process.platform === 'darwin') {
    env.HOME = path.join(home, 'cli-home');
  }
  return env;
}

async function main() {
  const { values } = parseArgs({ strict: true, options: {
    resource: { type: 'string' },
    id: { type: 'string' },
    ids: { type: 'string' },
    operation: { type: 'string' },
    'storage-type': { type: 'string' },
    'timeout-seconds': { type: 'string', default: String(DEFAULT_TIMEOUT_SECONDS) },
    'interval-seconds': { type: 'string', default: String(DEFAULT_INTERVAL_SECONDS) },
  } });
  const options = validateOptions(values);
  const argv = buildArgv(options);
  const binary = await resolveWorkflowBinary();
  const env = connectionEnvironment(argv, isolatedEnvironment());
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    const result = await observeWait({
      binary, env, argv, options, signal: controller.signal,
      emit: event => console.error(formatProgress(event)),
    });
    if (result.rows.length) console.log(JSON.stringify(result.rows));
    const kind = result.exitCode === 0 ? 'success' : result.exitCode === 2 ? 'pending' : 'failed';
    console.error(formatProgress({
      kind, elapsedSeconds: result.elapsedSeconds, label: RESOURCES[options.resource].label,
      interrupted: result.interrupted,
    }));
    process.exitCode = result.exitCode;
  } finally {
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
  }
}

if (require.main === module) main().catch(() => {
  console.error('Cannot observe the original resource safely. Check the ID, workflow pin and private configuration; no retry, cancellation or cleanup was submitted.');
  process.exitCode = 1;
});

module.exports = {
  RESOURCES, KNOWN_STATUSES, validateOptions, buildArgv, normalizeStatus, normalizeResult,
  normalizeRows, parseWaitOutput, aggregateExitCode, formatProgress, observeWait,
  resolveWorkflowBinary, isolatedEnvironment,
};
