'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const oauth = require('./oauth-login');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');

test('OAuth session roundtrip protects persisted files and rejects symlinks', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'oauth-private-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const paths = { home, key: path.join(home, 'key'), session: path.join(home, 'session') };
  oauth.saveSession(paths, { access_token: 'synthetic-private-token' });
  assert.equal(oauth.loadSession(paths).access_token, 'synthetic-private-token');
  assert.equal(fs.readFileSync(paths.session, 'utf8').includes('synthetic-private-token'), false);
  if (process.platform !== 'win32') {
    for (const file of [paths.key, paths.session]) {
      assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    }
    fs.rmSync(paths.key);
    fs.symlinkSync(paths.session, paths.key);
    assert.throws(() => oauth.loadSession(paths), /regular/);
  }
});

test('OAuth applies ACLs before writing secrets and fails closed on ACL errors', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'oauth-acl-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const script = `
    const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
    const permissions = require(${JSON.stringify(require.resolve('../../../scripts/windows-permissions'))});
    let files = 0, directories = 0;
    permissions.restrictWindows = (file, options = {}) => {
      if (options.directory) directories++;
      else { files++; assert.equal(fs.statSync(file).size, 0); }
    };
    const oauth = require(${JSON.stringify(require.resolve('./oauth-login'))});
    const home = process.argv[1], paths = {home, key:path.join(home,'key'), session:path.join(home,'session')};
    oauth.saveSession(paths, {access_token:'synthetic'});
    assert.ok(directories > 0); assert.equal(files, 2);
    permissions.restrictWindows = () => { throw new Error('ACL refused'); };
  `;
  execFileSync(process.execPath, ['-e', script, home]);
  const failScript = `
    const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
    require(${JSON.stringify(require.resolve('../../../scripts/windows-permissions'))}).restrictWindows =
      () => { throw new Error('ACL refused'); };
    const oauth = require(${JSON.stringify(require.resolve('./oauth-login'))});
    const home = process.argv[1], paths = {home, key:path.join(home,'denied-key'), session:path.join(home,'denied-session')};
    assert.throws(() => oauth.saveSession(paths, {access_token:'must-not-write'}), /ACL refused/);
    assert.equal(fs.existsSync(paths.key), false); assert.equal(fs.existsSync(paths.session), false);
  `;
  execFileSync(process.execPath, ['-e', failScript, home]);
});

test('native Windows OAuth files have protected current-user-only DACLs',
  { skip: process.platform !== 'win32' }, t => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'oauth-native-acl-'));
    t.after(() => fs.rmSync(home, { recursive: true, force: true }));
    const paths = { home, key: path.join(home, 'key'), session: path.join(home, 'session') };
    oauth.saveSession(paths, { access_token: 'synthetic' });
    const powershell = require('../../../scripts/windows-permissions').windowsExecutable('WindowsPowerShell\\v1.0\\powershell.exe');
    execFileSync(powershell, ['-NoProfile', '-NonInteractive', '-Command', `
      $ErrorActionPreference='Stop'
      $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
      foreach($file in @($env:OAUTH_TEST_HOME, (Join-Path $env:OAUTH_TEST_HOME 'key'), (Join-Path $env:OAUTH_TEST_HOME 'session'))) {
        $acl=Get-Acl -LiteralPath $file
        if(-not $acl.AreAccessRulesProtected) { throw 'Inherited OAuth ACL' }
        foreach($rule in $acl.Access) {
          if($rule.AccessControlType -eq 'Allow' -and $rule.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value -ne $sid) {
            throw 'OAuth file readable by another identity'
          }
        }
      }
    `], { env: { ...process.env, OAUTH_TEST_HOME: home } });
  });

test('OAuth endpoints require explicit HTTPS and reject URL credentials', () => {
  assert.equal(oauth.validateHttpsUrl('https://login.example.test/'), 'https://login.example.test');
  for (const url of [
    'http://login.example.test', 'https://user:pass@login.example.test',
    'https://login.example.test/#fragment', 'https://login.example.test/?token=value',
  ]) {
    assert.throws(() => oauth.validateHttpsUrl(url), /HTTPS/);
  }
});
