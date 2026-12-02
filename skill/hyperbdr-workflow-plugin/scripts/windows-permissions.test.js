'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const test = require('node:test');
const { restrictWindows, windowsExecutable } = require('./windows-permissions');
const { initialize } = require('./init-private-input');
const { saveState } = require('../skills/hyperbdr-login/scripts/browser-login');

test('Windows ACL commands use system paths even with a shadowing PATH', () => {
  const calls = [];
  const env = { SystemRoot: 'C:\\Windows', PATH: 'C:\\shadow-tools' };
  const options = {
    platform: 'win32', env,
    execFileSync(command, args, settings) {
      calls.push({ command, args, settings });
      return '"controller","S-1-5-21-123-456-789-1001"\r\n';
    },
  };
  restrictWindows('C:\\private input.env', options);
  assert.equal(calls[0].command, 'C:\\Windows\\System32\\whoami.exe');
  assert.deepEqual(calls[0].args, ['/user', '/fo', 'csv', '/nh']);
  assert.equal(calls[1].command, 'C:\\Windows\\System32\\icacls.exe');
  assert.deepEqual(calls[1].args, [
    'C:\\private input.env', '/inheritance:r', '/grant:r', '*S-1-5-21-123-456-789-1001:(F)',
  ]);
  restrictWindows('C:\\private directory', { ...options, directory: true });
  assert.equal(calls[3].args[3], '*S-1-5-21-123-456-789-1001:(OI)(CI)(F)');
  assert.equal(calls.every(({ settings }) => settings.windowsHide && !settings.shell), true);
});

test('Windows ACL setup fails closed on invalid system paths, SID lookup or ACL errors', () => {
  assert.throws(() => windowsExecutable('whoami.exe', {}), /absolute Windows/);
  assert.throws(() => windowsExecutable('whoami.exe', { SystemRoot: 'relative' }), /absolute Windows/);
  assert.throws(() => restrictWindows('file', {
    platform: 'win32', env: { SystemRoot: 'C:\\Windows' },
    execFileSync: () => 'not a SID',
  }), /SID/);
  let calls = 0;
  assert.throws(() => restrictWindows('file', {
    platform: 'win32', env: { SystemRoot: 'C:\\Windows' },
    execFileSync() {
      if (++calls === 1) return 'S-1-5-21-1001';
      throw new Error('ACL denied');
    },
  }), /ACL denied/);
});

function assertNativePrivateAcl(file) {
  const script = [
    '$ErrorActionPreference = "Stop"',
    '$acl = Get-Acl -LiteralPath $env:HYPERBDR_TEST_ACL_PATH',
    '$sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value',
    '$rules = @($acl.Access | ForEach-Object {',
    '  [pscustomobject]@{',
    '    sid = $_.IdentityReference.Translate([System.Security.Principal.SecurityIdentifier]).Value',
    '    inherited = $_.IsInherited',
    '    type = [int]$_.AccessControlType',
    '    rights = [int]$_.FileSystemRights',
    '  }',
    '})',
    '[pscustomobject]@{ protected = $acl.AreAccessRulesProtected; sid = $sid; rules = $rules } | ConvertTo-Json -Depth 4 -Compress',
  ].join('\n');
  const result = JSON.parse(execFileSync(
    windowsExecutable('WindowsPowerShell\\v1.0\\powershell.exe'),
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script],
    { encoding: 'utf8', windowsHide: true, env: { ...process.env, HYPERBDR_TEST_ACL_PATH: file } },
  ));
  assert.equal(result.protected, true);
  assert.equal(result.rules.length, 1);
  assert.equal(result.rules[0].sid, result.sid);
  assert.equal(result.rules[0].inherited, false);
  assert.equal(result.rules[0].type, 0);
  assert.equal(result.rules[0].rights & 2032127, 2032127);
}

test('native Windows inputs and callback state have protected current-user ACLs', {
  skip: process.platform !== 'win32',
}, (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-native-acl-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const input = initialize('environment', path.join(dir, 'environment.env'));
  fs.writeFileSync(input, 'preserved input');
  initialize('environment', input);
  assert.equal(fs.readFileSync(input, 'utf8'), 'preserved input');
  assertNativePrivateAcl(input);
  const state = path.join(dir, 'private', 'browser-login-state.json');
  saveState(state, { status: 'waiting_for_browser_return' });
  saveState(state, { status: 'browser_returned_unverified', identity_verified: false });
  assert.equal(JSON.parse(fs.readFileSync(state, 'utf8')).identity_verified, false);
  assertNativePrivateAcl(path.dirname(state));
  assertNativePrivateAcl(state);
});
