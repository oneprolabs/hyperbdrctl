#!/usr/bin/env node
'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { parseArgs } = require('node:util');
const { createManager } = require('./cli-manager');
const { configHome } = require('./init-private-input');

const ACTIVE = new Set(['creating', 'checking', 'verifying', 'pending', 'running',
  'doing', 'processing', 'initializing', 'queued', 'in_progress']);
const READY = new Set(['available', 'active', 'ready', 'success', 'succeeded', 'done']);
const TASK_DONE = new Set(['done', 'success', 'succeeded', 'successful', 'completed']);
const FAILED = new Set(['failed', 'failure', 'error', 'invalid', 'denied', 'unavailable']);
const STOPPED = new Set(['stopped', 'cancelled', 'canceled', 'aborted']);
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(value);
const status = value => {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return [...ACTIVE, ...READY, ...TASK_DONE, ...FAILED, ...STOPPED].includes(normalized) ? normalized : 'unknown';
};
const count = value => /^(0|[1-9]\d*)$/.test(String(value)) && Number.isSafeInteger(Number(value))
  ? Number(value) : null;

function snapshot(account, id, taskId) {
  if (!account || typeof account !== 'object' || (account.uuid || account.id) !== id) {
    throw new Error('Account identity is unverified.');
  }
  const actualTask = account.task_uuid || account.task_id || null;
  if ((actualTask && !identifier(actualTask)) || (taskId && actualTask !== taskId)) {
    throw new Error('Original task identity changed or is missing.');
  }
  return {
    id, taskId: actualTask, accountStatus: status(account.status),
    taskStatus: status(account.task_status), imageCount: count(account.image_uploaded_count),
    storageCount: count(account.storage_num),
  };
}

function outcome(current) {
  if (FAILED.has(current.accountStatus) || FAILED.has(current.taskStatus)) return 'failed';
  if (STOPPED.has(current.accountStatus) || STOPPED.has(current.taskStatus)) return 'stopped';
  if (READY.has(current.accountStatus) && current.taskId && TASK_DONE.has(current.taskStatus)) return 'succeeded';
  return 'pending';
}

function createReporter({ id, taskId = null, startedAt, now = Date.now, emit = () => {} }) {
  let current = null, lastCheckedAt = null, changedAt = now(), attentionSent = false;
  function report(kind, extra = {}) {
    const at = now();
    const event = {
      kind, id, taskId: current?.taskId || taskId,
      elapsedSeconds: Math.max(0, Math.floor((at - startedAt) / 1000)),
      unchangedSeconds: Math.max(0, Math.floor((at - changedAt) / 1000)),
      lastCheckedAt, snapshot: current, ...extra,
    };
    emit(event);
    return event;
  }
  return {
    report,
    observe(next) {
      const changed = JSON.stringify(next) !== JSON.stringify(current);
      lastCheckedAt = new Date(now()).toISOString();
      if (changed) {
        changedAt = now();
        attentionSent = false;
      }
      current = next;
      if (changed) report('changed');
    },
    heartbeat(extra) {
      if (current && !attentionSent && now() - changedAt >= 120000) {
        attentionSent = true;
        report('unchanged', extra);
      } else report('heartbeat', extra);
    },
  };
}

async function monitorAccount({
  id, taskId = null, startedAt = Date.now(), timeoutMs = 180000,
  intervalMs = 15000, heartbeatMs = 30000, fetchAccount, emit,
  now = Date.now, signal,
}) {
  if (!identifier(id) || (taskId && !identifier(taskId)) || !Number.isFinite(startedAt) ||
      startedAt > now() || ![timeoutMs, intervalMs, heartbeatMs].every(value =>
        Number.isSafeInteger(value) && value > 0)) throw new Error('Invalid monitoring options.');
  const reporter = createReporter({ id, taskId, startedAt, now, emit });
  const controller = new AbortController();
  const deadline = now() + timeoutMs;
  let nextCheckAt = now(), checking = true, readErrors = 0, stopReason = 'timeout';
  const abort = () => { stopReason = 'interrupted'; controller.abort(); };
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) abort();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const heartbeat = setInterval(() => reporter.heartbeat({
    checking, nextCheckSeconds: checking ? null : Math.max(0, Math.ceil((nextCheckAt - now()) / 1000)),
  }), heartbeatMs);
  reporter.report('started');
  try {
    while (!controller.signal.aborted && now() < deadline) {
      checking = true;
      try {
        const account = await fetchAccount(controller.signal, Math.max(1, deadline - now()));
        if (controller.signal.aborted) break;
        let current;
        try { current = snapshot(account, id, taskId); }
        catch {
          return reporter.report('pending', { reason: 'identity_unverified' });
        }
        taskId ||= current.taskId;
        reporter.observe(current);
        readErrors = 0;
        const result = outcome(current);
        if (result !== 'pending') return reporter.report(result);
      } catch {
        if (controller.signal.aborted) break;
        readErrors++;
        reporter.report('read_error', { consecutiveErrors: readErrors });
        if (readErrors >= 3) return reporter.report('pending', { reason: 'read_errors' });
      }
      checking = false;
      nextCheckAt = Math.min(now() + intervalMs, deadline);
      await new Promise(resolve => {
        const finish = () => {
          clearTimeout(timer);
          controller.signal.removeEventListener('abort', finish);
          resolve();
        };
        const timer = setTimeout(finish, Math.max(0, nextCheckAt - now()));
        controller.signal.addEventListener('abort', finish, { once: true });
      });
    }
    return reporter.report('pending', { reason: stopReason });
  } finally {
    clearTimeout(timeout);
    clearInterval(heartbeat);
    signal?.removeEventListener('abort', abort);
  }
}

function createReader(binary, env, id, run = execFile) {
  return (signal, remainingMs) => new Promise((resolve, reject) => {
    run(binary, ['cloud-account', 'detail', '--id', id, '-o', 'json'], {
      env, signal, shell: false, windowsHide: true, encoding: 'utf8',
      timeout: Math.min(20000, remainingMs), maxBuffer: 8 * 1024 * 1024,
    }, (error, stdout) => {
      if (error) return reject(new Error('Read-only detail query failed.'));
      try {
        const result = JSON.parse(stdout);
        if (result.code && result.code !== '00000000') throw new Error();
        const account = result.cloud_account || result.data?.cloud_account;
        if (!account) throw new Error();
        resolve(account);
      } catch { reject(new Error('Read-only detail response is unverified.')); }
    });
  });
}

function formatProgress(event) {
  const age = `${Math.floor(event.elapsedSeconds / 60)}m ${event.elapsedSeconds % 60}s`;
  const prefix = `[HyperBDR ${age}]`;
  if (event.kind === 'started') return `${prefix} Checking the existing account and background task; read-only monitoring, no new submission.`;
  if (event.kind === 'read_error') return `${prefix} Unable to refresh status (${event.consecutiveErrors}/3); retaining the last verified observation. No mutation or backend retry was submitted.`;
  if (event.kind === 'pending') return `${prefix} Local monitoring ended (${event.reason}); outcome remains pending verification. The backend task was not cancelled. Resume the original account/task IDs; do not recreate.`;
  if (event.kind === 'succeeded') return `${prefix} Account is ready and its reported background task completed. Verify exact-ID detail/list; this does not prove bucket or data-path readiness.`;
  if (event.kind === 'failed' || event.kind === 'stopped') return `${prefix} Reported terminal state: ${event.kind}. No retry or cleanup was submitted. Inspect the original task before the next action.`;
  const current = event.snapshot;
  const state = current
    ? `Last verified account: ${current.accountStatus}; background task: ${current.taskStatus}; reported images: ${current.imageCount ?? 'unknown'}.`
    : 'No verified status received yet.';
  const next = event.checking ? ' A read-only query is in progress.'
    : Number.isInteger(event.nextCheckSeconds) ? ` Next read in ${event.nextCheckSeconds}s.` : '';
  const unchanged = event.kind === 'unchanged'
    ? ` No reported change for ${event.unchangedSeconds}s; this alone does not prove the task is stuck.` : '';
  return `${prefix} ${state} Last verified check: ${event.lastCheckedAt || 'none'}.${next}${unchanged}`;
}

async function main() {
  const { values } = parseArgs({ options: {
    id: { type: 'string' }, 'task-id': { type: 'string' }, 'started-at': { type: 'string' },
    'timeout-seconds': { type: 'string', default: '180' },
    'interval-seconds': { type: 'string', default: '15' },
  } });
  if (!identifier(values.id) || (values['task-id'] && !identifier(values['task-id']))) {
    throw new Error('An exact account ID and optional original task ID are required.');
  }
  const startedAt = values['started-at'] ? Date.parse(values['started-at']) : Date.now();
  const timeoutMs = Number(values['timeout-seconds']) * 1000;
  const intervalMs = Number(values['interval-seconds']) * 1000;
  if (!Number.isFinite(startedAt) || startedAt > Date.now() ||
      ![timeoutMs, intervalMs].every(value => Number.isSafeInteger(value) && value >= 1000) ||
      timeoutMs > 3600000 || intervalMs > 60000) throw new Error('Invalid monitoring time limits.');
  const home = configHome();
  const env = { ...process.env, XDG_CONFIG_HOME: home, XDG_CACHE_HOME: path.join(home, 'cache'),
    HYPERBDR_DEBUG: 'false' };
  if (process.platform === 'win32') {
    env.APPDATA = home;
    env.LOCALAPPDATA = path.join(home, 'cache');
  } else if (process.platform === 'darwin') env.HOME = path.join(home, 'cli-home');
  let binary = process.env.HYPERBDR_WORKFLOW_CLI;
  if (!binary) {
    const lock = process.env.HYPERBDR_WORKFLOW_CLI_LOCK;
    if (!lock || !path.isAbsolute(lock)) throw new Error('Resume with the original absolute workflow CLI lock.');
    const stat = await fs.lstat(lock);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Original workflow CLI lock is unavailable.');
    binary = await createManager().ensure({ lockFile: lock });
  }
  if (!path.isAbsolute(binary)) throw new Error('Workflow CLI path must be absolute.');
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    const result = await monitorAccount({
      id: values.id, taskId: values['task-id'], startedAt, timeoutMs, intervalMs,
      fetchAccount: createReader(binary, env, values.id), signal: controller.signal,
      emit: event => console.error(formatProgress(event)),
    });
    console.log(JSON.stringify(result));
    process.exitCode = result.kind === 'succeeded' ? 0 : result.kind === 'pending' ? 2 : 1;
  } finally {
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
  }
}

if (require.main === module) main().catch(() => {
  console.error('Cannot monitor the original account safely. Check IDs, workflow pin and private configuration; no create, cancel or cleanup was submitted.');
  process.exitCode = 1;
});

module.exports = { snapshot, outcome, createReporter, monitorAccount, createReader, formatProgress };
