'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const request = require('./vmware-source-request');

function fixture(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'vmware-request-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const input = path.join(root, 'vmware.env');
  fs.writeFileSync(input, [
    'VMWARE_AUTH_URL="https://esxi.example.test:443"',
    'VMWARE_USERNAME="vmware-user"',
    'VMWARE_PASSWORD="private-vmware-password"',
  ].join('\n'), { mode: 0o600 });
  return {
    root,
    input,
    env: {
      ...process.env,
      HYPERBDR_WORKFLOW_CONFIG_HOME: root,
      HYPERBDR_HOST: 'https://hyperbdr.example.test',
      HYPERBDR_SCENE: 'dr',
    },
  };
}

test('register snapshots only the VMware site request and hides credentials', (t) => {
  const f = fixture(t);
  const result = request.register({
    input: f.input,
    environment: 'https://hyperbdr.example.test',
    product: 'hyperbdr',
    proxyId: 'proxy-123',
    env: f.env,
  });
  assert.equal(result.action, 'site.create');
  assert.match(result.ref, /^vmware_[a-f0-9]{48}$/);
  const stored = fs.readFileSync(path.join(f.root, 'vmware-requests', `${result.ref}.input`), 'utf8');
  assert.match(stored, /proxy-123/);
  assert.doesNotMatch(JSON.stringify(result), /private-vmware-password|vmware-user/);
  assert.match(request.describe({
    ref: result.ref,
    environment: 'https://hyperbdr.example.test',
    product: 'hyperbdr',
    env: f.env,
  }).inputs[0].publicBody, /^<private>$/);
});

test('rejects duplicate or unsafe VMware env fields without exposing values', (t) => {
  const f = fixture(t);
  fs.writeFileSync(f.input, [
    'VMWARE_AUTH_URL="https://esxi.example.test:443"',
    'VMWARE_AUTH_URL="https://other.example.test:443"',
    'VMWARE_USERNAME="vmware-user"',
    'VMWARE_PASSWORD="private-vmware-password"',
  ].join('\n'), { mode: 0o600 });
  assert.throws(() => request.register({
    input: f.input,
    environment: 'https://hyperbdr.example.test',
    product: 'hyperbdr',
    proxyId: 'proxy-123',
    env: f.env,
  }), error => !error.message.includes('private-vmware-password'));
});
