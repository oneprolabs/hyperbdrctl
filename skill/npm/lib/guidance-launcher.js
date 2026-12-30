'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

// Installed outside host caches. This entry is limited to guidance reads/acks.
try {
  const root = __dirname;
  const pointer = JSON.parse(fs.readFileSync(path.join(root, 'guidance-runtime.json'), 'utf8'));
  if (!/^[a-f0-9]{64}$/.test(pointer.id) || !['codex', 'claude', 'opencode', 'gemini',
    'copilot', 'cursor', 'qwen', 'kimi', 'workbuddy', 'skills', 'directory'].includes(pointer.host)) {
    throw new Error('Invalid runtime pointer');
  }
  const runtime = path.join(root, 'guidance-runtimes', pointer.id);
  const allowed = ['--stage', '--guidance-session', '--ack-generation',
    '--execution-release', '--execution-digest'];
  const args = process.argv.slice(2);
  const seen = new Set();
  for (let i = 0; i < args.length; i += 2) {
    if (!allowed.includes(args[i]) || seen.has(args[i]) || !args[i + 1] || args[i + 1].startsWith('--')) {
      throw new Error('Only stage and guidance session arguments are supported');
    }
    seen.add(args[i]);
  }
  const files = ['lib/installer.js', 'lib/host-context.js', 'package.json'];
  const hashes = files.map(name => {
    const file = path.join(runtime, name);
    for (let current = file; current !== path.dirname(current); current = path.dirname(current)) {
      if (fs.lstatSync(current).isSymbolicLink()) throw new Error('Linked runtime path');
    }
    return [name, crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')];
  });
  const id = crypto.createHash('sha256').update(JSON.stringify(hashes)).digest('hex');
  if (id !== pointer.id) throw new Error('Runtime integrity mismatch');
  Promise.resolve(require(path.join(runtime, 'lib/installer.js')).main([
    'guidance', '--host', pointer.host, '--home', root, ...args,
  ])).catch(() => {
    console.error('Verified guidance unavailable; retain the original workflow and inspect installation.');
    process.exitCode = 1;
  });
} catch {
  console.error('Verified guidance unavailable; retain the original workflow and inspect installation.');
  process.exitCode = 1;
}
