'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { currentHost, commandHost } = require('../lib/host-context');
const { automaticTarget } = require('../lib/installer');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('session markers identify only the running client, not configured clients', () => {
  for (const [host, marker] of [
    ['codex', { CODEX_THREAD_ID: 'test' }],
    ['codex', { CODEX_SESSION_ID: 'test' }],
    ['claude', { CLAUDECODE: '1' }],
    ['gemini', { GEMINI_CLI: '1' }],
    ['opencode', { OPENCODE: '1' }],
    ['cursor', { CURSOR_AGENT: '1' }],
    ['qwen', { QWEN_CODE: '1' }],
    ['copilot', { COPILOT_AGENT_SESSION_ID: 'test' }],
    ['kimi', { KIMI_SESSION_ID: 'test' }],
  ]) {
    assert.equal(currentHost({ ...marker, CODEX_HOME: '/other', CLAUDE_CONFIG_DIR: '/other' }, []), host);
  }
});

test('configuration paths, IDE terminals and absent or conflicting sessions do not trigger installation', () => {
  for (const env of [{}, { CODEX_HOME: '/codex', CLAUDE_CONFIG_DIR: '/claude' },
    { TERM_PROGRAM: 'cursor' }, { CLAUDECODE: '0' }]) {
    assert.throws(() => currentHost(env, []), /Cannot identify the current client/);
  }
  assert.throws(() => currentHost({ CODEX_THREAD_ID: 'test', CLAUDECODE: '1' }, []), /Conflicting/);
});

test('nearest client ancestor beats inherited outer sessions', () => {
  assert.equal(currentHost({ CODEX_THREAD_ID: 'outer' },
    ['/bin/bash -c install', '/usr/bin/claude', '/usr/bin/codex']), 'claude');
  assert.equal(currentHost({}, ['"/usr/bin/node" "/opt/@openai/codex/bin/codex.js"']), 'codex');
  assert.equal(commandHost('"C:\\Program Files\\node.exe" "C:\\npm\\@anthropic-ai\\claude-code\\cli.js"'), 'claude');
  assert.equal(commandHost('/bin/bash -c "echo codex"'), null);
  assert.equal(commandHost('node installer.js --host codex'), null);
  assert.equal(commandHost('"C:\\Program Files\\WorkBuddy\\WorkBuddy.exe" --type=utility'), 'workbuddy');
  assert.equal(commandHost('/Applications/WorkBuddy.app/Contents/MacOS/WorkBuddy'), 'workbuddy');
  assert.equal(commandHost('/bin/bash -c "echo WorkBuddy.exe"'), null);
});

test('WorkBuddy ancestor selects only its own integration, not an inherited Codex session', () => {
  const root = path.join(fs.realpathSync(os.tmpdir()), 'workbuddy-host-test-absent');
  assert.deepEqual([...automaticTarget({ root, env: { CODEX_THREAD_ID: 'outer' },
    ancestors: ['"C:\\Apps\\WorkBuddy.exe"'] })], [['workbuddy', path.join(root, 'hosts', 'workbuddy')]]);
});

test('Codex session chooses only its own installation home', () => {
  const root = path.join(fs.realpathSync(os.tmpdir()), 'host-context-test-absent');
  const target = automaticTarget({ root, env: { CODEX_THREAD_ID: 'test' }, ancestors: [] });
  assert.deepEqual([...target], [['codex', path.join(root, 'hosts', 'codex')]]);
});
