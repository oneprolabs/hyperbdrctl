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
  // Git Bash can put GNU whoami.exe before the native Windows executable.
  const sid = run(windowsExecutable('whoami.exe', env), ['/user', '/fo', 'csv', '/nh'], {
    encoding: 'utf8', windowsHide: true,
  }).match(/\bS-1-5-[0-9-]+\b/);
  if (!sid) throw new Error('Cannot resolve current Windows user SID');
  const permissions = options.directory ? '(OI)(CI)(F)' : '(F)';
  run(windowsExecutable('icacls.exe', env),
    [file, '/inheritance:r', '/grant:r', `*${sid[0]}:${permissions}`],
    { stdio: 'pipe', windowsHide: true });
}

module.exports = { restrictWindows, windowsExecutable };
