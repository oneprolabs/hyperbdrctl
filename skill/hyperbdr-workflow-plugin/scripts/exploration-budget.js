'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { readJSON, writeJSON, digest } = require('./product-context');
const { readState } = require('./workflow-state');
const { commandPolicy, assertEnvironment, flagValues } = require('./command-policy');
const { backendFailure } = require('./failure-diagnostics');
const { sha256File } = require('./file-digest');

const MAX_DISPATCHES = 12;
const MAX_ELAPSED_MS = 10 * 60 * 1000;
const LOCK_WAIT = new Int32Array(new SharedArrayBuffer(4));
const DEPENDENCIES = ['boot-loader-image-id', 'image-id', 'flavor-id',
  'network-id', 'subnet-id', 'system-disk-type-id'];
function exploration(args) {
  const policy = commandPolicy(args);
  if (policy.kind !== 'read') return null;
  if (policy.route === 'cloud-sync-gateway create') return 'preview';
  return ['cloud-resource fetch', 'cloud-sync-gateway resources', 'cloud-sync-gateway subnet-config']
    .includes(policy.route) ? 'discovery' : null;
}
function failureDependency(result) {
  if (!result.error && result.status === 0 && !result.signal &&
      !backendFailure(result.stdout) && !backendFailure(result.stderr)) return null;
  const text = `${result.stdout || ''}\n${result.stderr || ''}`;
  return DEPENDENCIES.find(name =>
    new RegExp(`(?:^|[^a-z-])${name}: no candidates available(?:$|[^a-z])`).test(text)) || null;
}
function createBudget(cli, args, env) {
  if (env.HYPERBDR_WORKFLOW_EXPLORATION_BUDGET === '0' || !env.HYPERBDR_WORKFLOW_SESSION) return null;
  try {
    const kind = exploration(args);
    if (!kind) return null;
    const session = env.HYPERBDR_WORKFLOW_SESSION;
    const file = `${session}.exploration-budget.json`;
    const relative = path.relative(path.resolve(__dirname, '..'), file);
    if (!path.isAbsolute(file) || !(relative === '..' || relative.startsWith(`..${path.sep}`) ||
        path.isAbsolute(relative))) return null;
    const state = readState(session);
    if (state.fields.provider?.status !== 'verified' || state.fields.provider.value !== 'huawei' ||
        state.fields.storageMode?.status !== 'verified' || state.fields.storageMode.value !== 'block' ||
        state.paused || Object.values(state.attempts).some(row =>
          ['submitting', 'submitted', 'unknown'].includes(row.status))) return null;
    const cliDigest = sha256File(cli);
    assertEnvironment(state, cliDigest, env);
    const revision = digest(state);
    const scope = digest({ revision, cli, cliDigest,
      account: flagValues(args, '--cloud-account-id'),
      region: flagValues(args, '--region-id'), zone: flagValues(args, '--zone-id'),
      env: Object.fromEntries(
      Object.entries(env).filter(([key]) => key.startsWith('HYPERBDR_') &&
        !['HYPERBDR_WORKFLOW_DISCOVERY_CACHE', 'HYPERBDR_WORKFLOW_DISCOVERY_REFRESH',
          'HYPERBDR_WORKFLOW_TIMING', 'HYPERBDR_WORKFLOW_EXPLORATION_BUDGET'].includes(key))) });
    const current = () => digest(readState(session)) === revision;
    const empty = () => ({ schema: 1, scope, dispatches: 0, elapsedMs: 0, dependency: null });
    const read = () => {
      let row;
      try { row = readJSON(file); } catch (error) {
        if (error.code === 'ENOENT') return empty();
        throw error;
      }
      if (row.schema !== 1 || row.scope !== scope) return empty();
      if (!Number.isSafeInteger(row.dispatches) || row.dispatches < 0 ||
          !Number.isSafeInteger(row.elapsedMs) || row.elapsedMs < 0 ||
          !(row.dependency === null || (DEPENDENCIES.includes(row.dependency?.name) &&
            /^[a-f0-9]{64}$/.test(row.dependency.selection)))) throw new Error('Invalid budget record');
      return row;
    };
    const locked = operation => {
      const lock = `${file}.lock`;
      const deadline = Date.now() + 2000;
      let fd;
      while (fd === undefined) {
        try { fd = fs.openSync(lock, 'wx', 0o600); } catch (error) {
          if (error.code !== 'EEXIST') throw error;
          if (Date.now() >= deadline) return { blocked: 'budget-busy' };
          Atomics.wait(LOCK_WAIT, 0, 0, 5);
        }
      }
      try {
        // The lock is empty; private record ACLs are handled by writeJSON.
        return current() ? operation() : null;
      } finally {
        fs.closeSync(fd);
        fs.unlinkSync(lock);
      }
    };
    let reserved = false;
    return {
      reserve() {
        try {
          return locked(() => {
            const row = read();
            if (kind === 'preview' && row.dependency &&
                row.dependency.selection === digest(flagValues(args, `--${row.dependency.name}`))) {
              return { blocked: 'unchanged-preview-dependency' };
            }
            if (row.dispatches >= MAX_DISPATCHES) return { blocked: 'dispatch-limit' };
            if (row.elapsedMs >= MAX_ELAPSED_MS) return { blocked: 'elapsed-limit' };
            row.dispatches++;
            writeJSON(file, row);
            reserved = true;
            return { admitted: true };
          });
        } catch { return { unavailable: true }; }
      },
      complete(result, elapsedMs) {
        if (!reserved) return;
        reserved = false;
        try {
          return locked(() => {
            const row = read();
            row.elapsedMs += Math.max(0, Math.min(MAX_ELAPSED_MS, Math.floor(elapsedMs) || 0));
            if (kind === 'preview') {
              const dependency = failureDependency(result);
              if (dependency) row.dependency = { name: dependency,
                selection: digest(flagValues(args, `--${dependency}`)) };
              else if (!result.error && result.status === 0 && !result.signal &&
                  !backendFailure(result.stdout) && !backendFailure(result.stderr)) row.dependency = null;
            }
            writeJSON(file, row);
          });
        } catch { /* Budget evidence must not replace the original CLI outcome. */ }
      },
    };
  } catch { return null; }
}

module.exports = { createBudget, exploration, failureDependency, MAX_DISPATCHES, MAX_ELAPSED_MS };
