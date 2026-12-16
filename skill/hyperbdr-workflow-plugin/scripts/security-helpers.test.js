'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');

test('license helper streams activation input without secret argv or output',
  { skip: process.platform === 'win32' }, t => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'activation-stdin-'));
    t.after(() => fs.rmSync(home, { recursive: true, force: true }));
    const activation = path.join(home, 'activation');
    const cli = path.join(home, 'cli');
    const record = path.join(home, 'record');
    fs.writeFileSync(activation, 'synthetic-activation-input\n', { mode: 0o600 });
    fs.writeFileSync(cli, `#!/bin/sh
printf '%s\\n' "$@" >>"$TEST_RECORD"
if [ "$2" = activate ]; then
  [ "$3" = --ddty-file ] && [ "$4" = - ] || exit 2
  IFS= read -r code
  [ "$code" = synthetic-activation-input ] || exit 3
fi
printf '{}\\n'
`, { mode: 0o700 });
    const helper = path.join(__dirname, '../skills/hyperbdr-workflow/scripts/activate-license.sh');
    const output = execFileSync('sh', [helper, activation], {
      encoding: 'utf8', env: { ...process.env, HYPERBDRCTL: cli, TEST_RECORD: record },
    });
    assert.equal(output.includes('synthetic-activation-input'), false);
    assert.equal(fs.readFileSync(record, 'utf8').includes('synthetic-activation-input'), false);
    assert.match(fs.readFileSync(record, 'utf8'), /--ddty-file\n-\n/);
  });

test('Windows package helper requires independent hash and private bounded staging', () => {
  const helper = fs.readFileSync(path.join(__dirname,
    '../skills/hyperbdr-workflow/scripts/install-windows-agent-winrm.ps1'), 'utf8');
  assert.match(helper, /Mandatory = \$true, ParameterSetName = "Package"[\s\S]*ExpectedPackageSha256/);
  assert.match(helper, /Uploaded Agent package SHA256 mismatch/);
  assert.match(helper, /SetAccessRuleProtection\(\$true, \$false\)/);
  assert.match(helper, /IsPathRooted\(\$InstallerRelativePath\)/);
  assert.match(helper, /IsPathRooted\(\$entry.FullName\)/);
  assert.match(helper, /1073741824/);
  assert.equal(helper.includes('C:\\Windows\\Temp\\$archiveName'), false);
  assert.equal(helper.includes('-WindowStyle Hidden'), false);
});
