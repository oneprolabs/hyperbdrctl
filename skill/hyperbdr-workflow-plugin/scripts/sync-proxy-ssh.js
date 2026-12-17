#!/usr/bin/env node
'use strict';

const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { parseEnv } = require('node:util');
const { spawnSync } = require('node:child_process');
const { readInput, assertEnvironment } = require('./command-policy');
const { connectionEnvironment } = require('./connection-settings');
const { writeJSON } = require('./product-context');
const workflow = require('./workflow-state');
const { redactOutput } = require('./output-redaction');
const { restrictWindows } = require('./windows-permissions');

const REQUIRED = ['VMWARE_AUTH_URL', 'VMWARE_USERNAME', 'VMWARE_PASSWORD',
  'SYNC_PROXY_HOST', 'SYNC_PROXY_USERNAME'];
const FIELDS = [...REQUIRED, 'SYNC_PROXY_PORT', 'SYNC_PROXY_PASSWORD', 'SYNC_PROXY_IDENTITY_FILE'];
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
function need(condition) {
  if (!condition) throw new Error('Check private VMware input, approved proxy plan and original context');
}
function privateOutput(raw, secrets) {
  const hideURLs = text => text.replace(/https?:\/\/[^\s"'<>]+/gi, '<private-url>');
  const text = redactOutput(String(raw || ''), secrets);
  return hideURLs(text.replace(/"(?:\\.|[^"\\])*"/g, token => {
    try {
      const decoded = JSON.parse(token);
      const masked = hideURLs(decoded);
      return masked === decoded ? token : JSON.stringify(masked);
    } catch { return token; }
  })).slice(0, 8192);
}
function validateText(text) {
  const values = parseEnv(text);
  const missing = REQUIRED.filter(name => !values[name]?.trim());
  const invalid = FIELDS.filter(name => /[\r\n\0]/.test(values[name] || '') ||
    text.split(/\r?\n/).filter(line => new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=`).test(line)).length > 1);
  try {
    const url = new URL(values.VMWARE_AUTH_URL);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
        url.search || url.hash) invalid.push('VMWARE_AUTH_URL');
  } catch { if (!missing.includes('VMWARE_AUTH_URL')) invalid.push('VMWARE_AUTH_URL'); }
  if (values.SYNC_PROXY_HOST && !/^[A-Za-z0-9][A-Za-z0-9.:-]*$/.test(values.SYNC_PROXY_HOST))
    invalid.push('SYNC_PROXY_HOST');
  if (values.SYNC_PROXY_USERNAME && !/^[A-Za-z_][A-Za-z0-9_.-]*[$]?$/.test(values.SYNC_PROXY_USERNAME))
    invalid.push('SYNC_PROXY_USERNAME');
  const port = values.SYNC_PROXY_PORT || '22';
  if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) invalid.push('SYNC_PROXY_PORT');
  if (Boolean(values.SYNC_PROXY_PASSWORD) === Boolean(values.SYNC_PROXY_IDENTITY_FILE))
    invalid.push('SYNC_PROXY_AUTHENTICATION');
  if (values.SYNC_PROXY_IDENTITY_FILE && !path.isAbsolute(values.SYNC_PROXY_IDENTITY_FILE))
    invalid.push('SYNC_PROXY_IDENTITY_FILE');
  return { valid: !missing.length && !invalid.length, missing, invalid: [...new Set(invalid)] };
}
function input(file) {
  const bytes = readInput(file);
  need(validateText(bytes.toString('utf8')).valid);
  const values = parseEnv(bytes.toString('utf8'));
  if (process.platform === 'win32' && values.SYNC_PROXY_IDENTITY_FILE)
    values.SYNC_PROXY_IDENTITY_FILE = values.SYNC_PROXY_IDENTITY_FILE.replace(/\\\\/g, '\\');
  if (values.SYNC_PROXY_IDENTITY_FILE) readInput(values.SYNC_PROXY_IDENTITY_FILE);
  return { bytes, values };
}
function describe(file, commandFile, env = process.env) {
  const data = input(file);
  const command = readInput(commandFile);
  need(command.length > 0 && command.toString('utf8').trim().length > 0 && !command.includes(0));
  const child = connectionEnvironment([], env);
  need(child.HYPERBDR_HOST && ['dr', 'migration'].includes(child.HYPERBDR_SCENE));
  const key = data.values.SYNC_PROXY_IDENTITY_FILE;
  return {
    targets: [data.values.SYNC_PROXY_HOST],
    parameters: { inputDigest: hash(data.bytes), commandDigest: hash(command),
      ...(key ? { identityDigest: hash(readInput(key)) } : {}),
      endpoint: child.HYPERBDR_HOST,
      product: child.HYPERBDR_SCENE === 'migration' ? 'hypermotion' : 'hyperbdr',
      port: Number(data.values.SYNC_PROXY_PORT || 22), authentication: key ? 'key' : 'password' },
  };
}
function transport(values, remoteCommand, run, payload, env, timeout) {
  const args = ['-T', '-F', process.platform === 'win32' ? 'NUL' : '/dev/null',
    '-o', 'StrictHostKeyChecking=no', '-o', 'UserKnownHostsFile=/dev/null',
    '-o', 'ConnectTimeout=15', '-o', 'ConnectionAttempts=1', '-o', 'LogLevel=ERROR',
    '-o', 'IdentityAgent=none', '-o', 'ForwardAgent=no', '-o', 'ClearAllForwardings=yes',
    '-p', values.SYNC_PROXY_PORT || '22'];
  const child = Object.fromEntries(['PATH', 'HOME', 'USERPROFILE', 'SystemRoot', 'WINDIR',
    'TEMP', 'TMP', 'TMPDIR', 'LANG'].filter(name => env[name]).map(name => [name, env[name]]));
  let executable = 'ssh';
  if (values.SYNC_PROXY_IDENTITY_FILE) {
    delete child.SSHPASS;
    args.push('-o', 'BatchMode=yes', '-o', 'PreferredAuthentications=publickey',
      '-o', 'IdentitiesOnly=yes', '-i', values.SYNC_PROXY_IDENTITY_FILE);
  } else {
    args.push('-o', 'BatchMode=no', '-o', 'PreferredAuthentications=password,keyboard-interactive',
      '-o', 'PubkeyAuthentication=no', '-o', 'NumberOfPasswordPrompts=1');
    child.SSHPASS = values.SYNC_PROXY_PASSWORD;
    executable = 'sshpass';
    args.unshift('-e', 'ssh');
  }
  args.push('-l', values.SYNC_PROXY_USERNAME, values.SYNC_PROXY_HOST, remoteCommand);
  return run(executable, args, { env: child, input: payload, encoding: 'utf8',
    timeout, maxBuffer: 8 * 1024 * 1024, shell: false, windowsHide: true });
}
function status(file, env = process.env, run = spawnSync) {
  const { values } = input(file);
  const result = transport(values, 'id -u && uname -s && uname -m', run, '', env, 30000);
  const lines = String(result.stdout || '').trim().split(/\r?\n/);
  const verified = !result.error && result.status === 0 && /^\d+$/.test(lines[0]) && lines[1] === 'Linux';
  return { stage: 'ssh-status', verified, root: verified ? lines[0] === '0' : null,
    operatingSystem: verified ? 'Linux' : null,
    architecture: verified && /^[A-Za-z0-9_-]+$/.test(lines[2] || '') ? lines[2] : null,
    exitCode: Number.isInteger(result.status) ? result.status : null };
}
function install(file, commandFile, env = process.env, run = spawnSync) {
  const preview = describe(file, commandFile, env);
  const { values, bytes } = input(file);
  const command = readInput(commandFile);
  // Freeze the actual bytes used by SSH, not just the earlier file descriptor.
  need(hash(bytes) === preview.parameters.inputDigest && hash(command) === preview.parameters.commandDigest);
  const child = connectionEnvironment([], env);
  const state = workflow.readState(env.HYPERBDR_WORKFLOW_SESSION);
  assertEnvironment(state, state.binding?.cliDigest, child);
  const stepId = env.HYPERBDR_WORKFLOW_STEP;
  need(state.plan?.steps.find(step => step.id === stepId)?.capability === 'proxy.install');
  const identity = values.SYNC_PROXY_IDENTITY_FILE ? readInput(values.SYNC_PROXY_IDENTITY_FILE) : null;
  need(!identity || hash(identity) === preview.parameters.identityDigest);
  let staging;
  try {
    const dispatchValues = { ...values };
    if (identity) {
      staging = fs.mkdtempSync(path.join(path.dirname(env.HYPERBDR_WORKFLOW_SESSION), 'proxy-identity-'));
      const frozen = path.join(staging, 'identity');
      fs.writeFileSync(frozen, identity, { mode: 0o600, flag: 'wx' });
      restrictWindows(frozen);
      dispatchValues.SYNC_PROXY_IDENTITY_FILE = frozen;
    }
    workflow.store(env.HYPERBDR_WORKFLOW_SESSION, { type: 'reserve',
      expectedSequence: state.sequence, stepId, digest: state.plan.fingerprints[stepId], preview });
    const marker = 'HYPERBDR_PROXY_' + crypto.randomBytes(16).toString('hex');
    const remote = `printf '${marker}:connected\\n' >&2; ` +
      `test "$(uname -s)" = Linux || { printf '${marker}:unsupported-system\\n' >&2; exit 64; }; ` +
      `if [ "$(id -u)" = 0 ]; then printf '${marker}:installer-started\\n' >&2; exec bash -se; ` +
      `else sudo -n bash -c 'printf "${marker}:installer-started\\n" >&2; exec bash -se'; ` +
      `rc=$?; printf '${marker}:elevation-returned\\n' >&2; exit "$rc"; fi`;
    const result = transport(dispatchValues, remote, run, command, env, 1800000);
    const output = String(result.stderr || '');
    const executionStage = output.includes(marker + ':installer-started') ? 'installer-started'
      : output.includes(marker + ':unsupported-system') ? 'unsupported-system'
        : output.includes(marker + ':elevation-returned') ? 'privilege-failed'
          : output.includes(marker + ':connected') ? 'remote-shell-reached'
            : result.error?.code === 'ENOENT' ? 'controller-tool-missing' : 'ssh-unverified';
    const receipt = { schema: 1, stage: 'sync-proxy-install', executionStage,
      observedAt: new Date().toISOString(), outcome: 'unknown', platformRegistration: 'not-checked',
      exitCode: Number.isInteger(result.status) ? result.status : null,
      timedOut: result.error?.code === 'ETIMEDOUT', processSucceeded: !result.error && result.status === 0 };
    const evidenceFile = path.join(path.dirname(env.HYPERBDR_WORKFLOW_SESSION),
      `sync-proxy-attempt-${crypto.randomUUID()}.json`);
    const secrets = [values.VMWARE_PASSWORD, values.SYNC_PROXY_PASSWORD, command.toString('utf8')].filter(Boolean);
    writeJSON(evidenceFile, { ...receipt,
      stdout: privateOutput(result.stdout, secrets),
      stderr: privateOutput(output, secrets) }, true);
    const current = workflow.readState(env.HYPERBDR_WORKFLOW_SESSION);
    workflow.store(env.HYPERBDR_WORKFLOW_SESSION, { type: 'observe',
      expectedSequence: current.sequence, stepId, status: 'unknown', evidenceRef: evidenceFile });
    return { ...receipt, evidenceFile };
  } finally {
    if (staging) fs.rmSync(staging, { recursive: true, force: true });
  }
}
if (require.main === module) {
  try {
    const [action, file, commandFile, ...extra] = process.argv.slice(2);
    need(!extra.length && path.isAbsolute(file || ''));
    let result;
    if (action === 'validate' && !commandFile) result = validateText(readInput(file).toString('utf8'));
    else if (action === 'status' && !commandFile) result = status(file);
    else if (action === 'describe' && commandFile) result = describe(file, commandFile);
    else if (action === 'install' && commandFile) result = install(file, commandFile);
    else need(false);
    console.log(JSON.stringify(result));
    if (result.valid === false || result.verified === false || result.processSucceeded === false)
      process.exitCode = 1;
  } catch {
    console.error('Sync Proxy operation stopped. Check private inputs, SSH availability, approval and original evidence; no retry was attempted.');
    process.exitCode = 1;
  }
}
module.exports = { validateText, describe, status, install };
