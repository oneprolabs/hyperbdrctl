'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { readJSON, writeJSON, digest } = require('./product-context');
const { readState } = require('./workflow-state');
const { assertEnvironment } = require('./command-policy');
const { backendFailure } = require('./failure-diagnostics');
const { sha256File } = require('./file-digest');

const TTL = 60 * 1000;
const MAX_BYTES = 768 * 1024;
const MAX_RESULT_BYTES = MAX_BYTES / 2;
const MAX_ENTRIES = 16;
const COALESCE_WAIT_MS = 2000;
const LOCK_WAIT = new Int32Array(new SharedArrayBuffer(4));
const VALUES = new Set(['--cloud-account-id', '--region-id', '--zone-id', '--flavor-id',
  '--flavor-vcpus', '--flavor-ram', '--purpose', '--image-type', '--image_type',
  '--fetch-res', '--output', '-o', '--lang', '--timezone']);
const RESOURCES = new Set(['regions', 'zones', 'flavors', 'images',
  'system_volume_types', 'system_disk_types', 'networks', 'subnets', 'security_groups']);

function eligible(args) {
  if (args[0] !== 'cloud-resource' || args[1] !== 'fetch') return false;
  const values = new Map();
  for (let i = 2; i < args.length; i++) {
    const [flag, inline] = args[i].split(/=(.*)/s);
    if (!VALUES.has(flag) || values.has(flag)) return false;
    const value = inline === undefined ? args[++i] : inline;
    if (!value || value.startsWith('-')) return false;
    values.set(flag, value);
  }
  const output = values.get('--output') || values.get('-o');
  return output === 'json' && !(values.has('--output') && values.has('-o')) &&
    Boolean(values.get('--cloud-account-id')) && Boolean(values.get('--fetch-res')) &&
    values.get('--fetch-res').split(',').every(value => RESOURCES.has(value));
}

function successful(result) {
  if (result.error || result.status !== 0 || result.signal ||
      typeof result.stdout !== 'string' || typeof result.stderr !== 'string' || result.stderr !== '' ||
      Buffer.byteLength(result.stdout) > MAX_RESULT_BYTES) return false;
  try {
    const value = JSON.parse(result.stdout);
    return value !== null && typeof value === 'object' && !Array.isArray(value) &&
      !backendFailure(result.stdout);
  } catch { return false; }
}

function createCache(cli, args, env, now = Date.now) {
  if (env.HYPERBDR_WORKFLOW_DISCOVERY_CACHE === '0' || !env.HYPERBDR_WORKFLOW_SESSION ||
      !env.HYPERBDR_API_KEY || !eligible(args)) return null;
  try {
    const file = `${env.HYPERBDR_WORKFLOW_SESSION}.discovery-cache.json`;
    const relative = path.relative(path.resolve(__dirname, '..'), file);
    if (!path.isAbsolute(file) || !(relative === '..' || relative.startsWith(`..${path.sep}`) ||
        path.isAbsolute(relative))) return null;
    const state = readState(env.HYPERBDR_WORKFLOW_SESSION);
    if (state.paused || Object.values(state.attempts).some(row =>
      ['submitting', 'submitted', 'unknown'].includes(row.status))) return null;
    const cliDigest = sha256File(cli);
    assertEnvironment(state, cliDigest, env);
    // Hash the complete session revision and effective configuration, not just
    // the endpoint: changed choices, credentials or consent invalidate evidence.
    const revision = digest(state);
    const scope = digest({ revision, cli, cliDigest, env: Object.fromEntries(
      Object.entries(env).filter(([key]) => key.startsWith('HYPERBDR_') &&
        !['HYPERBDR_WORKFLOW_DISCOVERY_CACHE', 'HYPERBDR_WORKFLOW_DISCOVERY_REFRESH',
          'HYPERBDR_WORKFLOW_TIMING'].includes(key))) });
    const key = digest(args);
    const freshRevision = () => digest(readState(env.HYPERBDR_WORKFLOW_SESSION)) === revision;
    const read = () => {
      try {
        const value = readJSON(file);
        if (value.schema === 1 && value.scope === scope && Array.isArray(value.entries) &&
            value.entries.length <= MAX_ENTRIES) return value.entries;
      } catch { /* Missing or invalid cache is a live-query miss. */ }
      return [];
    };
    const persist = entries => {
      if (freshRevision()) writeJSON(file, { schema: 1, scope, entries });
    };
    const locked = operation => {
      const lock = `${file}.lock`;
      const deadline = performance.now() + 2000;
      let fd;
      while (fd === undefined) {
        try { fd = fs.openSync(lock, 'wx', 0o600); } catch (error) {
          if (error.code !== 'EEXIST' || performance.now() >= deadline) throw error;
          Atomics.wait(LOCK_WAIT, 0, 0, 5);
        }
      }
      try { return operation(); } finally {
        fs.closeSync(fd);
        fs.unlinkSync(lock);
      }
    };
    const unexpired = (entry, time) => entry && Number.isSafeInteger(entry.savedAt) &&
      entry.savedAt <= time && time - entry.savedAt < TTL;
    let generation;
    let refreshStarted = false;
    let persistenceDisabled = false;
    const refresh = env.HYPERBDR_WORKFLOW_DISCOVERY_REFRESH === '1';
    const cache = {
      load() {
        try {
          if (!freshRevision()) return null;
          if (refresh) {
            if (!refreshStarted) {
              locked(() => {
                generation = crypto.randomUUID();
                persist([...read().filter(entry => entry.key !== key),
                  { key, generation, savedAt: now() }].slice(-MAX_ENTRIES));
              });
              refreshStarted = true;
            }
            return null;
          }
          const time = now();
          const entry = read().find(row => row.key === key);
          generation = entry?.generation ?? null;
          if (!unexpired(entry, time) || !entry.result || !successful(entry.result)) return null;
          return { ...entry.result, cacheAgeMs: time - entry.savedAt };
        } catch {
          persistenceDisabled = true;
          return null;
        }
      },
      async acquire(clock = () => performance.now()) {
        const lock = `${file}.${digest({ scope, key })}.flight`;
        const deadline = clock() + COALESCE_WAIT_MS;
        // Metadata only schedules a validated read; it never authorizes reuse.
        // Avoid repeated JSON/ACL subprocess work while the owner is unchanged.
        const stamp = () => {
          try {
            const stat = fs.lstatSync(file, { bigint: true });
            return `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`;
          } catch { return null; }
        };
        let observed;
        let fd;
        const release = () => {
          if (fd === undefined) return;
          const held = fd;
          fd = undefined;
          try { fs.closeSync(held); } finally { fs.unlinkSync(lock); }
        };
        try {
          if (persistenceDisabled || !freshRevision()) return { release() {} };
          while (fd === undefined) {
            try { fd = fs.openSync(lock, 'wx', 0o600); } catch (error) {
              if (error.code !== 'EEXIST') throw error;
              // A refresh never joins work started before its invalidation.
              const changed = stamp();
              const result = !refresh && changed !== observed ? cache.load() : null;
              // Private reads may update Windows ACLs and therefore ctime.
              observed = stamp();
              if (result) return { result, release() {} };
              if (persistenceDisabled || clock() >= deadline) {
                // A fallback dispatch must not erase the owner's newer result.
                persistenceDisabled = true;
                return { release() {} };
              }
              await delay(50);
            }
          }
          const result = refresh ? null : cache.load();
          if (result) {
            release();
            return { result, release() {} };
          }
          locked(() => {
            const entries = read();
            const entry = entries.find(row => row.key === key);
            if (refresh && entry?.generation !== generation) {
              persistenceDisabled = true;
              return;
            }
            generation = entry?.generation || crypto.randomUUID();
            persist([...entries.filter(row => row.key !== key),
              { ...entry, key, generation, savedAt: entry?.savedAt ?? now() }].slice(-MAX_ENTRIES));
          });
          return { release };
        } catch {
          persistenceDisabled = true;
          try { release(); } catch { /* Optional coordination never blocks a live query. */ }
          return { release() {} };
        }
      },
      save(result) {
        if (persistenceDisabled) return;
        try {
          locked(() => {
            const time = now();
            const current = read();
            const existing = current.find(entry => entry.key === key);
            if (generation !== undefined && (existing?.generation ?? null) !== generation) return;
            let entries = current.filter(entry => entry.key !== key && unexpired(entry, time));
            // Retain the generation on failure so an older in-flight save cannot
            // resurrect evidence invalidated by a refresh.
            const entry = { key, generation: existing?.generation || crypto.randomUUID(), savedAt: time };
            if (successful(result)) {
              entry.result = { status: 0, stdout: result.stdout, stderr: '' };
            }
            entries = [...entries, entry].slice(-MAX_ENTRIES);
            if (Buffer.byteLength(JSON.stringify(entries)) > MAX_BYTES) entries = [entry];
            if (Buffer.byteLength(JSON.stringify(entries)) > MAX_BYTES) entries = [];
            persist(entries);
          });
        } catch { /* Persistence is optional and must never change CLI outcomes. */ }
      },
    };
    return cache;
  } catch { return null; }
}

module.exports = { createCache, eligible, TTL, COALESCE_WAIT_MS, MAX_RESULT_BYTES };
