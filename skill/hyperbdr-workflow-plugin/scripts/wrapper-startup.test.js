'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { writeConnection } = require('./connection-settings');
const { windowsExecutable } = require('./windows-permissions');

function fixture(t) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-startup-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const env = { ...process.env, HYPERBDR_WORKFLOW_CONFIG_HOME: home,
    HYPERBDR_WORKFLOW_CONTEXT_ROOT: home, HYPERBDR_WORKFLOW_CONTEXT: '',
    HYPERBDR_WORKFLOW_SESSION: '', HYPERBDR_API_KEY: '', HYPERBDR_HOST: '',
    HYPERBDR_UPDATE_CHECK: '0' };
  writeConnection({ url: 'https://bdr.example.test', env });
  return { home, env };
}
const wrappers = path.resolve(__dirname, '../skills/hyperbdr-workflow/scripts');
function timingLines(stderr) {
  const lines = stderr.trim().split(/\r?\n/).filter(line => line.startsWith('WORKFLOW_TIMING'));
  for (const line of lines) {
    assert.match(line, /^WORKFLOW_TIMING stage=[a-z-]+ status=(success|failed) elapsed_ms=\d+(?: resolution_ms=(?:1|1000))?$/);
  }
  return lines;
}

test('Bash startup timing preserves exact argv, stdout and business exit code', {
  skip: process.platform === 'win32',
}, t => {
  const { home, env } = fixture(t);
  const cli = path.join(home, 'cli with spaces');
  fs.writeFileSync(cli, '#!/usr/bin/env node\n' +
    'console.log(JSON.stringify({args:process.argv.slice(2)}));process.exit(Number(process.env.TEST_EXIT));\n',
  { mode: 0o700 });
  const args = ['host', 'list', '--name', 'space; literal value'];
  for (const [timing, coarse] of [['0', false], ['1', false], ['1', true]]) {
    const launch = [path.join(wrappers, 'hyperbdrctl'), ...args];
    if (coarse) launch.unshift('-c', 'unset EPOCHREALTIME; source "$@"', 'wrapper-test');
    const result = spawnSync('bash', launch, {
      env: { ...env, HYPERBDR_WORKFLOW_CLI: cli, HYPERBDR_WORKFLOW_TIMING: timing, TEST_EXIT: '7' },
      encoding: 'utf8', timeout: 30000,
    });
    assert.equal(result.status, 7, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), { args });
    const lines = timingLines(result.stderr);
    if (timing === '0') assert.deepEqual(lines, []);
    else {
      assert.match(lines.join('\n'), /stage=shell-prepare status=success /);
      assert.match(lines.join('\n'), /stage=shell-handoff status=success /);
      assert.doesNotMatch(lines.join('\n'), /stage=shell-cli-ensure /);
      assert.equal(lines.join('\n').includes(home), false);
      assert.doesNotMatch(lines.join('\n'), /literal|bdr\.example\.test/);
      if (coarse) {
        const shellLines = lines.filter(line => line.includes('stage=shell-'));
        assert.equal(shellLines.length, 2);
        for (const line of shellLines) assert.match(line, /resolution_ms=1000$/);
      }
    }
  }
});

test('Bash ensure timing leaves the CLI path on stdout private to command substitution and preserves failure', {
  skip: process.platform === 'win32',
}, t => {
  const { home, env } = fixture(t);
  const cli = path.join(home, 'native-cli');
  fs.writeFileSync(cli, '#!/usr/bin/env node\nconsole.log(\'{"code":0,"error":{}}\');\n', { mode: 0o700 });
  const bin = path.join(home, 'bin');
  fs.mkdirSync(bin);
  // Fake only the setup process; the business wrapper and CLI still execute.
  fs.writeFileSync(path.join(bin, 'node'), '#!/usr/bin/env bash\n' +
    'if [[ "$1" == */cli-manager.js ]]; then\n' +
    '  if [[ "$TEST_SETUP_EXIT" != 0 ]]; then exit "$TEST_SETUP_EXIT"; fi\n' +
    '  printf "%s\\n" "$TEST_NATIVE_CLI"; exit 0\nfi\n' +
    'exec "$TEST_REAL_NODE" "$@"\n', { mode: 0o700 });
  for (const code of [0, 9]) {
    const result = spawnSync('bash', [path.join(wrappers, 'hyperbdrctl'), 'host', 'list'], {
      env: { ...env, PATH: bin + path.delimiter + process.env.PATH,
        HYPERBDR_WORKFLOW_CLI: '', HYPERBDR_WORKFLOW_TIMING: '1',
        TEST_SETUP_EXIT: String(code), TEST_NATIVE_CLI: cli, TEST_REAL_NODE: process.execPath },
      encoding: 'utf8', timeout: 30000,
    });
    assert.equal(result.status, code, result.stderr);
    const lines = timingLines(result.stderr);
    assert.match(lines.join('\n'), new RegExp(`stage=shell-cli-ensure status=${code ? 'failed' : 'success'} `));
    if (code) {
      assert.equal(result.stdout, '');
      assert.doesNotMatch(lines.join('\n'), /stage=cli-execution /);
    } else assert.deepEqual(JSON.parse(result.stdout), { code: 0, error: {} });
    assert.equal(lines.join('\n').includes(home), false);
  }
});

for (const shell of ['powershell', 'pwsh']) {
  test(`native ${shell} wrapper startup timing preserves JSON and exit code`, {
    skip: process.platform !== 'win32',
  }, t => {
    const { home, env } = fixture(t);
    fs.writeFileSync(path.join(home, 'host'), 'console.log(\'{"code":0,"error":{}}\');process.exit(7);\n');
    const command = shell === 'powershell'
      ? windowsExecutable('WindowsPowerShell\\v1.0\\powershell.exe') : 'pwsh';
    for (const timing of ['0', '1']) {
      const result = spawnSync(command, ['-NoProfile', '-NonInteractive',
        '-ExecutionPolicy', 'RemoteSigned', '-File', path.join(wrappers, 'hyperbdrctl.ps1'), 'host', 'list'], {
        cwd: home, env: { ...env, HYPERBDR_WORKFLOW_CLI: process.execPath,
          HYPERBDR_WORKFLOW_TIMING: timing }, encoding: 'utf8', timeout: 30000,
      });
      assert.equal(result.status, 7, result.stderr);
      assert.deepEqual(JSON.parse(result.stdout), { code: 0, error: {} });
      const lines = timingLines(result.stderr);
      if (timing === '0') assert.deepEqual(lines, []);
      else {
        assert.match(lines.join('\n'), /stage=shell-prepare status=success /);
        assert.match(lines.join('\n'), /stage=shell-handoff status=success /);
      }
    }
  });
}
