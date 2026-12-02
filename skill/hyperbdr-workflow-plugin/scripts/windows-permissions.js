'use strict';

const path = require('node:path');
const { execFileSync } = require('node:child_process');

function windowsExecutable(name, env = process.env) {
  const root = env.SystemRoot || env.SYSTEMROOT || env.windir;
  if (!root || !path.win32.isAbsolute(root)) {
    throw new Error('An absolute Windows system directory is required');
  }
  return path.win32.join(root, 'System32', name);
}

function restrictWindows(file, options = {}) {
  if ((options.platform || process.platform) !== 'win32') return;
  const env = options.env || process.env;
  const run = options.execFileSync || execFileSync;
  // A fresh protected DACL removes explicit grants as well as inherited ones.
  const script = [
    '$ErrorActionPreference = "Stop"',
    '$sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User',
    'if ($null -eq $sid) { throw "Cannot resolve current Windows user SID" }',
    '$inherit = [System.Security.AccessControl.InheritanceFlags]::None',
    'if ($env:HYPERBDR_PRIVATE_DIRECTORY -eq "1") {',
    '  $acl = [System.Security.AccessControl.DirectorySecurity]::new()',
    '  $inherit = [System.Security.AccessControl.InheritanceFlags]::ContainerInherit -bor [System.Security.AccessControl.InheritanceFlags]::ObjectInherit',
    '} else {',
    '  $acl = [System.Security.AccessControl.FileSecurity]::new()',
    '}',
    '$acl.SetAccessRuleProtection($true, $false)',
    '$rule = [System.Security.AccessControl.FileSystemAccessRule]::new(',
    '  $sid, [System.Security.AccessControl.FileSystemRights]::FullControl,',
    '  $inherit, [System.Security.AccessControl.PropagationFlags]::None,',
    '  [System.Security.AccessControl.AccessControlType]::Allow)',
    '$acl.AddAccessRule($rule)',
    // PowerShell 7 can pass a PSModulePath incompatible with Windows PowerShell.
    'if ($env:HYPERBDR_PRIVATE_DIRECTORY -eq "1") {',
    '  [System.IO.Directory]::SetAccessControl($env:HYPERBDR_PRIVATE_PATH, $acl)',
    '} else {',
    '  [System.IO.File]::SetAccessControl($env:HYPERBDR_PRIVATE_PATH, $acl)',
    '}',
  ].join('\n');
  run(windowsExecutable('WindowsPowerShell\\v1.0\\powershell.exe', env), [
    '-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand',
    Buffer.from(script, 'utf16le').toString('base64'),
  ], {
    stdio: 'pipe', windowsHide: true,
    env: {
      ...env, HYPERBDR_PRIVATE_PATH: file,
      HYPERBDR_PRIVATE_DIRECTORY: options.directory ? '1' : '0',
    },
  });
}

module.exports = { restrictWindows, windowsExecutable };
