'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
// Installer regressions must not depend on public registry availability.
process.env.HYPERBDR_UPDATE_CHECK = '0';
const { perform, payloadInfo, hostCommand, textPlugins, textMarketplaces,
  normalizeHostPath, selectHost, skillDirectory, performAutomatic, versionStatus, inspectInstalled, guidance, updateHandoff } = require('../lib/installer');

test('Codex 0.136 tables support Windows paths and retain strict state validation', () => {
  const table = row => 'Marketplace `local`\r\nC:\\some path\\marketplace.json\r\n\r\n' +
    'PLUGIN  STATUS  VERSION  PATH\r\n' + row + '\r\n';
  const row = 'demo@local  installed, enabled  0.1.11  C:\\some path\\demo';
  assert.equal(textPlugins('\x1b[32m' + table(row) + '\x1b[0m')[0].enabled, true);
  assert.equal(textPlugins(table('demo@local  not installed  https://example.org/demo.git'))[0].installed, false);
  assert.deepEqual(textMarketplaces('MARKETPLACE  ROOT\nlocal  C:\\some path  \n'),
    [{ name: 'local', localRoot: 'C:\\some path' }]);
  for (const input of [
    table(row.replace('demo@local', 'demo@other')), table(row + '\n' + row),
    table(row.replace('installed, enabled', 'enabled')),
    table(row.replace('C:\\some path\\demo', 'relative')),
    table(row.replace('C:\\some path\\demo', 'https://example.org/demo.git')),
    table(row) + 'Marketplace `unfinished`\n', table(row) + '\x00',
    table(row).replace('PLUGIN  STATUS  VERSION  PATH', 'unknown header'),
  ]) assert.throws(() => textPlugins(input), /Unrecognized Codex/);
  assert.throws(() => textMarketplaces('MARKETPLACE  ROOT\nlocal  relative\n'));
  assert.throws(() => textMarketplaces('MARKETPLACE  ROOT\nlocal  C:\\one\nlocal  C:\\two'));
});

test('stage guidance reads verified installed content without changing installation state', t => {
  const options = { ...fixture(t), host: 'directory' };
  const installed = perform(options);
  const stableEntry = installed.guidanceEntry;
  const stableBytes = fs.readFileSync(stableEntry);
  const retainedState = require(path.join(installed.plugin, 'scripts/workflow-state.js'));
  const automaticBinding = retainedState.installedExecutionBinding();
  assert.equal(automaticBinding.plugin, installed.plugin);
  assert.equal(retainedState.checkExecutionBinding(automaticBinding).status, 'verified');
  const workflowFile = path.join(options.root, 'synthetic-workflow.json');
  retainedState.store(workflowFile, null, true);
  const savedWorkflow = retainedState.readState(workflowFile);
  assert.deepEqual(savedWorkflow.pluginExecution, automaticBinding);
  const legacyWorkflow = retainedState.createSession();
  const migrated = retainedState.migrateExecutionBinding(legacyWorkflow, automaticBinding);
  assert.deepEqual(migrated.pluginExecution, automaticBinding);
  assert.throws(() => retainedState.migrateExecutionBinding(savedWorkflow, automaticBinding), /already/);
  const pendingLegacy = retainedState.createSession();
  pendingLegacy.attempts.pending = { status: 'submitted' };
  assert.throws(() => retainedState.migrateExecutionBinding(pendingLegacy, automaticBinding), /pending/);
  const tamperedEntry = path.join(options.root, 'tampered-guidance.js');
  fs.copyFileSync(stableEntry, tamperedEntry);
  const tamperedBinding = { ...automaticBinding, guidanceEntry: tamperedEntry };
  assert.throws(() => retainedState.migrateExecutionBinding(retainedState.createSession(), tamperedBinding), /unverified/);
  const originalEntryBytes = fs.readFileSync(stableEntry);
  fs.appendFileSync(stableEntry, '\n// integrity regression fixture\n');
  try {
    assert.equal(retainedState.checkExecutionBinding(automaticBinding).status, 'unverified');
    assert.throws(() => retainedState.migrateExecutionBinding(retainedState.createSession(), automaticBinding), /unverified/);
  } finally {
    fs.writeFileSync(stableEntry, originalEntryBytes);
  }
  assert.equal(retainedState.checkExecutionBinding(automaticBinding).status, 'verified');
  const legacyFile = path.join(options.root, 'legacy-cli-workflow.json');
  retainedState.store(legacyFile, null, true);
  const legacyBefore = retainedState.readState(legacyFile);
  delete legacyBefore.pluginExecution;
  legacyBefore.plan = { revision: 4, steps: [], fingerprints: {} };
  legacyBefore.approvals = { retained: { fingerprint: 'unchanged' } };
  legacyBefore.attempts = { completed: { status: 'verified', taskId: 'task-retained' } };
  legacyBefore.sequence = 17;
  fs.writeFileSync(legacyFile, JSON.stringify(legacyBefore, null, 2) + '\n', { mode: 0o600 });
  const migratedCli = spawnSync(process.execPath,
    [path.join(installed.plugin, 'scripts/workflow-state.js'), 'migrate-binding', legacyFile], {
      input: JSON.stringify({ binding: automaticBinding }), encoding: 'utf8',
    });
  assert.equal(migratedCli.status, 0, migratedCli.stderr);
  const migratedState = retainedState.readState(legacyFile);
  assert.deepEqual(migratedState.pluginExecution, automaticBinding);
  assert.equal(migratedState.sequence, legacyBefore.sequence + 1);
  assert.deepEqual(migratedState.plan, legacyBefore.plan);
  assert.deepEqual(migratedState.approvals, legacyBefore.approvals);
  assert.deepEqual(migratedState.attempts, legacyBefore.attempts);
  const initialSummary = retainedState.summary(savedWorkflow);
  assert.equal(initialSummary.pluginExecution.guidance.adoption, 'read-required');
  assert.ok(initialSummary.pluginExecution.guidance.documents.length);
  guidance({ ...options, stage: 'onboarding', guidanceSession: savedWorkflow.id,
    acknowledge: initialSummary.pluginExecution.guidanceGeneration });
  assert.equal(retainedState.summary(savedWorkflow).pluginExecution.guidance.adoption, 'acknowledged');
  assert.deepEqual(retainedState.summary(savedWorkflow).pluginExecution.guidance.documents, []);
  const workflowBytes = fs.readFileSync(workflowFile);
  assert.equal(retainedState.summary(retainedState.createSession()).pluginExecution.status, 'legacy-unbound');
  const stableRead = () => spawnSync(process.execPath, [stableEntry, '--stage', 'source'], { encoding: 'utf8' });
  assert.equal(stableRead().status, 0);
  assert.notEqual(spawnSync(process.execPath, [stableEntry, '--stage', 'source', '--yes'], { encoding: 'utf8' }).status, 0);
  const statePath = path.join(options.root, 'installation.json');
  const before = fs.readFileSync(statePath);
  const result = guidance({ ...options, stage: 'source' });
  const tracked = { ...options, stage: 'source', guidanceSession: 'synthetic-chat-1' };
  const first = guidance(tracked);
  assert.equal(first.adoption, 'read-required');
  assert.ok(first.documents.length);
  assert.throws(() => guidance({ ...tracked, acknowledge: 'stale' }), /Stale guidance/);
  assert.equal(guidance({ ...tracked, acknowledge: first.generation }).adoption, 'acknowledged');
  assert.deepEqual(guidance(tracked).documents, []);
  assert.equal(guidance({ ...tracked, guidanceSession: 'synthetic-chat-2' }).adoption, 'read-required');
  assert.throws(() => guidance({ ...tracked, guidanceSession: '../escape' }), /Invalid guidance/);
  assert.equal(result.version, require('../package.json').version);
  assert.equal(result.runtimeReloaded, false);
  assert.equal(result.scope, 'guidance-only');
  assert.deepEqual(result.documents.map(row => row.name), ['conversation-protocol.md', 'source-host.md']);
  assert.match(result.documents[1].text, /Linux Self-Install/);
  assert.deepEqual(fs.readFileSync(statePath), before);
  assert.throws(() => guidance({ ...options, stage: '../../secret' }), /Unknown guidance/);
  changed(options.payload);
  const reference = 'skills/hyperbdr-workflow/references/cli-workflow.md';
  const revised = path.join(options.payload, 'plugin', reference);
  fs.appendFileSync(revised, '\nUpdated stage guidance fixture.\n');
  const indexFile = path.join(options.payload, 'integrity.json');
  const index = JSON.parse(fs.readFileSync(indexFile));
  index[reference] = crypto.createHash('sha256').update(fs.readFileSync(revised)).digest('hex');
  fs.writeFileSync(indexFile, JSON.stringify(index));
  perform({ ...options, command: 'update', yes: true });
  assert.deepEqual(fs.readFileSync(stableEntry), stableBytes);
  assert.equal(stableRead().status, 0);
  const bound = guidance({ ...options, stage: 'operations',
    executionRelease: installed.executionPin.release,
    executionDigest: installed.executionPin.digest });
  assert.deepEqual(bound.executionPin, installed.executionPin);
  assert.equal(retainedState.checkExecutionBinding(automaticBinding).status, 'verified');
  assert.equal(retainedState.summary(savedWorkflow).pluginExecution.guidance.adoption, 'read-required');
  assert.deepEqual(fs.readFileSync(workflowFile), workflowBytes);
  assert.notEqual(bound.executionPin.plugin,
    perform({ ...options, command: 'doctor' }).plugin);
  assert.throws(() => guidance({ ...options, stage: 'operations',
    executionRelease: installed.executionPin.release, executionDigest: '0'.repeat(64) }), /Invalid execution/);
  assert.equal(guidance(tracked).adoption, 'read-required');
  assert.throws(() => guidance({ ...tracked, acknowledge: first.generation }), /Stale guidance/);
  const updated = guidance({ ...options, stage: 'license' });
  assert.equal(updated.documents[1].name, 'cli-workflow.md');
  assert.match(updated.documents[1].text, /Updated stage guidance fixture/);
  const active = perform({ ...options, command: 'doctor' });
  const handoff = updateHandoff(active)[0];
  assert.equal(handoff.status, 'ready-for-adoption');
  assert.equal(handoff.userActionRequired, false);
  assert.equal(handoff.runtimeReloaded, false);
  assert.match(handoff.documents[0].text, /Stage Guidance Refresh/);
  assert.equal(updateHandoff({ automatic: true, results: [{ success: false, installed: false }] }).length, 0);
  const run = spawnSync(process.execPath, [path.resolve(__dirname, '../bin/hyperbdr-workflow.js'),
    'guidance', '--stage', 'source', '--host', 'directory', '--home', options.root], {
    encoding: 'utf8', env: { ...process.env, HYPERBDR_UPDATE_CHECK: '0' },
  });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout).version, updated.version);
  fs.appendFileSync(path.join(active.plugin, 'skills/hyperbdr-workflow/references/source-host.md'), '\ntampered\n');
  assert.throws(() => guidance({ ...options, stage: 'source' }), /No verified installed/);
  assert.equal(updateHandoff(active)[0].status, 'verification-failed');
  fs.appendFileSync(path.join(installed.plugin, 'skills/hyperbdr-workflow/references/source-host.md'), '\ntampered\n');
  assert.throws(() => guidance({ ...options, stage: 'source' }), /No verified installed/);
  assert.throws(() => guidance({ ...options, stage: 'operations',
    executionRelease: installed.executionPin.release,
    executionDigest: installed.executionPin.digest }));
});

test('doctor reports actual installed version separately from running installer and registry latest', t => {
  const options = { ...fixture(t), host: 'directory' };
  perform(options);
  const doctor = perform({ ...options, command: 'doctor' });
  const manifest = JSON.parse(fs.readFileSync(path.join(doctor.plugin, '.codex-plugin/plugin.json')));
  assert.equal(doctor.version, manifest.version);
  const result = versionStatus({ automatic: true, results: [
    { host: 'claude', installed: true, version: '0.1.1' },
    { host: 'gemini', installed: true, version: '0.1.10' },
    { host: 'qwen', installed: false },
    { host: 'codex', success: false, error: 'Cannot verify host' },
  ] }, { latestVersion: '0.1.10' });
  assert.equal(result.installerVersion, require('../package.json').version);
  assert.deepEqual(result.versions.map(item => item.status),
    ['update-available', 'up-to-date', 'not-installed', 'unknown']);
  const offline = versionStatus(doctor, { latestVersion: null });
  assert.equal(offline.versions[0].status, 'unknown');
});

test('guidance failures preserve workflow receipts and never dispatch business commands', t => {
  const options = { ...fixture(t), host: 'directory' };
  const installed = perform(options);
  const tools = require(path.join(installed.plugin, 'scripts/workflow-state.js'));
  const file = path.join(options.root, 'failure-workflow.json');
  tools.store(file, null, true);
  const bytes = fs.readFileSync(file);
  const state = tools.readState(file);
  assert.equal(tools.guidanceBoundary(state, 'host.sync').guidance.stage, 'operations');
  const pointer = path.join(options.root, 'guidance-runtime.json');
  const pointerBytes = fs.readFileSync(pointer);
  fs.writeFileSync(pointer, '{interrupted');
  assert.equal(tools.guidanceBoundary(state, 'host.sync').status, 'unverified');
  assert.deepEqual(fs.readFileSync(file), bytes);
  fs.writeFileSync(pointer, pointerBytes);
  assert.equal(tools.guidanceBoundary(state, 'host.sync').status, 'verified');
  const entryBytes = fs.readFileSync(installed.guidanceEntry);
  fs.unlinkSync(installed.guidanceEntry);
  assert.equal(tools.guidanceBoundary(state, 'host.sync').status, 'unverified');
  fs.writeFileSync(installed.guidanceEntry, entryBytes);
  const original = path.join(installed.plugin, 'README.md');
  fs.renameSync(original, original + '.missing');
  assert.equal(tools.guidanceBoundary(state, 'host.sync').status, 'unverified');
  fs.renameSync(original + '.missing', original);
  assert.deepEqual(fs.readFileSync(file), bytes);
  assert.equal(tools.guidanceBoundary(state, 'host.sync').status, 'verified');
});

test('automatic lifecycle only operates on the current client despite other directories and records', t => {
  const options = { ...fixture(t), env: { CLAUDECODE: '1' }, ancestors: [] };
  options.userHome = path.join(options.base, 'user');
  options.runner = () => { throw new Error('Must not launch Codex'); };
  for (const client of ['.claude', '.gemini']) {
    fs.mkdirSync(path.join(options.userHome, client), { recursive: true });
  }
  const first = performAutomatic(options);
  assert.equal(first.success, true);
  assert.deepEqual(first.detectedHosts, ['claude']);
  const gemini = performAutomatic({ ...options, env: { GEMINI_CLI: '1' } });
  const geminiState = fs.readFileSync(path.join(gemini.results[0].root, 'installation.json'), 'utf8');
  assert.equal(performAutomatic(options).results.every(item => item.unchanged), true);
  fs.mkdirSync(path.join(options.userHome, '.qwen'), { recursive: true });
  changed(options.payload);
  const update = performAutomatic({ ...options, command: 'update' });
  assert.equal(update.success, true);
  assert.deepEqual(update.detectedHosts, ['claude']);
  assert.equal(fs.readFileSync(path.join(gemini.results[0].root, 'installation.json'), 'utf8'), geminiState);
  assert.equal(fs.existsSync(path.join(options.userHome, '.qwen/skills')), false);
  assert.equal(performAutomatic({ ...options, command: 'doctor' }).results.length, 1);
  assert.throws(() => performAutomatic({ ...options, command: 'uninstall' }), /--yes/);
  const removed = performAutomatic({ ...options, command: 'uninstall', yes: true });
  assert.equal(removed.success, true);
  assert.equal(removed.results.every(item => !item.installed), true);
  assert.equal(performAutomatic({ ...options, command: 'doctor' }).results.every(item => !item.installed), true);
  assert.equal(fs.existsSync(path.join(options.userHome, '.gemini/skills/hyperbdr-login/SKILL.md')), true);
});

test('automatic mode reports selected-client failure without installing other clients', t => {
  const options = { ...fixture(t), env: { CLAUDECODE: '1' }, ancestors: [] };
  options.userHome = path.join(options.base, 'user');
  const foreign = path.join(options.userHome, '.claude/skills/hyperbdr-login');
  fs.mkdirSync(foreign, { recursive: true });
  fs.writeFileSync(path.join(foreign, 'SKILL.md'), 'user owned');
  fs.mkdirSync(path.join(options.userHome, '.gemini'));
  const result = performAutomatic(options);
  assert.equal(result.success, false);
  assert.equal(result.results.find(item => item.host === 'claude').success, false);
  assert.deepEqual(result.detectedHosts, ['claude']);
  assert.equal(fs.existsSync(path.join(options.userHome, '.gemini/skills')), false);
  assert.equal(fs.readFileSync(path.join(foreign, 'SKILL.md'), 'utf8'), 'user owned');
});

test('Codex automatic install uses only Codex even with six other recorded clients', t => {
  const options = { ...fixture(t), env: { CODEX_THREAD_ID: 'test-session' } };
  options.userHome = path.join(options.base, 'user');
  const records = [];
  for (const client of ['claude', 'opencode', 'gemini', 'copilot', 'cursor', 'kimi']) {
    const installed = perform({ ...options, host: client,
      root: path.join(options.root, 'hosts', client) });
    const file = path.join(installed.root, 'installation.json');
    records.push([file, fs.readFileSync(file, 'utf8')]);
  }
  const mock = host();
  const result = performAutomatic({ ...options, runner: mock.runner });
  assert.equal(result.success, true);
  assert.deepEqual(result.detectedHosts, ['codex']);
  assert.equal(result.results[0].verified, true);
  const inspected = inspectInstalled({ ...options, host: 'auto' });
  assert.deepEqual(inspected.map(item => item.host), ['codex']);
  assert.equal(inspected[0].installed, true);
  for (const [file, original] of records) {
    assert.equal(fs.readFileSync(file, 'utf8'), original);
  }
});

test('automatic mode reuses only the current client legacy registration', t => {
  const options = { ...fixture(t), host: 'claude', env: { CLAUDECODE: '1' }, ancestors: [] };
  options.userHome = path.join(options.base, 'user');
  const legacy = perform(options);
  fs.mkdirSync(path.join(options.userHome, '.gemini'));
  const first = performAutomatic(options);
  assert.equal(first.success, true);
  assert.equal(first.results.find(item => item.host === 'claude').root, legacy.root);
  fs.rmSync(path.join(options.userHome, '.claude/skills/hyperbdr-login'), { recursive: true });
  const doctor = performAutomatic({ ...options, command: 'doctor' });
  assert.equal(doctor.success, false);
  assert.equal(doctor.results.length, 1);
  assert.equal(performAutomatic({ ...options, command: 'uninstall', yes: true }).success, true);
});

test('automatic mode refuses empty detection and custom destinations without writes', t => {
  const options = { ...fixture(t), env: {}, ancestors: [], userHome: path.join(os.tmpdir(), crypto.randomUUID()) };
  assert.throws(() => performAutomatic(options), /Cannot identify the current client/);
  assert.equal(fs.existsSync(options.root), false);
  assert.throws(() => performAutomatic({ ...options, skillsDir: options.base }), /explicit host/);
  assert.throws(() => performAutomatic({ ...options, command: 'doctor' }), /Cannot identify the current client/);
});

test('default CLI identifies the running session and never installs other configured clients', t => {
  const options = fixture(t);
  const home = path.join(options.base, 'user');
  const env = { ...process.env, HOME: home, USERPROFILE: home,
    CODEX_THREAD_ID: '', CODEX_SESSION_ID: '', CLAUDECODE: '1',
    CODEX_HOME: path.join(home, 'absent-codex'),
    CLAUDE_CONFIG_DIR: path.join(home, '.claude'),
    KIMI_CODE_HOME: path.join(home, 'absent-kimi'),
    XDG_CONFIG_HOME: path.join(home, '.config') };
  const cli = path.resolve(__dirname, '../bin/hyperbdr-workflow.js');
  const parent = path.join(home, '@anthropic-ai/claude-code/cli.js');
  fs.mkdirSync(path.dirname(parent), { recursive: true });
  fs.writeFileSync(parent, `const {spawnSync}=require('node:child_process');
const result=spawnSync(process.execPath,process.argv.slice(2),{stdio:'inherit'});
process.exit(result.status ?? 1);`);
  const run = command => spawnSync(process.execPath,
    [parent, cli, command, '--home', options.root, '--json'], {
      env, shell: false, encoding: 'utf8', timeout: 30000,
    });
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  fs.mkdirSync(path.join(home, '.gemini'));
  const installed = run('install');
  assert.equal(installed.status, 0, installed.stderr + installed.stdout);
  assert.deepEqual(JSON.parse(installed.stdout).detectedHosts, ['claude']);
  assert.equal(fs.existsSync(path.join(home, '.gemini/skills')), false);
  fs.appendFileSync(path.join(home, '.claude/skills/hyperbdr-login/SKILL.md'), '\nchanged');
  const doctor = run('doctor');
  assert.equal(doctor.status, 1);
  const result = JSON.parse(doctor.stdout);
  assert.equal(result.results.find(item => item.host === 'claude').success, false);
  assert.equal(result.results.length, 1);
});

test('automatic discovery rejects linked managed state without touching target', { skip: process.platform === 'win32' }, t => {
  const options = { ...fixture(t), env: { CLAUDECODE: '1' }, ancestors: [], userHome: path.join(os.tmpdir(), crypto.randomUUID()) };
  const foreign = path.join(options.base, 'foreign');
  fs.mkdirSync(foreign);
  fs.mkdirSync(options.root);
  fs.symlinkSync(foreign, path.join(options.root, 'hosts'));
  assert.throws(() => performAutomatic(options), /symlink/);
  assert.deepEqual(fs.readdirSync(foreign), []);
});

test('installer connection options persist private settings without exposing the ApiKey', t => {
  const options = fixture(t);
  const home = path.join(options.base, 'user');
  const configuration = path.join(options.base, 'private connection');
  const env = { ...process.env, HOME: home, USERPROFILE: home,
    HYPERBDR_WORKFLOW_CONFIG_HOME: configuration, HYPERBDR_API_KEY: '' };
  const key = 'sl_agent_' + 'b'.repeat(64);
  const cli = path.resolve(__dirname, '../bin/hyperbdr-workflow.js');
  const run = args => spawnSync(process.execPath,
    [cli, ...args, '--host', 'directory', '--home', options.root, '--json'],
    { env, shell: false, encoding: 'utf8', timeout: 30000 });
  const first = run(['install', '--url', 'https://bdr.example.test:10443', '--api-key', key]);
  assert.equal(first.status, 0, first.stderr);
  assert.equal((first.stdout + first.stderr).includes(key), false);
  const summary = JSON.parse(first.stdout);
  assert.equal(summary.connection.apiKeyConfigured, true);
  assert.equal(summary.connection.insecure, true);
  assert.match(first.stderr, /certificate validation is disabled/);
  const settings = path.join(summary.connection.configHome, 'installer-connection.json');
  assert.equal(JSON.parse(fs.readFileSync(settings)).apiKey, key);
  assert.equal(fs.existsSync(path.join(configuration, 'installer-connection.json')), false);
  assert.equal(fs.readFileSync(path.join(options.root, 'installation.json'), 'utf8').includes(key), false);
  assert.equal(fs.readFileSync(path.join(summary.plugin, 'skills/hyperbdr-login/SKILL.md'), 'utf8').includes(key), false);
  const update = run(['update', '--url', 'https://bdr.example.test:10443']);
  assert.equal(update.status, 0, update.stderr);
  assert.equal(JSON.parse(update.stdout).connection.insecure, true);
  assert.equal(JSON.parse(fs.readFileSync(settings)).apiKey, key);
  const explicit = run(['install', '--api-key', key, '--insecure']);
  assert.equal(explicit.status, 0, explicit.stderr);
  assert.equal((explicit.stdout + explicit.stderr).includes(key), false);
});

test('bad connection options fail before installation or private file writes', t => {
  const options = fixture(t);
  const configuration = path.join(options.base, 'private');
  const env = { ...process.env, HYPERBDR_WORKFLOW_CONFIG_HOME: configuration, HYPERBDR_API_KEY: '' };
  const cli = path.resolve(__dirname, '../bin/hyperbdr-workflow.js');
  for (const args of [
    ['install', '--url', 'https://example.test/?secret=private'],
    ['install', '--url', 'https://example.test', '--api-key', 'invalid-private-key'],
    ['install', '--hyperbdr-url', 'https://example.test'],
    ['install', '--verify-tls'],
    ['install', '--api-key-file', 'unused'],
    ['doctor', '--url', 'https://example.test'],
  ]) {
    const result = spawnSync(process.execPath,
      [cli, ...args, '--host', 'directory', '--home', options.root], {
        env, shell: false, encoding: 'utf8', timeout: 30000,
      });
    assert.equal(result.status, 1);
    assert.equal((result.stdout + result.stderr).includes('invalid-private-key'), false);
    assert.equal(fs.existsSync(options.root), false);
    assert.equal(fs.existsSync(configuration), false);
  }
});

test('successive connection prompts reuse the installed plugin and preserve all saved environments', t => {
  const options = fixture(t);
  const configuration = path.join(options.base, 'environments');
  const env = { ...process.env, HYPERBDR_WORKFLOW_CONFIG_HOME: configuration,
    HYPERBDR_WORKFLOW_CONTEXT_ROOT: '', HYPERBDR_WORKFLOW_SESSION: '',
    HYPERBDR_WORKFLOW_CONTEXT: '', HYPERBDR_API_KEY: '', HYPERBDR_UPDATE_CHECK: '0' };
  const cli = path.resolve(__dirname, '../bin/hyperbdr-workflow.js');
  const run = args => spawnSync(process.execPath, [cli, ...args,
    '--host', 'directory', '--home', options.root, '--json'],
  { env, encoding: 'utf8', timeout: 30000 });
  const firstKey = 'sl_agent_' + 'd'.repeat(64);
  const secondKey = 'sl_agent_' + 'e'.repeat(64);
  require('../../hyperbdr-workflow-plugin/scripts/connection-settings').writeConnection({
    url: 'https://legacy.example.test', apiKey: firstKey, env });
  let result = run(['install', '--url', 'https://first.example.test', '--api-key', firstKey, '--name', 'first']);
  assert.equal(result.status, 0, result.stderr);
  const state = path.join(options.root, 'installation.json');
  const before = fs.readFileSync(state);
  const preset = fs.readFileSync(path.join(configuration, 'installer-connection.json'));
  result = run(['install', '--url', 'https://second.example.test', '--api-key', secondKey, '--name', 'second']);
  assert.equal(result.status, 0, result.stderr);
  const second = JSON.parse(result.stdout);
  assert.equal(second.pluginReused, true);
  assert.equal(second.connection.connectionVerified, false);
  assert.deepEqual(fs.readFileSync(state), before);
  assert.deepEqual(fs.readFileSync(path.join(configuration, 'installer-connection.json')), preset);
  assert.equal(fs.existsSync(path.join(configuration, 'active-context.json')), false);
  result = run(['install', '--url', 'https://second.example.test', '--api-key', secondKey, '--name', 'second']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).connection.id, second.connection.id);
  assert.equal(JSON.parse(result.stdout).connection.reused, true);
  result = run(['env', 'list']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).environments.length, 2);
  assert.equal((result.stdout + result.stderr).includes(firstKey), false);
  assert.equal((result.stdout + result.stderr).includes(secondKey), false);
  result = run(['env', 'add', '--url', 'https://second.example.test', '--api-key', firstKey, '--name', 'other-account']);
  assert.equal(result.status, 0, result.stderr);
  result = run(['env', 'add', '--url', 'https://second.example.test']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Multiple saved accounts/);
  assert.deepEqual(fs.readFileSync(state), before);
});

test('env verification switches only on success and env-only commands do not require client detection or installation', t => {
  const options = fixture(t);
  const configuration = path.join(options.base, 'environments');
  const hook = path.join(options.base, 'fake-cli.cjs');
  fs.writeFileSync(hook, `
const args = process.argv.slice(1);
if (['config', 'host'].includes(require('node:path').basename(args[0] || ''))) {
  if (args.includes('--help')) console.log('--scene string --api-key string');
  else if(args[1] === 'get') console.log(JSON.stringify({
    host:process.env.HYPERBDR_HOST,scene:process.env.HYPERBDR_SCENE,
    insecure:process.env.HYPERBDR_INSECURE === 'true',debug:false
  }));
  else console.log(JSON.stringify({status:process.env.TEST_VERIFY_FAIL ? 'failed' : 'ok'}));
  process.exit(0);
}
`);
  const env = { ...process.env, HYPERBDR_WORKFLOW_CONFIG_HOME: configuration,
    HYPERBDR_WORKFLOW_CONTEXT_ROOT: '', HYPERBDR_WORKFLOW_SESSION: '',
    HYPERBDR_WORKFLOW_CONTEXT: '', HYPERBDR_API_KEY: '', HYPERBDR_UPDATE_CHECK: '0',
    HYPERBDR_WORKFLOW_CLI: process.execPath, NODE_OPTIONS: `--require=${JSON.stringify(hook)}` };
  const cli = path.resolve(__dirname, '../bin/hyperbdr-workflow.js');
  const run = (args, extra = {}) => spawnSync(process.execPath,
    [cli, ...args, '--home', options.root, '--json'],
    { env: { ...env, ...extra }, encoding: 'utf8', timeout: 30000 });
  const key = 'sl_agent_' + 'f'.repeat(64);
  let result = run(['env', 'add', '--name', 'first', '--url', 'https://first.example.test', '--api-key', key, '--connect']);
  assert.equal(result.status, 0, result.stderr);
  const first = JSON.parse(result.stdout);
  assert.equal(first.connectionVerified, true);
  const pointer = path.join(configuration, 'active-context.json');
  const before = fs.readFileSync(pointer);
  result = run(['env', 'add', '--name', 'second', '--url', 'https://second.example.test', '--api-key', key, '--save-only']);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(fs.readFileSync(pointer), before);
  result = run(['env', 'use', '--name', 'second'], { TEST_VERIFY_FAIL: '1' });
  assert.equal(result.status, 1);
  assert.deepEqual(fs.readFileSync(pointer), before);
  result = run(['env', 'use', '--name', 'second']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).endpoint, 'https://second.example.test');
  result = run(['env', 'use', '--name', first.id]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).id, first.id);
  assert.equal(fs.existsSync(options.root), false);
  assert.equal((result.stdout + result.stderr).includes(key), false);
  result = run(['install', '--host', 'directory', '--url', 'https://second.example.test',
    '--api-key', key, '--name', 'second', '--connect']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).connection.connectionVerified, true);
  const installed = fs.readFileSync(path.join(options.root, 'installation.json'));
  result = run(['install', '--host', 'directory', '--url', 'https://first.example.test',
    '--api-key', key, '--name', 'first', '--connect']);
  assert.equal(result.status, 0, result.stderr);
  const reused = JSON.parse(result.stdout);
  assert.equal(reused.pluginReused, true);
  assert.equal(reused.connection.active, true);
  assert.equal(reused.connection.id, first.id);
  assert.deepEqual(fs.readFileSync(path.join(options.root, 'installation.json')), installed);
  result = run(['env', 'add', '--url', 'https://migration.example.test', '--name', 'migration',
    '--api-key', key, '--product', 'HyperMotion']);
  assert.equal(result.status, 0, result.stderr);
  result = run(['env', 'add', '--url', 'https://migration.example.test']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).product, 'hypermotion');
  assert.equal(JSON.parse(result.stdout).reused, true);
});

test('first save-only install never creates an effective legacy connection or verifies the candidate', t => {
  const options = fixture(t);
  const configuration = path.join(options.base, 'private');
  const env = { ...process.env, HYPERBDR_WORKFLOW_CONFIG_HOME: configuration,
    HYPERBDR_WORKFLOW_CONTEXT_ROOT: '', HYPERBDR_WORKFLOW_CONTEXT: '',
    HYPERBDR_WORKFLOW_SESSION: '', HYPERBDR_API_KEY: '', HYPERBDR_HOST: '',
    HYPERBDR_UPDATE_CHECK: '0' };
  const result = spawnSync(process.execPath, [path.resolve(__dirname, '../bin/hyperbdr-workflow.js'),
    'install', '--host', 'directory', '--home', options.root, '--url', 'https://saved.example.test',
    '--api-key', 'sl_agent_' + 'a'.repeat(64), '--save-only', '--json'],
  { env, encoding: 'utf8', timeout: 30000 });
  assert.equal(result.status, 0, result.stderr);
  const saved = JSON.parse(result.stdout).connection;
  assert.equal(saved.connectionVerified, false);
  assert.equal(fs.existsSync(path.join(configuration, 'installer-connection.json')), false);
  assert.equal(fs.existsSync(path.join(configuration, 'active-context.json')), false);
  const { connectionEnvironment } = require('../../hyperbdr-workflow-plugin/scripts/connection-settings');
  assert.equal(connectionEnvironment(['host', 'list'], env).HYPERBDR_HOST, '');
  assert.equal(connectionEnvironment(['host', 'list'], env).HYPERBDR_API_KEY, '');
  assert.throws(() => connectionEnvironment(['host', 'list'], {
    ...env, HYPERBDR_WORKFLOW_CONTEXT: saved.contextFile }));
});

test('adding a connection keeps a different valid installed release rather than silently upgrading', t => {
  const options = fixture(t);
  changed(options.payload);
  perform({ ...options, host: 'directory' });
  const before = fs.readFileSync(path.join(options.root, 'installation.json'));
  const key = 'sl_agent_' + 'a'.repeat(64);
  const result = spawnSync(process.execPath, [path.resolve(__dirname, '../bin/hyperbdr-workflow.js'),
    'install', '--host', 'directory', '--home', options.root,
    '--url', 'https://another.example.test', '--json'], {
    env: { ...process.env, HYPERBDR_WORKFLOW_CONFIG_HOME: path.join(options.base, 'private'),
      HYPERBDR_WORKFLOW_CONTEXT_ROOT: '', HYPERBDR_WORKFLOW_CONTEXT: '',
      HYPERBDR_WORKFLOW_SESSION: '', HYPERBDR_API_KEY: key, HYPERBDR_UPDATE_CHECK: '0' },
    encoding: 'utf8', timeout: 30000,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).pluginReused, true);
  assert.deepEqual(fs.readFileSync(path.join(options.root, 'installation.json')), before);
  assert.equal((result.stdout + result.stderr).includes(key), false);
});

function fixture(t) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-npx-test-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, 'install with spaces');
  const payload = path.join(base, 'payload');
  const source = path.resolve(__dirname, '../payload');
  fs.cpSync(source, payload, { recursive: true });
  return { base, root, payload, host: 'codex', ancestors: [] };
}

function changed(payload) {
  const file = path.join(payload, 'plugin/README.md');
  fs.appendFileSync(file, '\nFixture release.\n');
  const indexFile = path.join(payload, 'integrity.json');
  const index = JSON.parse(fs.readFileSync(indexFile));
  index['README.md'] = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  fs.writeFileSync(indexFile, JSON.stringify(index));
}

function host({ jsonQueries = true, pluginJson = jsonQueries, marketplaceJson = jsonQueries } = {}) {
  const calls = [];
  const installed = new Set();
  const marketplaces = new Set();
  const roots = new Map();
  let fail = '';
  const runner = (command, args, options) => {
    assert.equal(options.shell, false);
    calls.push(args);
    if (args.at(-1) === '--help') {
      const json = args[1] === 'list' ? pluginJson : args[2] === 'list' && marketplaceJson;
      return { status: 0, stdout: 'Usage: codex command [OPTIONS]\n' + (json ? '  --json\n' : '') };
    }
    const action = args.slice(0, 3).join(' ');
    if (!args.includes('list')) {
      assert.equal(args.includes('--json'), false, 'Mutations must work on CLIs without JSON flags');
    }
    if (fail && action.startsWith(fail)) return { status: 1, stdout: '' };
    if (action === 'plugin marketplace add') {
      const value = JSON.parse(fs.readFileSync(path.join(args[3], '.agents/plugins/marketplace.json')));
      marketplaces.add(value.name);
      roots.set(value.name, args[3]);
    } else if (action === 'plugin marketplace remove') marketplaces.delete(args[3]);
    else if (action === 'plugin marketplace list') {
      assert.equal(args.includes('--json'), marketplaceJson);
      return { status: 0, stdout: marketplaceJson
        ? JSON.stringify({ marketplaces: [...marketplaces].map(name => ({ name })) })
        : ([...marketplaces].map(name => `${name}  ${roots.get(name)}`).join('\r\n') ||
          'No configured plugin marketplaces.') + '\r\n' };
    }
    else if (args[1] === 'add') installed.add(args[2].split('@')[1]);
    else if (args[1] === 'remove') installed.delete(args[2].split('@')[1]);
    else if (args[1] === 'list') {
      assert.equal(args.includes('--json'), pluginJson);
      const selected = args.includes('--marketplace') ? [args[3]].filter(name => installed.has(name)) : [...installed];
      return { status: 0, stdout: pluginJson
        ? JSON.stringify({ installed: selected.map(marketplace =>
          ({ name: 'hyperbdr-workflow-plugin', marketplaceName: marketplace, installed: true, enabled: true })) })
        : (selected.map(marketplace => `Marketplace \`${marketplace}\`\r\nPath: ${path.join(roots.get(marketplace), '.agents/plugins/marketplace.json')}\r\n  hyperbdr-workflow-plugin@${marketplace} (installed, enabled)`).join('\r\n') ||
          'No marketplace plugins found.') + '\r\n' };
    }
    return { status: 0, stdout: '{}' };
  };
  return { runner, calls, installed, marketplaces, roots, fail: value => { fail = value; } };
}

test('complete directory install persists lifecycle skill and shared files; repeat is idempotent', t => {
  const options = { ...fixture(t), host: 'directory' };
  const first = perform(options);
  const stat = fs.statSync(path.join(first.plugin, 'README.md'));
  assert.equal(first.verified, false);
  for (const relative of ['skills/hyperbdr-login/SKILL.md', 'skills/hyperbdr-workflow/SKILL.md',
    'skills/hyperbdr-agent-lifecycle/SKILL.md',
    'skills/hyperbdr-troubleshoot/SKILL.md', 'skills/hyperbdr-dr-operations/SKILL.md',
    'skills/hyperbdr-workflow/references/intent-and-scope.md',
    'skills/hyperbdr-agent-lifecycle/references/linux-reconnect.md',
    'scripts/linux-agent-reconnect.js',
    'scripts/cli-manager.js', 'scripts/connection-settings.js', 'templates/huawei-object.env.example',
    'templates/openstack-object.env.example',
    'scripts/validate-openstack-object-input.js',
    'scripts/validate-openstack-object-boot-config.js',
    'skills/hyperbdr-workflow/references/openstack-object-boot-config.md',
    'templates/huawei-object-account.env.example',
    'scripts/validate-huawei-object-account-input.js',
    'skills/hyperbdr-workflow/references/huawei-object-account-template.md',
    'scripts/validate-huawei-object-boot-config.js',
    'skills/hyperbdr-workflow/references/huawei-object-boot-config.md',
    'templates/aliyun-object-account.env.example',
    'scripts/validate-aliyun-object-account-input.js',
    'skills/hyperbdr-workflow/references/aliyun-object-account-template.md',
    'scripts/validate-aliyun-object-boot-config.js',
    'skills/hyperbdr-workflow/references/aliyun-object-boot-config.md',
    'scripts/validate-aliyun-block-boot-config.js',
    'scripts/aliyun-block-bandwidth.js',
    'skills/hyperbdr-workflow/references/aliyun-block-bandwidth.md',
    'skills/hyperbdr-workflow/references/aliyun-disk-selection.md',
    'skills/hyperbdr-workflow/references/aliyun-block-gateway-template.md',
    'skills/hyperbdr-workflow/references/aliyun-block-boot-config-template.md',
    'scripts/readiness.js',
    'scripts/wait-resource.js',
    'scripts/wait-cloud-account.js',
    'scripts/workflow-state.js',
    'scripts/workflow-catalog.js',
    'templates/source-host-windows.env.example',
    'scripts/validate-agent-batch.js',
    'scripts/reconcile-agent-batch.js',
    'skills/hyperbdr-workflow/scripts/agent.py',
    'skills/hyperbdr-workflow/scripts/windows-agent.py',
    'skills/hyperbdr-workflow/references/agent.md',
    'skills/hyperbdr-workflow/references/windows-agent.md',
    'skills/hyperbdr-workflow/references/workflow-state.md',
    'skills/hyperbdr-workflow/references/long-running-tasks.md',
    'skills/hyperbdr-workflow/references/goal-driven-planning.md',
    'skills/hyperbdr-workflow/references/target-reuse.md',
    'skills/hyperbdr-workflow/references/beginner-onboarding.md',
    'skills/hyperbdr-workflow/references/presales-solution-plan.md',
    'skills/hyperbdr-workflow/references/cli-installation.md',
    'skills/hyperbdr-workflow/references/openstack-object-storage-template.md',
    '.codex-plugin/plugin.json']) {
    assert.ok(fs.statSync(path.join(first.plugin, relative)).isFile());
  }
  assert.equal(fs.existsSync(path.join(first.plugin,
    'skills/hyperbdr-login/scripts/browser-launcher.js')), false);
  const second = perform(options);
  assert.equal(second.plugin, first.plugin);
  assert.equal(second.unchanged, true);
  assert.equal(fs.statSync(path.join(second.plugin, 'README.md')).mtimeMs, stat.mtimeMs);
  assert.equal(perform({ ...options, command: 'doctor' }).integrityVerified, true);
});

for (const selectedHost of ['claude', 'opencode', 'gemini', 'copilot', 'cursor', 'qwen', 'kimi', 'workbuddy', 'skills']) {
  test(`${selectedHost} skill entries support isolated install, repeat, update, doctor and uninstall`, t => {
    const options = { ...fixture(t), host: selectedHost };
    options.skillsDir = path.join(options.base, 'host skills with spaces');
    options.runner = () => { throw new Error('Skill registration must not launch Codex'); };
    const first = perform(options);
    assert.equal(first.skillsRegistered, true);
    for (const name of ['hyperbdr-troubleshoot', 'hyperbdr-dr-operations']) {
      assert.ok(fs.readFileSync(path.join(options.skillsDir, name, 'SKILL.md'), 'utf8')
        .includes(JSON.stringify(path.join(first.plugin, 'skills', name, 'SKILL.md'))));
    }
    assert.ok(fs.readFileSync(path.join(options.skillsDir,
      'hyperbdr-agent-lifecycle/SKILL.md'), 'utf8').includes(JSON.stringify(
      path.join(first.plugin, 'skills/hyperbdr-agent-lifecycle/SKILL.md'))));
    assert.equal(first.verified, false);
    const entry = path.join(options.skillsDir, 'hyperbdr-workflow/SKILL.md');
    const source = path.join(first.plugin, 'skills/hyperbdr-workflow/SKILL.md');
    assert.ok(fs.readFileSync(entry, 'utf8').includes(JSON.stringify(source)));
    assert.ok(fs.existsSync(path.join(first.plugin, 'scripts/cli-manager.js')));
    const modified = fs.statSync(entry).mtimeMs;
    assert.equal(perform(options).unchanged, true);
    assert.equal(fs.statSync(entry).mtimeMs, modified);
    assert.equal(perform({ ...options, command: 'doctor' }).skillsRegistered, true);
    changed(options.payload);
    const second = perform({ ...options, command: 'update' });
    assert.notEqual(second.plugin, first.plugin);
    assert.ok(fs.readFileSync(entry, 'utf8').includes(JSON.stringify(
      path.join(second.plugin, 'skills/hyperbdr-workflow/SKILL.md'))));
    assert.ok(fs.existsSync(source), 'Old workflows retain their complete resource tree');
    assert.equal(perform({ ...options, command: 'doctor' }).integrityVerified, true);
    fs.writeFileSync(path.join(options.skillsDir, 'unrelated.txt'), 'keep');
    perform({ ...options, command: 'uninstall', yes: true });
    assert.equal(fs.existsSync(entry), false);
    assert.equal(fs.existsSync(path.join(options.skillsDir, 'hyperbdr-agent-lifecycle')), false);
    for (const name of ['hyperbdr-troubleshoot', 'hyperbdr-dr-operations']) {
      assert.equal(fs.existsSync(path.join(options.skillsDir, name)), false);
    }
    assert.ok(fs.existsSync(path.join(options.skillsDir, 'unrelated.txt')));
    assert.ok(fs.existsSync(source));
    assert.equal(perform({ ...options, command: 'uninstall', yes: true }).installed, false);
  });
}

for (const [selectedHost, relative] of [
  ['gemini', '.gemini'], ['copilot', '.copilot'], ['cursor', '.cursor'],
  ['qwen', '.qwen'], ['kimi', '.kimi-code'],
]) {
  test(`${selectedHost} uses its documented user directory without directory-based host selection`, t => {
    const markers = { gemini: { GEMINI_CLI: '1' }, copilot: { COPILOT_AGENT_SESSION_ID: 'test' },
      cursor: { CURSOR_AGENT: '1' }, qwen: { QWEN_CODE: '1' }, kimi: { KIMI_SESSION_ID: 'test' } };
    const options = { ...fixture(t), host: selectedHost, env: markers[selectedHost] };
    options.userHome = path.join(options.base, 'isolated user');
    options.runner = () => { throw new Error('Must not launch a host'); };
    const configuration = path.join(options.userHome, relative);
    assert.throws(() => selectHost('auto', options.root, options.userHome, {}, []), /Cannot identify/);
    fs.mkdirSync(configuration, { recursive: true });
    assert.equal(selectHost('auto', options.root, options.userHome, options.env, []), selectedHost);
    const installed = perform(options);
    assert.equal(installed.skillsDirectory, path.join(configuration, 'skills'));
    assert.equal(installed.verified, false);
    assert.equal(perform({ ...options, host: 'auto', command: 'doctor' }).host, selectedHost);
    perform({ ...options, host: 'auto', command: 'uninstall', yes: true });
    assert.equal(fs.existsSync(path.join(configuration, 'skills/hyperbdr-login')), false);
    assert.ok(fs.existsSync(configuration));
    const otherRoot = path.join(options.base, 'other root');
    fs.mkdirSync(path.join(options.userHome, '.claude'), { recursive: true });
    assert.equal(selectHost('auto', otherRoot, options.userHome, options.env, []), selectedHost);
  });
}

test('two-skill legacy release upgrades to five skills and rolls back without losing retained resources', t => {
  const options = { ...fixture(t), host: 'claude' };
  options.skillsDir = path.join(options.base, 'skills');
  options.runner = () => { throw new Error('Must not invoke a host'); };
  const current = path.join(options.base, 'current-payload');
  fs.cpSync(options.payload, current, { recursive: true });
  const indexFile = path.join(options.payload, 'integrity.json');
  const index = JSON.parse(fs.readFileSync(indexFile));
  const optionalSkills = ['hyperbdr-agent-lifecycle', 'hyperbdr-troubleshoot', 'hyperbdr-dr-operations'];
  for (const name of Object.keys(index)) {
    if (optionalSkills.some(skill => name.startsWith(`skills/${skill}/`)) ||
        name === 'scripts/linux-agent-reconnect.js') {
      fs.rmSync(path.join(options.payload, 'plugin', name));
      delete index[name];
    }
  }
  for (const name of optionalSkills) {
    fs.rmSync(path.join(options.payload, 'plugin/skills', name), { recursive: true });
  }
  fs.writeFileSync(indexFile, JSON.stringify(index));
  const old = perform(options);
  assert.equal(fs.existsSync(path.join(options.skillsDir, 'hyperbdr-agent-lifecycle')), false);
  assert.equal(perform({ ...options, command: 'doctor' }).skillsRegistered, true);
  const updated = perform({ ...options, payload: current, command: 'update' });
  for (const name of optionalSkills) {
    assert.ok(fs.existsSync(path.join(options.skillsDir, name, 'SKILL.md')));
  }
  assert.ok(fs.readFileSync(path.join(options.skillsDir, 'hyperbdr-agent-lifecycle/SKILL.md'),
    'utf8').includes(JSON.stringify(path.join(updated.plugin, 'skills/hyperbdr-agent-lifecycle/SKILL.md'))));
  assert.ok(fs.existsSync(path.join(old.plugin, 'skills/hyperbdr-workflow/SKILL.md')));
  assert.equal(perform({ ...options, command: 'doctor' }).integrityVerified, true);
  const lifecycle = path.join(options.skillsDir, 'hyperbdr-agent-lifecycle/SKILL.md');
  const original = fs.readFileSync(lifecycle, 'utf8');
  const workflow = fs.readFileSync(path.join(options.skillsDir, 'hyperbdr-workflow/SKILL.md'), 'utf8');
  fs.appendFileSync(lifecycle, '\nUser-owned changes.\n');
  assert.throws(() => perform({ ...options, command: 'update' }), /foreign or modified/);
  assert.equal(fs.readFileSync(path.join(options.skillsDir, 'hyperbdr-workflow/SKILL.md'), 'utf8'),
    workflow, 'No entries may change before all ownership checks pass');
  fs.writeFileSync(lifecycle, original);
  perform({ ...options, command: 'update' });
  assert.equal(fs.existsSync(lifecycle), false);
  for (const name of optionalSkills) {
    assert.equal(fs.existsSync(path.join(options.skillsDir, name)), false);
  }
  assert.equal(perform({ ...options, command: 'doctor' }).integrityVerified, true);
  perform({ ...options, payload: current, command: 'update' });
  assert.equal(fs.readFileSync(lifecycle, 'utf8'), original);
  assert.equal(perform({ ...options, command: 'doctor' }).integrityVerified, true);
  perform({ ...options, command: 'uninstall', yes: true });
  assert.equal(fs.existsSync(path.join(options.skillsDir, 'hyperbdr-agent-lifecycle')), false);
});

test('new diagnostic entry ownership is checked before any legacy entry update', t => {
  const options = { ...fixture(t), host: 'claude' };
  options.skillsDir = path.join(options.base, 'skills');
  perform(options);
  const entry = path.join(options.skillsDir, 'hyperbdr-troubleshoot/SKILL.md');
  const workflow = path.join(options.skillsDir, 'hyperbdr-workflow/SKILL.md');
  const before = fs.readFileSync(workflow);
  fs.appendFileSync(entry, '\nLocal diagnostic customization.\n');
  changed(options.payload);
  for (const command of ['update', 'uninstall', 'doctor']) {
    assert.throws(() => perform({ ...options, command, yes: true }), /foreign or modified/);
    assert.deepEqual(fs.readFileSync(workflow), before);
    assert.match(fs.readFileSync(entry, 'utf8'), /Local diagnostic customization/);
  }
});

test('Kimi data-root override is honored without falling back to unrelated legacy directories', t => {
  const options = { ...fixture(t), host: 'kimi' };
  options.userHome = path.join(options.base, 'user');
  const dataRoot = path.join(options.base, 'kimi data');
  options.env = { KIMI_CODE_HOME: dataRoot };
  fs.mkdirSync(path.join(options.userHome, '.kimi'), { recursive: true });
  assert.throws(() => selectHost('auto', options.root, options.userHome, options.env, []), /Cannot identify/);
  fs.mkdirSync(dataRoot);
  assert.equal(selectHost('auto', options.root, options.userHome,
    { ...options.env, KIMI_SESSION_ID: 'test' }, []), 'kimi');
  assert.equal(perform(options).skillsDirectory, path.join(dataRoot, 'skills'));
  assert.equal(fs.existsSync(path.join(options.userHome, '.kimi/skills')), false);
  assert.throws(() => skillDirectory('kimi', undefined, options.userHome,
    { KIMI_CODE_HOME: 'relative' }), /absolute/);
});

test('skill registration refuses foreign entries before writing either skill', t => {
  const options = { ...fixture(t), host: 'claude' };
  options.skillsDir = path.join(options.base, 'skills');
  const foreign = path.join(options.skillsDir, 'hyperbdr-workflow');
  fs.mkdirSync(foreign, { recursive: true });
  fs.writeFileSync(path.join(foreign, 'SKILL.md'), 'user-owned');
  assert.throws(() => perform(options), /foreign or modified/);
  assert.equal(fs.existsSync(path.join(options.skillsDir, 'hyperbdr-login')), false);
  assert.equal(fs.readFileSync(path.join(foreign, 'SKILL.md'), 'utf8'), 'user-owned');
});

test('modified skill entries block doctor, update and uninstall without deleting user files', t => {
  const options = { ...fixture(t), host: 'opencode' };
  options.skillsDir = path.join(options.base, 'skills');
  perform(options);
  const entry = path.join(options.skillsDir, 'hyperbdr-login/SKILL.md');
  fs.appendFileSync(entry, 'local modification');
  for (const command of ['doctor', 'update', 'uninstall']) {
    assert.throws(() => perform({ ...options, command, yes: true }), /foreign or modified/);
  }
  assert.match(fs.readFileSync(entry, 'utf8'), /local modification/);
});

test('missing skill entry is reported by doctor and repaired by repeat install', t => {
  const options = { ...fixture(t), host: 'claude' };
  options.skillsDir = path.join(options.base, 'skills');
  perform(options);
  fs.rmSync(path.join(options.skillsDir, 'hyperbdr-login'), { recursive: true });
  assert.throws(() => perform({ ...options, command: 'doctor' }), /missing/);
  perform(options);
  assert.equal(perform({ ...options, command: 'doctor' }).skillsRegistered, true);
});

test('CRLF canonical skills retain discoverable frontmatter', t => {
  const options = { ...fixture(t), host: 'claude' };
  options.skillsDir = path.join(options.base, 'skills');
  const file = path.join(options.payload, 'plugin/skills/hyperbdr-login/SKILL.md');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/\r?\n/g, '\r\n'));
  const indexFile = path.join(options.payload, 'integrity.json');
  const index = JSON.parse(fs.readFileSync(indexFile));
  index['skills/hyperbdr-login/SKILL.md'] =
    crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  fs.writeFileSync(indexFile, JSON.stringify(index));
  perform(options);
  const entry = fs.readFileSync(path.join(options.skillsDir, 'hyperbdr-login/SKILL.md'), 'utf8');
  assert.ok(entry.startsWith('---\nname: hyperbdr-login\n'));
  assert.equal(perform({ ...options, command: 'doctor' }).skillsRegistered, true);
});

test('interrupted multi-skill update resumes from its journal without losing old resources', t => {
  const options = { ...fixture(t), host: 'claude' };
  options.skillsDir = path.join(options.base, 'skills');
  const first = perform(options);
  changed(options.payload);
  const original = fs.renameSync;
  let interrupted = false;
  fs.renameSync = (from, to) => {
    if (!interrupted && to === path.join(options.skillsDir, 'hyperbdr-workflow/SKILL.md')) {
      interrupted = true;
      throw new Error('synthetic interruption');
    }
    return original(from, to);
  };
  try {
    assert.throws(() => perform({ ...options, command: 'update' }), /synthetic interruption/);
  } finally {
    fs.renameSync = original;
  }
  const state = JSON.parse(fs.readFileSync(path.join(options.root, 'installation.json')));
  assert.equal(state.active, path.basename(path.dirname(path.dirname(first.plugin))));
  assert.equal(state.releases.length, 2);
  perform({ ...options, command: 'update' });
  assert.equal(perform({ ...options, command: 'doctor' }).skillsRegistered, true);
  assert.ok(fs.existsSync(path.join(first.plugin, 'scripts/cli-manager.js')));
});

test('skill registrations retain their destination across auto runs and reject changed destinations', t => {
  const options = { ...fixture(t), host: 'claude', env: { CLAUDECODE: '1' } };
  options.userHome = path.join(options.base, 'user');
  const first = perform(options);
  assert.equal(first.skillsDirectory, path.join(options.userHome, '.claude/skills'));
  assert.equal(perform({ ...options, host: 'auto', command: 'doctor' }).skillsRegistered, true);
  assert.throws(() => perform({ ...options, skillsDir: path.join(options.base, 'other') }),
    /Skill directory changed/);
});

test('automatic host selection ignores configured directories without runtime evidence', t => {
  const { base, root } = fixture(t);
  const user = path.join(base, 'user');
  assert.throws(() => selectHost('auto', root, user, {}, []), /Cannot identify/);
  fs.mkdirSync(path.join(user, '.claude'), { recursive: true });
  assert.throws(() => selectHost('auto', root, user, {}, []), /Cannot identify/);
  fs.mkdirSync(path.join(user, '.config/opencode'), { recursive: true });
  assert.equal(selectHost('auto', root, user, { CLAUDECODE: '1' }, []), 'claude');
  assert.equal(selectHost('opencode', root, user, {}), 'opencode');
  assert.equal(skillDirectory('opencode', undefined, user, {}),
    path.join(user, '.config/opencode/skills'));
  assert.equal(skillDirectory('workbuddy', undefined, user, {}), path.join(user, '.workbuddy/skills'));
  assert.throws(() => skillDirectory('skills', undefined, user, {}), /--skills-dir/);
  assert.throws(() => skillDirectory('claude', 'relative', user, {}), /absolute/);
});

test('WorkBuddy automatic install registers five entries only in its own loader directory', t => {
  const options = { ...fixture(t), env: {}, ancestors: ['"C:\\Apps\\WorkBuddy.exe"'] };
  options.userHome = path.join(options.base, 'user');
  for (const client of ['.claude', '.codex', '.gemini']) {
    fs.mkdirSync(path.join(options.userHome, client), { recursive: true });
  }
  const result = performAutomatic(options);
  assert.equal(result.success, true);
  assert.deepEqual(result.detectedHosts, ['workbuddy']);
  const directory = path.join(options.userHome, '.workbuddy/skills');
  for (const name of ['hyperbdr-login', 'hyperbdr-workflow', 'hyperbdr-agent-lifecycle',
    'hyperbdr-troubleshoot', 'hyperbdr-dr-operations']) {
    assert.ok(fs.readFileSync(path.join(directory, name, 'SKILL.md'), 'utf8').includes(`name: ${name}`));
  }
  for (const client of ['.claude', '.codex', '.gemini']) {
    assert.equal(fs.existsSync(path.join(options.userHome, client, 'skills')), false);
  }
  assert.equal(performAutomatic({ ...options, command: 'doctor' }).success, true);
  assert.equal(performAutomatic({ ...options, command: 'uninstall', yes: true }).success, true);
  assert.equal(fs.existsSync(path.join(directory, 'hyperbdr-workflow')), false);
});

test('automatic mode never silently falls back to portable extraction or a recorded host', t => {
  const options = { ...fixture(t), host: 'auto', env: {} };
  options.userHome = path.join(options.base, 'user');
  options.runner = () => { throw new Error('Must not launch a host'); };
  assert.throws(() => perform(options), /Cannot identify/);
  perform({ ...options, host: 'directory' });
  fs.mkdirSync(path.join(options.userHome, '.claude'), { recursive: true });
  assert.throws(() => perform(options), /Cannot identify/);
});

test('skill registrations reject symlink destinations', { skip: process.platform === 'win32' }, t => {
  const options = { ...fixture(t), host: 'claude' };
  const target = path.join(options.base, 'real-skills');
  fs.mkdirSync(target);
  options.skillsDir = path.join(options.base, 'linked-skills');
  fs.symlinkSync(target, options.skillsDir);
  assert.throws(() => perform(options), /symlink/);
});

test('Codex registers a private marketplace and requires installed/enabled evidence', t => {
  const options = fixture(t);
  const mock = host();
  const first = perform({ ...options, runner: mock.runner });
  assert.equal(first.verified, true);
  assert.equal(mock.installed.size, 1);
  const mutations = () => mock.calls.filter(args => args.at(-1) !== '--help' &&
    !args.includes('list')).length;
  const writes = mutations();
  perform({ ...options, runner: mock.runner });
  assert.equal(mutations(), writes);
  assert.equal(perform({ ...options, command: 'doctor', runner: mock.runner }).verified, true);
});

test('Codex launch failures report sanitized process diagnostics', t => {
  const options = fixture(t);
  const error = Object.assign(new Error('sensitive local path and token must not be emitted'), { code: 'ENOENT' });
  assert.throws(() => perform({
    ...options,
    runner: () => ({ error, status: null, signal: null, stdout: '', stderr: '' }),
  }), failure => {
    assert.match(failure.message, /spawnError=ENOENT/);
    assert.match(failure.message, /exitCode=unavailable/);
    assert.match(failure.message, /timeout=no/);
    assert.doesNotMatch(failure.message, /sensitive local path|token/);
    return true;
  });
});

test('unknown, disabled and uninstalled host responses never claim loading', t => {
  const options = fixture(t);
  for (const response of [{ ok: true }, { installed: [] },
    { installed: [{ name: 'hyperbdr-workflow-plugin', installed: true, enabled: false }] },
    { plugins: [{ name: 'hyperbdr-workflow-plugin', installed: false, enabled: true }] }]) {
    const base = host();
    const runner = (command, args, settings) => args[1] === 'list' && args.at(-1) !== '--help'
      ? { status: 0, stdout: JSON.stringify(response) }
      : base.runner(command, args, settings);
    assert.throws(() => perform({ ...options, runner }), /cannot confirm|did not report/);
    assert.equal(JSON.parse(fs.readFileSync(path.join(options.root, 'installation.json'))).active, null);
    assert.equal(fs.existsSync(path.join(options.root, 'install.lock')), false);
  }
});

test('update verifies new content before detaching prior host; old files remain usable', t => {
  const options = fixture(t);
  const mock = host();
  const first = perform({ ...options, runner: mock.runner });
  changed(options.payload);
  assert.throws(() => perform({ ...options, command: 'update', runner: mock.runner }), /Finish active/);
  const second = perform({ ...options, command: 'update', runner: mock.runner, yes: true });
  assert.notEqual(second.plugin, first.plugin);
  assert.ok(fs.statSync(path.join(first.plugin, 'README.md')).isFile());
  assert.equal(mock.installed.size, 1);
  assert.equal(mock.marketplaces.size, 1);
  const remove = mock.calls.findIndex(args => args[1] === 'remove' && args.at(-1) !== '--help');
  assert.ok(mock.calls.slice(0, remove).filter(args => args[1] === 'list').length >= 2);
});

test('failed update keeps prior active release; retry completes interrupted registration', t => {
  const options = fixture(t);
  const mock = host();
  const first = perform({ ...options, runner: mock.runner });
  changed(options.payload);
  mock.fail('plugin add');
  assert.throws(() => perform({ ...options, command: 'update', runner: mock.runner, yes: true }), /Codex command failed/);
  const state = JSON.parse(fs.readFileSync(path.join(options.root, 'installation.json')));
  assert.equal(state.active, path.basename(path.dirname(path.dirname(first.plugin))));
  assert.equal(perform({ ...options, command: 'doctor', runner: mock.runner }).pending, true);
  mock.fail('');
  assert.equal(perform({ ...options, command: 'update', runner: mock.runner, yes: true }).installed, true);
  assert.equal(mock.installed.size, 1);
});

test('uninstall requires confirmation, detaches only owned host entries and preserves payload/config', t => {
  const options = fixture(t);
  const mock = host();
  const config = path.join(options.base, 'private-input.env');
  fs.writeFileSync(config, 'DO_NOT_TOUCH=');
  const first = perform({ ...options, runner: mock.runner });
  assert.throws(() => perform({ ...options, command: 'uninstall', runner: mock.runner }), /--yes/);
  mock.installed.add('unrelated');
  const removed = perform({ ...options, command: 'uninstall', runner: mock.runner, yes: true });
  assert.equal(removed.installed, false);
  assert.deepEqual([...mock.installed], ['unrelated']);
  assert.ok(fs.existsSync(first.plugin));
  assert.equal(fs.readFileSync(config, 'utf8'), 'DO_NOT_TOUCH=');
  assert.equal(perform({ ...options, command: 'uninstall', runner: mock.runner, yes: true }).installed, false);
});

test('uninstall resumes after marketplace detach failure', t => {
  const options = fixture(t);
  const mock = host();
  perform({ ...options, runner: mock.runner });
  mock.fail('plugin marketplace remove');
  assert.throws(() => perform({ ...options, command: 'uninstall', runner: mock.runner, yes: true }), /failed/);
  assert.equal(mock.installed.size, 0);
  mock.fail('');
  assert.equal(perform({ ...options, command: 'uninstall', runner: mock.runner, yes: true }).installed, false);
});

for (const [pluginJson, marketplaceJson] of [[true, true], [false, false], [false, true], [true, false]]) {
  test(`independent query modes pluginJSON=${pluginJson} marketplaceJSON=${marketplaceJson} preserve lifecycle and idempotency`, t => {
    const options = fixture(t);
    const mock = host({ pluginJson, marketplaceJson });
    const runner = mock.runner;
    const first = perform({ ...options, runner });
    assert.equal(first.verified, true);
    const mutations = () => mock.calls.filter(args => args.at(-1) !== '--help' && !args.includes('list')).length;
    const writes = mutations();
    assert.equal(perform({ ...options, runner }).unchanged, true);
    assert.equal(mutations(), writes);
    assert.equal(perform({ ...options, runner, command: 'doctor' }).verified, true);
    changed(options.payload);
    assert.throws(() => perform({ ...options, runner, command: 'update' }), /Finish active/);
    assert.equal(perform({ ...options, runner, command: 'update', yes: true }).verified, true);
    assert.equal(mock.installed.size, 1);
    assert.equal(mock.marketplaces.size, 1);
    assert.equal(perform({ ...options, runner, command: 'uninstall', yes: true }).installed, false);
    assert.equal(mock.installed.size, 0);
    assert.equal(mock.marketplaces.size, 0);
  });
}

test('BOM state and JSON-less queries verify without rewriting doctor input', t => {
  const options = fixture(t);
  const mock = host({ jsonQueries: false });
  perform({ ...options, runner: mock.runner });
  const file = path.join(options.root, 'installation.json');
  const content = '\uFEFF' + fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, content, 'utf8');
  assert.equal(perform({ ...options, command: 'doctor', runner: mock.runner }).verified, true);
  assert.equal(fs.readFileSync(file, 'utf8'), content);
  assert.equal(fs.existsSync(path.join(options.root, 'install.lock')), false);
});

test('Windows 0.132.0 supplied text distinguishes built-in snapshots from configured markets', () => {
  const root = 'C:\\Users\\Fixture User\\AppData\\Local\\hyperbdr-workflow\\releases\\0.1.0-56c5c6a15fcfa52e6660';
  const marketplace = 'hyperbdr-c005b3dcd7-0-1-0-56c5c6a15fcfa52e6660';
  const output = [
    'Marketplace `openai-primary-runtime`',
    'Path: C:\\Users\\Fixture User\\.cache\\codex-runtimes\\codex-primary-runtime\\plugins\\openai-primary-runtime\\.agents\\plugins\\marketplace.json',
    '  documents@openai-primary-runtime (installed, enabled)',
    '  pdf@openai-primary-runtime (installed, enabled)',
    'Marketplace `openai-curated`',
    'Path: C:\\Users\\Fixture User\\.codex\\.tmp\\plugins\\.agents\\plugins\\marketplace.json',
    '  linear@openai-curated (not installed)',
    '  github@openai-curated (not installed)',
    `Marketplace \`${marketplace}\``,
    `Path: ${root}\\.agents\\plugins\\marketplace.json`,
    `  hyperbdr-workflow-plugin@${marketplace} (installed, enabled)`,
  ].join('\r\n') + '\r\n';
  const plugins = textPlugins(output);
  assert.equal(plugins.length, 5);
  assert.equal(plugins[2].installed, false);
  assert.equal(plugins[2].enabled, false);
  assert.equal(plugins.at(-1).enabled, true);
  assert.equal(plugins.at(-1).marketplaceName, marketplace);
  const markets = textMarketplaces(`${marketplace}  \\\\?\\${root}\r\nopenai-primary-runtime  \\\\?\\C:\\Users\\Fixture User\\.cache\\runtime\r\n`);
  assert.equal(markets.length, 2);
  assert.equal(markets.some(item => item.name === 'openai-curated'), false);
  assert.equal(normalizeHostPath(markets[0].localRoot), normalizeHostPath(root));
  assert.equal(normalizeHostPath('\\\\?\\UNC\\server\\Share\\Folder\\'),
    normalizeHostPath('\\\\server\\share\\folder'));
  assert.notEqual(normalizeHostPath('/Case/Sensitive'), normalizeHostPath('/case/sensitive'));
  assert.deepEqual(textPlugins('\x1b[32m' + output + '\x1b[0m'), plugins);
});

test('text parsers reject ambiguous, incomplete, duplicate and unknown output without echoing it', () => {
  const header = 'Marketplace `example`\nPath: C:\\Users\\Fixture\\.agents\\plugins\\marketplace.json\n';
  const row = '  hyperbdr-workflow-plugin@example (installed, enabled)';
  for (const output of [
    '', 'private-fixture-output', '{}', row, 'Marketplace `example`', header + '  unexpected',
    header + row + '\n' + row, header + row + '\n' + header,
    header + row.replace('@example', '@foreign'),
    header + row.replace('installed, enabled', 'installed'),
    header + row.replace('installed, enabled', 'not installed, enabled'),
    header.replace('C:\\Users\\Fixture', 'relative') + row,
    header.replace('C:\\Users\\Fixture', '\\relative') + row,
    header + 'Path: C:\\another\n' + row,
    header + row + '\x1b[2J', 'No marketplace plugins found.\n' + header,
  ]) {
    assert.throws(() => textPlugins(output), error =>
      /Unrecognized Codex plugin list/.test(error.message) && !error.message.includes('private-fixture'));
  }
  for (const output of ['', '{}', 'example relative', 'example  relative',
    'example  C:\\one\nexample  C:\\two', 'No plugin marketplaces in scope.\nexample  C:\\one']) {
    assert.throws(() => textMarketplaces(output), /Unrecognized Codex marketplace list/);
  }
  assert.deepEqual(textPlugins('No marketplace plugins found.\r\n'), []);
  assert.deepEqual(textMarketplaces('No plugin marketplaces in scope.\r\n'), []);
  assert.deepEqual(textMarketplaces('No configured plugin marketplaces.\r\n'), []);
  assert.deepEqual(textMarketplaces('example\t/tmp/market with spaces\n'),
    [{ name: 'example', localRoot: '/tmp/market with spaces' }]);
  assert.equal(textPlugins(header + row.replace('enabled', 'disabled'))[0].enabled, false);
});

for (const kind of ['plugin', 'marketplace']) {
  test(`unknown ${kind} text fails preflight before journaling or registration`, t => {
    const options = fixture(t);
    const mock = host({ jsonQueries: false });
    const runner = (command, args, settings) => {
      const query = kind === 'plugin' ? args[1] === 'list' : args[2] === 'list';
      return query && args.at(-1) !== '--help'
        ? { status: 0, stdout: 'private-fixture-output' }
        : mock.runner(command, args, settings);
    };
    assert.throws(() => perform({ ...options, runner }), error =>
      /cannot confirm host state/.test(error.message) && !error.message.includes('private-fixture'));
    assert.equal(mock.calls.some(args => args.at(-1) !== '--help' && !args.includes('list')), false);
    assert.equal(fs.existsSync(path.join(options.root, 'installation.json')), false);
    assert.equal(fs.existsSync(path.join(options.root, 'install.lock')), false);
  });
}

test('text mode refuses disabled state, mismatched roots and foreign snapshot paths without writes', t => {
  const options = fixture(t);
  const mock = host({ jsonQueries: false });
  perform({ ...options, runner: mock.runner });
  const stateFile = path.join(options.root, 'installation.json');
  const original = fs.readFileSync(stateFile, 'utf8');
  const marketplace = [...mock.marketplaces][0];
  const writes = () => mock.calls.filter(args => args.at(-1) !== '--help' && !args.includes('list')).length;
  const count = writes();
  const disabled = (command, args, settings) => {
    const result = mock.runner(command, args, settings);
    return args[1] === 'list' && args.at(-1) !== '--help'
      ? { ...result, stdout: result.stdout.replace('(installed, enabled)', '(installed, disabled)') }
      : result;
  };
  for (const command of ['install', 'doctor']) {
    assert.throws(() => perform({ ...options, command, runner: disabled }), /did not report/);
  }
  const actualRoot = mock.roots.get(marketplace);
  mock.roots.set(marketplace, path.join(options.base, 'foreign'));
  for (const command of ['install', 'doctor', 'uninstall']) {
    assert.throws(() => perform({ ...options, command, runner: mock.runner, yes: true }), /marketplace path does not match/);
  }
  assert.equal(fs.readFileSync(stateFile, 'utf8'), original);
  mock.roots.set(marketplace, actualRoot);
  const wrongSnapshot = (command, args, settings) => {
    const result = mock.runner(command, args, settings);
    return args[1] === 'list' && args.at(-1) !== '--help'
      ? { ...result, stdout: result.stdout.replace(`Path: ${actualRoot}`, `Path: ${options.base}`) }
      : result;
  };
  assert.throws(() => perform({ ...options, command: 'doctor', runner: wrongSnapshot }), /snapshot path does not match/);
  assert.equal(writes(), count);
});

test('text mode reconciles interrupted host add without repeating mutation', t => {
  const options = fixture(t);
  const mock = host({ jsonQueries: false });
  let interrupt = true;
  const runner = (command, args, settings) => {
    const result = mock.runner(command, args, settings);
    if (interrupt && args[1] === 'add' && args.at(-1) !== '--help') {
      interrupt = false;
      return { status: 1, stdout: '' };
    }
    return result;
  };
  assert.throws(() => perform({ ...options, runner }), /Codex command failed/);
  const writes = () => mock.calls.filter(args => args.at(-1) !== '--help' && !args.includes('list')).length;
  const count = writes();
  assert.equal(perform({ ...options, runner }).verified, true);
  assert.equal(writes(), count);
});

for (const status of [0, 1]) {
  test(`advertised JSON failure status=${status} is never retried using text`, t => {
    const options = fixture(t);
    const mock = host();
    const calls = [];
    const runner = (command, args, settings) => {
      calls.push(args);
      if (args[1] === 'list' && args.at(-1) !== '--help') {
        return { status, stdout: 'private-fixture-output' };
      }
      return mock.runner(command, args, settings);
    };
    assert.throws(() => perform({ ...options, runner }), error =>
      /Unrecognized Codex|Codex command failed/.test(error.message) &&
      !error.message.includes('private-fixture'));
    assert.ok(calls.filter(args => args.includes('list') && args.at(-1) !== '--help')
      .every(args => args.at(-1) === '--json'));
    assert.equal(JSON.parse(fs.readFileSync(path.join(options.root, 'installation.json'))).active, null);
    assert.equal(fs.existsSync(path.join(options.root, 'install.lock')), false);
  });
}

test('failed help is not retried as a mutation and does not expose child output', t => {
  const options = fixture(t);
  const calls = [];
  const runner = (_command, args) => {
    calls.push(args);
    return { status: 1, stdout: 'sensitive-output', stderr: 'sensitive-error' };
  };
  assert.throws(() => perform({ ...options, runner }), error =>
    /Codex command failed/.test(error.message) && !/sensitive/.test(error.message));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].at(-1), '--help');
});

test('a completed but interrupted host add is reconciled without repeating writes', t => {
  const options = fixture(t);
  const mock = host();
  let interrupt = true;
  const runner = (command, args, settings) => {
    const result = mock.runner(command, args, settings);
    if (interrupt && args[1] === 'add' && args.at(-1) !== '--help') {
      interrupt = false;
      return { status: 1, stdout: '' };
    }
    return result;
  };
  assert.throws(() => perform({ ...options, runner }), /Codex command failed/);
  const file = path.join(options.root, 'installation.json');
  assert.equal(JSON.parse(fs.readFileSync(file)).active, null);
  const writes = mock.calls.filter(args => !args.includes('list') && args.at(-1) !== '--help').length;
  assert.equal(perform({ ...options, runner }).verified, true);
  assert.equal(mock.calls.filter(args => !args.includes('list') && args.at(-1) !== '--help').length, writes);
});

test('a disabled manually registered plugin is not enabled or accepted silently', t => {
  const options = fixture(t);
  const mock = host();
  mock.fail('plugin add');
  assert.throws(() => perform({ ...options, runner: mock.runner }), /failed/);
  mock.fail('');
  const state = JSON.parse(fs.readFileSync(path.join(options.root, 'installation.json')));
  const marketplace = state.releases[0].marketplace;
  const runner = (command, args, settings) => {
    if (args[1] === 'list' && args.at(-1) !== '--help') {
      return { status: 0, stdout: JSON.stringify({ installed: [{
        name: 'hyperbdr-workflow-plugin', marketplaceName: marketplace, installed: true, enabled: false,
      }] }) };
    }
    return mock.runner(command, args, settings);
  };
  const writes = mock.calls.filter(args => args[1] === 'add' && args.at(-1) !== '--help').length;
  assert.throws(() => perform({ ...options, runner }), /did not report/);
  assert.equal(mock.calls.filter(args => args[1] === 'add' && args.at(-1) !== '--help').length, writes);
  assert.equal(JSON.parse(fs.readFileSync(path.join(options.root, 'installation.json'))).active, null);
});

test('a missing or foreign marketplace and unknown enabled state cannot prove installation', t => {
  const options = fixture(t);
  for (const row of [
    { name: 'hyperbdr-workflow-plugin', installed: true, enabled: true },
    { name: 'hyperbdr-workflow-plugin', marketplaceName: 'foreign', installed: true, enabled: true },
  ]) {
    const mock = host();
    const runner = (command, args, settings) => args[1] === 'list' && args.at(-1) !== '--help'
      ? { status: 0, stdout: JSON.stringify({ installed: [row] }) }
      : mock.runner(command, args, settings);
    assert.throws(() => perform({ ...options, runner }), /did not report/);
  }
  const mock = host();
  const runner = (command, args, settings) => {
    const result = mock.runner(command, args, settings);
    if (args[1] === 'list' && args.at(-1) !== '--help') {
      const response = JSON.parse(result.stdout);
      response.installed.forEach(row => { delete row.enabled; });
      return { ...result, stdout: JSON.stringify(response) };
    }
    return result;
  };
  assert.throws(() => perform({ ...options, runner }), /did not report/);
});

test('corrupt package or installed content fails closed without overwriting', t => {
  const options = { ...fixture(t), host: 'directory' };
  const first = perform(options);
  const installedFile = path.join(first.plugin, 'README.md');
  fs.appendFileSync(installedFile, 'local change');
  assert.throws(() => perform(options), /modified/);
  assert.throws(() => perform({ ...options, command: 'doctor' }), /integrity/);
  fs.appendFileSync(path.join(options.payload, 'plugin/README.md'), 'unindexed change');
  assert.throws(() => payloadInfo(options.payload), /integrity/);
});

test('busy locks and corrupt state are retained rather than silently repaired', t => {
  const options = { ...fixture(t), host: 'directory' };
  perform(options);
  const lock = path.join(options.root, 'install.lock');
  fs.writeFileSync(lock, 'owned by another installer');
  assert.throws(() => perform(options), /holds install.lock/);
  assert.equal(fs.readFileSync(lock, 'utf8'), 'owned by another installer');
  fs.unlinkSync(lock);
  const state = path.join(options.root, 'installation.json');
  fs.writeFileSync(state, '{"schema":9}');
  assert.throws(() => perform(options), /Invalid installer state/);
  assert.equal(fs.readFileSync(state, 'utf8'), '{"schema":9}');
});

test('UTF-8 BOM state is read without rewriting doctor input; saves omit the BOM', t => {
  const options = { ...fixture(t), host: 'directory' };
  perform(options);
  const file = path.join(options.root, 'installation.json');
  const original = fs.readFileSync(file, 'utf8');
  const bomState = '\uFEFF' + original;
  fs.writeFileSync(file, bomState, 'utf8');
  assert.equal(perform({ ...options, command: 'doctor' }).integrityVerified, true);
  assert.equal(fs.readFileSync(file, 'utf8'), bomState);
  assert.equal(perform(options).unchanged, true);
  assert.equal(fs.readFileSync(file, 'utf8').startsWith('\uFEFF'), false);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), JSON.parse(original));
});

test('BOM cannot bypass corrupt-state or schema checks, expose contents or reset state', t => {
  const options = { ...fixture(t), host: 'directory' };
  perform(options);
  const file = path.join(options.root, 'installation.json');
  for (const content of [
    '\uFEFF{"schema":9}',
    '\uFEFF{"private-fixture":',
    '\uFEFF\uFEFF{}',
    '\uFFFE{}',
  ]) {
    fs.writeFileSync(file, content, 'utf8');
    assert.throws(() => perform(options), error => {
      assert.match(error.message, /Invalid installer (?:JSON file|state)/);
      assert.doesNotMatch(error.message, /private-fixture/);
      return true;
    });
    assert.equal(fs.readFileSync(file, 'utf8'), content);
    assert.equal(fs.existsSync(path.join(options.root, 'install.lock')), false);
  }
});

test('reject relative roots, host changes and state path traversal', t => {
  const options = { ...fixture(t), host: 'directory' };
  assert.throws(() => perform({ ...options, root: './local' }), /absolute/);
  perform(options);
  assert.throws(() => perform({ ...options, host: 'codex' }), /separate installation/);
  const file = path.join(options.root, 'installation.json');
  const state = JSON.parse(fs.readFileSync(file));
  state.releases[0].id = '../../outside';
  fs.writeFileSync(file, JSON.stringify(state));
  assert.throws(() => perform(options), /Invalid release/);
});

test('symlinks are rejected without altering the target', { skip: process.platform === 'win32' }, t => {
  const options = { ...fixture(t), host: 'directory' };
  const outside = path.join(options.base, 'outside');
  fs.mkdirSync(outside);
  fs.symlinkSync(outside, options.root);
  assert.throws(() => perform(options), /symlink/);
  assert.deepEqual(fs.readdirSync(outside), []);
});

test('Windows launch resolves the native exe or known npm JS entry without cmd.exe', t => {
  const { base } = fixture(t);
  const entry = path.join(base, 'node_modules/@openai/codex/bin/codex.js');
  fs.mkdirSync(path.dirname(entry), { recursive: true });
  fs.writeFileSync(entry, '// test fixture');
  const js = hostCommand('win32', { PATH: base });
  assert.equal(js.executable, process.execPath);
  assert.deepEqual(js.prefix, [entry]);
  fs.writeFileSync(path.join(base, 'codex.exe'), '');
  assert.equal(hostCommand('win32', { PATH: base }).executable, path.join(base, 'codex.exe'));
  assert.throws(() => hostCommand('win32', { PATH: path.join(base, 'missing') }), /Cannot find/);
});

for (const legacy of [false, true]) {
  test(`real Codex install, repeat, update and uninstall in isolated home; legacyCLI=${legacy}`,
  { skip: legacy ? !process.env.HYPERBDR_TEST_CODEX_LEGACY : process.env.HYPERBDR_TEST_CODEX !== '1' }, t => {
    const options = fixture(t);
    const home = path.join(options.base, 'user');
    const codexHome = path.join(options.base, 'codex');
    fs.mkdirSync(home);
    fs.mkdirSync(codexHome);
    const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: codexHome };
    // Use production's Windows-safe native-exe / known npm-JS-entry resolver.
    const command = legacy
      ? { executable: process.env.HYPERBDR_TEST_CODEX_LEGACY, prefix: [] }
      : hostCommand(process.platform, env);
    const runner = (_executable, args, settings) => {
      const result = spawnSync(command.executable, [...command.prefix, ...args], { ...settings, env });
      result.launcherKind = command.executable.toLowerCase() === process.execPath.toLowerCase()
        ? 'node-js' : 'native-exe';
      return result;
    };
    const first = perform({ ...options, runner });
    assert.equal(first.verified, true);
    assert.equal(perform({ ...options, runner }).unchanged, true);
    changed(options.payload);
    const second = perform({ ...options, command: 'update', runner, yes: true });
    assert.notEqual(second.plugin, first.plugin);
    assert.equal(perform({ ...options, command: 'doctor', runner }).verified, true);
    assert.equal(perform({ ...options, command: 'uninstall', runner, yes: true }).installed, false);
    assert.equal(perform({ ...options, command: 'uninstall', runner, yes: true }).installed, false);
    assert.ok(fs.existsSync(first.plugin));
  });
}
