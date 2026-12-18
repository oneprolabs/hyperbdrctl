'use strict';

const fs = require('node:fs');
const { spawnSync } = require('node:child_process');

function commandHost(command) {
  const token = command.trim().match(/^(?:"([^"]+)"|(\S+))/);
  const executable = token?.[1] || token?.[2] || '';
  const name = executable.split(/[\\/]/).pop().replace(/\.(exe|cmd|js|mjs)$/i, '').toLowerCase();
  if (['codex', 'claude', 'opencode', 'gemini', 'copilot', 'cursor-agent', 'qwen', 'kimi', 'workbuddy'].includes(name)) {
    return name === 'cursor-agent' ? 'cursor' : name;
  }
  // Node-based clients identify themselves by their entry script, not node.exe.
  if (!['node', 'bun', 'deno'].includes(name)) return null;
  const entry = command.trim().match(/^(?:"[^"]+"|\S+)\s+("[^"]+"|\S+)/)?.[1] || '';
  for (const [pattern, host] of [
    [/@openai[\\/]codex[\\/]/, 'codex'],
    [/@anthropic-ai[\\/]claude-code[\\/]/, 'claude'],
    [/@google[\\/]gemini-cli[\\/]/, 'gemini'],
    [/@github[\\/]copilot[\\/]/, 'copilot'],
    [/@qwen-code[\\/]qwen-code[\\/]/, 'qwen'],
    [/opencode-ai[\\/]/, 'opencode'],
  ]) {
    if (pattern.test(entry)) return host;
  }
  return null;
}

function parentCommands() {
  const commands = [];
  let pid = process.ppid;
  const seen = new Set();
  try {
    if (process.platform === 'win32') {
      const script = `$id=${pid}; $seen=@{}; for($i=0;$i -lt 16 -and $id -gt 0;$i++){ if($seen.ContainsKey($id)){break}; $seen[$id]=$true; $p=Get-CimInstance Win32_Process -Filter "ProcessId=$id"; if(!$p){break}; $p.CommandLine; $id=$p.ParentProcessId }`;
      const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
        { encoding: 'utf8', timeout: 3000, windowsHide: true, maxBuffer: 65536 });
      return result.status === 0 ? result.stdout.split(/\r?\n/).filter(Boolean) : [];
    }
    for (let i = 0; i < 16 && pid > 1 && !seen.has(pid); i++) {
      seen.add(pid);
      if (process.platform === 'linux') {
        commands.push(fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0')
          .filter(Boolean).map(arg => JSON.stringify(arg)).join(' '));
        const status = fs.readFileSync(`/proc/${pid}/status`, 'utf8');
        pid = Number(status.match(/^PPid:\s+(\d+)/m)?.[1] || 0);
      } else {
        const result = spawnSync('ps', ['-p', String(pid), '-o', 'ppid=', '-o', 'args='],
          { encoding: 'utf8', timeout: 500, maxBuffer: 65536 });
        const row = result.status === 0 && result.stdout.trim().match(/^(\d+)\s+(.+)$/);
        if (!row) break;
        commands.push(row[2]);
        pid = Number(row[1]);
      }
    }
  } catch {
    // Restricted process inspection may still leave an explicit session marker.
  }
  return commands;
}

function currentHost(env = process.env, ancestors = parentCommands()) {
  // The closest running client wins over inherited outer-session markers.
  for (const command of ancestors) {
    const host = commandHost(command);
    if (host) return host;
  }
  const candidates = [
    ['codex', env.CODEX_THREAD_ID || env.CODEX_SESSION_ID],
    ['claude', env.CLAUDECODE === '1'],
    ['opencode', env.OPENCODE === '1'],
    ['gemini', env.GEMINI_CLI === '1'],
    ['cursor', env.CURSOR_AGENT === '1'],
    ['qwen', env.QWEN_CODE === '1'],
    ['copilot', env.COPILOT_AGENT_SESSION_ID],
    ['kimi', env.KIMI_SESSION_ID],
  ].filter(([, active]) => active).map(([host]) => host);
  if (candidates.length === 1) return candidates[0];
  throw new Error(candidates.length
    ? `Conflicting current client signals (${candidates.join(', ')}); choose --host explicitly. No clients changed`
    : 'Cannot identify the current client; choose --host explicitly. Configuration directories do not identify the running client. No clients changed');
}

module.exports = { currentHost, commandHost };
