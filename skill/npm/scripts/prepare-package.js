'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const source = path.resolve(root, '../hyperbdr-workflow-plugin');
execFileSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), [
  path.resolve(root, '../tools/workflow_plugin.py'), 'check',
], { stdio: 'inherit' });
const output = path.join(root, 'payload');
fs.rmSync(output, { recursive: true, force: true });
fs.mkdirSync(path.join(output, 'plugin'), { recursive: true });
const files = {};
function copy(directory, prefix = '') {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const relative = prefix + entry.name;
    const file = path.join(directory, entry.name);
    if (entry.isSymbolicLink()) throw new Error('Payload symlinks are forbidden');
    if (entry.isDirectory()) {
      fs.mkdirSync(path.join(output, 'plugin', relative), { recursive: true });
      copy(file, relative + '/');
    } else if (!relative.endsWith('.test.js')) {
      const data = fs.readFileSync(file);
      fs.writeFileSync(path.join(output, 'plugin', relative), data, {
        mode: data.subarray(0, 2).toString() === '#!' ? 0o755 : 0o644,
      });
      files[relative] = crypto.createHash('sha256').update(data).digest('hex');
    }
  }
}
copy(source);
fs.writeFileSync(path.join(output, 'integrity.json'), JSON.stringify(files, null, 2) + '\n');
fs.copyFileSync(path.join(source, 'LICENSE'), path.join(root, 'LICENSE'));
console.log(`Prepared ${Object.keys(files).length} verified plugin files`);
