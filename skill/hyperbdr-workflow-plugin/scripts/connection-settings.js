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
  if (env.HYPERBDR_WORKFLOW_SESSION) {
    const state = require('./workflow-state').readState(env.HYPERBDR_WORKFLOW_SESSION);
    const original = state.fields.environmentUrl;
    if (original?.status === 'verified' && (!value || value.host !== normalizeUrl(original.value))) {
      throw new Error('Original workflow connection is required');
    }
    if (state.fields.product?.status === 'verified' && env.HYPERBDR_SCENE &&
        env.HYPERBDR_SCENE !== (state.fields.product.value === 'hypermotion' ? 'migration' : 'dr')) {
      throw new Error('Original workflow scene is required');
    }
    if (state.fields.product?.status === 'verified') {
      env = { ...env, HYPERBDR_SCENE: state.fields.product.value === 'hypermotion' ? 'migration' : 'dr' };
    }
  }
  if (!value) return { ...env };
  const targets = [env.HYPERBDR_HOST].filter(Boolean);
  for (let index = 0; index < args.length; index++) {
    if (args[index] === '--host') targets.push(args[index + 1] || '');
    else if (args[index].startsWith('--host=')) targets.push(args[index].slice(7));
  }
  if (targets.some(target => normalizeUrl(target) !== value.host)) {
    throw new Error('Requested target differs from saved connection; use a separate private configuration home');
  }
  // A saved target's authentication and TLS policy must not drift with ambient settings.
  for (const arg of args) {
    const flag = arg.split('=', 1)[0];
    if (['--api-key', '--clear-api-key', '--insecure', '--debug', '--show-secret'].includes(flag)) {
      throw new Error('Saved connection policy cannot be overridden through CLI flags');
    }
  }
  return { ...env, HYPERBDR_HOST: value.host,
    HYPERBDR_INSECURE: String(value.insecure), HYPERBDR_DEBUG: 'false',
    ...(value.apiKey ? { HYPERBDR_API_KEY: value.apiKey,
      HYPERBDR_USERNAME: '', HYPERBDR_PASSWORD: '' } : {}) };
}

async function main() {
  // Independent of verbose CLI debug: fixed labels only, never private inputs.
  const timing = process.env.HYPERBDR_WORKFLOW_TIMING === '1';
  const startTimer = label => {
    const started = process.hrtime.bigint();
    return (failed = false) => {
      if (timing) process.stderr.write(`WORKFLOW_TIMING stage=${label} status=${failed ? 'failed' : 'success'} elapsed_ms=${Number((process.hrtime.bigint() - started) / 1000000n)}\n`);
    };
  };
  const measure = (label, operation) => {
    const finish = startTimer(label);
    let failed = true;
    try {
      const value = operation();
      failed = false;
      return value;
    } finally { finish(failed); }
  };
  const finishTotal = startTimer('wrapper-total');
  let stage = 'CLI_PATH';
  const [cli, ...args] = process.argv.slice(2);
  let env = process.env;
  let result = {};
  let dispatched = false;
  let recorded = false;
  const record = () => {
    if (recorded) return;
    recorded = true;
    try {
      const receipt = measure('failure-evidence', () => require('./failure-diagnostics').recordFailure({
        stage, args, cli, env, result, dispatched,
      }));
      console.error(`[DIAGNOSTIC] ${receipt.id} ${receipt.category}; outcome=${receipt.outcome}.`);
    } catch {
      console.error('[DIAGNOSTIC] Could not save private evidence; the original failure and execution reservation are unchanged.');
    }
  };
  try {
    if (!cli || !path.isAbsolute(cli)) throw new Error('An absolute workflow CLI path is required');
    const finishReminder = startTimer('update-reminder');
    let reminderFailed = true;
    try {
      await require('./npm-update').remind();
      reminderFailed = false;
    } finally { finishReminder(reminderFailed); }
    stage = 'CONNECTION_CONTEXT';
    env = measure('connection-context', () => connectionEnvironment(args));
    stage = 'EXECUTION_POLICY';
    const policy = measure('command-policy', () => require('./command-policy').commandPolicy(args));
    if (env.HYPERBDR_WORKFLOW_SESSION) {
      const stateTools = require('./workflow-state');
      const boundary = stateTools.guidanceBoundary(
        stateTools.readState(env.HYPERBDR_WORKFLOW_SESSION), policy.capability || '');
      if (boundary.status === 'unverified') {
        console.error('[GUIDANCE] Local guidance verification unavailable; preserve original task and inspect installation.');
      } else if (boundary.guidance?.adoption === 'read-required') {
        console.error('[GUIDANCE_HANDOFF] ' + JSON.stringify(boundary));
      }
    }
    if (policy.kind === 'write') {
      // Validate the session and exact CLI binding before capability probes.
      // A help probe is still execution of the selected CLI.
      measure('write-validation', () => require('./workflow-executor').validateExecution(cli, args, env));
    }
    if (env.HYPERBDR_API_KEY) {
      stage = 'API_KEY_CAPABILITY';
      measure('api-key-capability', () => {
        const help = spawnSync(cli, ['config', 'set', '--help'], {
          env: { ...env, HYPERBDR_API_KEY: '', HYPERBDR_USERNAME: '', HYPERBDR_PASSWORD: '' },
          encoding: 'utf8', timeout: 10000, maxBuffer: 1024 * 1024, shell: false, windowsHide: true,
        });
        if (help.error || help.status !== 0 || !/--api-key(?:[\s=]|$)/.test(help.stdout || '')) {
          result = help;
          throw new Error('Workflow CLI does not advertise ApiKey support');
        }
      });
    }
    stage = 'EXECUTION_POLICY';
    const execution = measure('execution-prepare', () => require('./workflow-executor').prepareExecution(cli, args, env));
    let discoveryFlight;
    try {
      const { redactOutput, secretValues } = require('./output-redaction');
      // Collect from the approved staged bytes before the child can consume or
      // alter them. Redaction failure must not launch the credential operation.
      const secrets = measure('redaction-prepare', () => secretValues(execution.args, env));
      const cache = measure('discovery-cache-prepare', () =>
        require('./discovery-cache').createCache(cli, execution.args, env));
      let cached = measure('discovery-cache-lookup', () => cache?.load());
      if (cache && !cached) {
        const finishWait = startTimer('discovery-cache-wait');
        try {
          discoveryFlight = await cache.acquire();
          cached = discoveryFlight.result;
        } finally { finishWait(); }
      }
      stage = 'CLI_START';
      if (cached) {
        result = cached;
        console.error(`[DISCOVERY_CACHE] hit age_ms=${cached.cacheAgeMs}; cached discovery, not a live status or authentication check.`);
      } else {
        const budget = measure('exploration-prepare', () =>
          require('./exploration-budget').createBudget(cli, execution.args, env));
        const admission = measure('exploration-reserve', () => budget?.reserve());
        if (admission?.blocked) {
          console.error(`[EXPLORATION_STOP] reason=${admission.blocked}; inspect the original failure or record changed diagnostic evidence before further exploration. Status checks remain available; no business CLI command was dispatched.`);
          process.exitCode = 1;
          return;
        }
        if (admission?.unavailable) {
          console.error('[EXPLORATION_BUDGET] Local budget evidence unavailable; continuing live without budget enforcement.');
        }
        dispatched = true;
        const finishCLI = startTimer('cli-execution');
        const cliStarted = process.hrtime.bigint();
        try {
          result = spawnSync(cli, execution.args, {
            env, stdio: ['inherit', 'pipe', 'pipe'], encoding: 'utf8',
            maxBuffer: 16 * 1024 * 1024, shell: false, windowsHide: true,
          });
        } finally {
          finishCLI(Boolean(result.error) || result.status !== 0);
          budget?.complete(result, Number((process.hrtime.bigint() - cliStarted) / 1000000n));
        }
      }
      if (!cached) {
        const diagnostics = require('./failure-diagnostics');
        if (diagnostics.cliDefect(result)) {
          stage = 'CLI_EXIT';
          process.stderr.write(`${diagnostics.CLI_DEFECT_MESSAGE}\n`);
          record();
          process.exitCode = 1;
          return;
        }
      }
      const stdout = redactOutput(result.stdout || '', secrets);
      const stderr = redactOutput(result.stderr || '', secrets);
      if (!cached) measure('discovery-cache-save', () => cache?.save({ ...result, stdout, stderr }));
      if (stdout) process.stdout.write(stdout);
      if (stderr) process.stderr.write(stderr);
      if (result.error) throw new Error('Cannot start the workflow CLI');
      process.exitCode = Number.isInteger(result.status) ? result.status : 1;
      if (process.exitCode !== 0) {
        stage = 'CLI_EXIT';
        record();
      } else if (require('./failure-diagnostics').backendFailure(result.stdout)) {
        stage = 'BACKEND_RESPONSE';
        record();
        process.exitCode = 1;
      }
    } finally {
      try { discoveryFlight?.release(); } catch { /* Optional read coordination only. */ }
      measure('execution-complete', () => execution.complete(result));
    }
  } catch {
    record();
    const messages = {
      CLI_PATH: 'An absolute workflow CLI path is required.',
      CONNECTION_CONTEXT: 'Check the private connection file, selected context and target/policy overrides.',
      API_KEY_CAPABILITY: 'Could not verify CLI ApiKey support; config set --help must advertise --api-key.',
      EXECUTION_POLICY: 'Use the original session, CLI lock and approved step with an exact invocation; unknown outcomes require original-task readback.',
      CLI_START: 'Could not start the pinned workflow CLI; check its path and execution permissions.',
      CLI_EXIT: 'The pinned workflow CLI failed; preserve its original task and diagnostic receipt.',
      BACKEND_RESPONSE: 'The backend rejected the command; inspect the original response and task.',
    };
    console.error(`[${stage}] ${messages[stage]} No private contents were printed.`);
    process.exitCode = 1;
  } finally { finishTotal(Boolean(process.exitCode)); }
}

if (require.main === module) main();

module.exports = { writeConnection, readConnection, settingsFile, connectionEnvironment, normalizeUrl };
