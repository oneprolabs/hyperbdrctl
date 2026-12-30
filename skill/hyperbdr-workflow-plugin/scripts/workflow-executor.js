'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { commandPolicy, describeInvocation, assertEnvironment, assertTargets, readInput } = require('./command-policy');
const { readState, store, view, resolvedPreview, digest, checkStep, checkExecutionBinding } = require('./workflow-state');
const { backendFailure } = require('./failure-diagnostics');
const { restrictWindows } = require('./windows-permissions');

function need(condition) {
  if (!condition) throw new Error('Managed execution requires the original approved invocation');
}
function acceptedSubmission(result) {
  return result !== null && typeof result === 'object' &&
    result.status === 0 && !result.error && !result.signal &&
    !backendFailure(result.stdout) && !backendFailure(result.stderr);
}
function validateExecution(cli, args, env) {
  const policy = commandPolicy(args);
  need(policy.kind === 'write');
  const file = env.HYPERBDR_WORKFLOW_SESSION;
  const stepId = env.HYPERBDR_WORKFLOW_STEP;
  need(file && stepId);
  const state = readState(file);
  if (state.pluginExecution) {
    need(checkExecutionBinding(state.pluginExecution).status === 'verified');
    need(path.resolve(__dirname, '..') === state.pluginExecution.plugin);
  }
  const step = state.plan?.steps.find(row => row.id === stepId);
  need(step?.invocation && policy.capability === step.capability);
  const cliHash = crypto.createHash('sha256').update(fs.readFileSync(cli)).digest('hex');
  assertEnvironment(state, cliHash, env);
  const invocation = describeInvocation(args);
  need(digest(invocation) === digest(step.invocation));
  assertTargets(step, args, invocation);
  checkStep(state, stepId, view(state).steps.find(row => row.id === stepId).fingerprint,
    resolvedPreview(state, stepId));
  return { file, stepId, state, step, invocation, policy };
}
function prepareExecution(cli, args, env) {
  const policy = commandPolicy(args);
  need(!(policy.kind === 'local' && env.HYPERBDR_WORKFLOW_SESSION));
  if (policy.kind !== 'write') return { args, complete() {} };
  const validation = validateExecution(cli, args, env);
  const { file, stepId, state, step, invocation } = validation;
  const expectedSequence = state.sequence;
  const staged = [];
  let reserved = false;
  try {
    const effectiveArgs = [...args];
    for (const input of invocation.inputs) {
      const bytes = readInput(input.file);
      need(crypto.createHash('sha256').update(bytes).digest('hex') === input.sha256);
      const temp = path.join(path.dirname(file), `.dispatch-${crypto.randomUUID()}.input`);
      fs.closeSync(fs.openSync(temp, 'wx', 0o600));
      staged.push(temp);
      restrictWindows(temp);
      fs.writeFileSync(temp, bytes, { flag: 'r+' });
      for (let i = 0; i < effectiveArgs.length; i++) {
        if (effectiveArgs[i] === input.flag) effectiveArgs[++i] = temp;
        else if (effectiveArgs[i].startsWith(input.flag + '=')) effectiveArgs[i] = `${input.flag}=${temp}`;
      }
    }
    // store() atomically checks sequence and consent before any process dispatch.
    store(file, { type: 'reserve', expectedSequence, stepId,
      digest: view(state).steps.find(row => row.id === stepId).fingerprint,
      preview: resolvedPreview(state, stepId) });
    reserved = true;
    const reservedSequence = expectedSequence + 1;
    return {
      args: effectiveArgs,
      complete(result) {
        // A normal zero-exit dispatch is an accepted submission, not a verified
        // outcome. Launch errors, non-zero exits, signals and backend rejections
        // remain unknown until the original task/resource is read back.
        const status = acceptedSubmission(result) ? 'submitted' : 'unknown';
        try {
          const latest = readState(file);
          const attempt = latest.attempts[stepId];
          if (attempt?.reservedSequence === reservedSequence &&
              ['submitting', 'submitted', 'unknown'].includes(attempt.status)) {
            store(file, { type: 'observe', expectedSequence: latest.sequence, stepId,
              status, evidenceRef: status === 'submitted'
                ? 'managed-cli-dispatch-accepted-submission'
                : 'managed-cli-dispatch-requires-original-readback' });
          }
        } finally { for (const temp of staged) fs.rmSync(temp, { force: true }); }
      },
    };
  } catch (error) {
    for (const temp of staged) fs.rmSync(temp, { force: true });
    // A reservation survives process start failure; never erase it to retry.
    if (reserved) throw new Error('Dispatch outcome requires original readback');
    throw error;
  }
}

if (require.main === module) {
  try {
    // Read credential-bearing argv from stdin, never from this helper's argv.
    const input = fs.readFileSync(0);
    need(input.length <= 8 * 1024 * 1024);
    console.log(JSON.stringify(describeInvocation(JSON.parse(input))));
  } catch {
    console.error('Cannot describe invocation; use supported commands and private absolute input files. No inputs were printed.');
    process.exitCode = 1;
  }
}
module.exports = { prepareExecution, validateExecution, acceptedSubmission };
