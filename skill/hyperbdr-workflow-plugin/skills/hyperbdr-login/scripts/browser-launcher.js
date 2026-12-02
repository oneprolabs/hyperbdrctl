'use strict';

const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);

function platformCommand(platform = process.platform) {
  if (platform === 'darwin') return { command: 'open', args: [] };
  if (platform === 'win32') {
    return {
      command: 'powershell.exe',
      args: [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        'Start-Process -FilePath ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($args[0])))',
      ],
    };
  }
  return { command: 'xdg-open', args: [] };
}

async function openInSystemBrowser(url, options = {}) {
  const platform = options.platform || process.platform;
  const { command, args } = options.platformCommand || platformCommand(platform);
  const target = platform === 'win32' ? Buffer.from(url, 'utf8').toString('base64') : url;
  try {
    await (options.execFileAsync || execFileAsync)(
      options.command || command,
      [...args, target],
      { timeout: 15000, maxBuffer: 16 * 1024, windowsHide: true },
    );
    return { opened: true, mode: 'system_browser' };
  } catch (error) {
    return {
      opened: false,
      mode: 'not_opened',
      reason: error && error.code === 'ENOENT'
        ? 'system_browser_launcher_unavailable'
        : 'system_browser_launch_failed',
    };
  }
}

module.exports = { openInSystemBrowser, platformCommand };
