'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const { initialize } = require('./init-private-input');
const { inspect, validateText } = require('./validate-openstack-object-input');

function text(password = '"private-fixture-value"') {
  return [
    'OPENSTACK_AUTH_URL="https://identity.example.invalid:5000/v3"',
    'OPENSTACK_USERNAME="fixture-user"',
    `OPENSTACK_PASSWORD=${password}`,
    'OPENSTACK_USER_DOMAIN_ID="fixture-domain"',
  ].join('\n');
}

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-object-validate-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return initialize('openstack-object', path.join(dir, 'input.env'));
}

test('blank initialized template reports all four missing fields without rewriting it', t => {
  const file = fixture(t);
  const before = fs.readFileSync(file);
  const result = inspect(file);
  assert.equal(result.valid, false);
  assert.equal(result.missing.length, 4);
  assert.deepEqual(fs.readFileSync(file), before);
});

test('quoted credentials with special characters validate as data without execution', () => {
  const result = validateText(text("'private # $() = fixture'"));
  assert.deepEqual(result, { valid: true, missing: [], invalid: [] });
  assert.doesNotMatch(JSON.stringify(result), /private|fixture-user|fixture-domain/);
});

test('empty quote pair followed by password content is rejected as an empty parsed password', () => {
  const result = validateText(text('""private-fixture-value""'));
  assert.equal(result.valid, false);
  assert.deepEqual(result.missing, ['OPENSTACK_PASSWORD']);
  assert.doesNotMatch(JSON.stringify(result), /private-fixture-value/);
});

test('duplicate declarations and multiline values cannot pass validation', () => {
  assert.deepEqual(validateText(text() + '\nOPENSTACK_USERNAME="other"').invalid, ['OPENSTACK_USERNAME']);
  assert.deepEqual(validateText(text('"first\nsecond"')).invalid, ['OPENSTACK_PASSWORD']);
});

test('rejects unsafe or malformed auth URLs without echoing their values', () => {
  for (const value of ['ftp://identity.example.invalid', 'not-a-url',
    'https://user:private-fixture-value@identity.example.invalid/v3',
    'https://identity.example.invalid/v3?token=private-fixture-value']) {
    const result = validateText(text().replace('https://identity.example.invalid:5000/v3', value));
    assert.equal(result.valid, false);
    assert.deepEqual(result.invalid, ['OPENSTACK_AUTH_URL']);
    assert.doesNotMatch(JSON.stringify(result), /private-fixture-value/);
  }
});

test('CLI reports only validation status and never prints private file values', t => {
  const file = fixture(t);
  fs.writeFileSync(file, text());
  const before = fs.readFileSync(file);
  const run = spawnSync(process.execPath, [path.join(__dirname, 'validate-openstack-object-input.js'), file],
    { encoding: 'utf8' });
  assert.equal(run.status, 0);
  assert.equal(JSON.parse(run.stdout).valid, true);
  assert.doesNotMatch(run.stdout + run.stderr, /private-fixture-value|fixture-user|fixture-domain/);
  assert.deepEqual(fs.readFileSync(file), before);
});

test('nonregular files and broad POSIX permissions are rejected', t => {
  const file = fixture(t);
  assert.throws(() => inspect(path.dirname(file)), /regular file/);
  if (process.platform !== 'win32') {
    fs.chmodSync(file, 0o644);
    assert.throws(() => inspect(file), /permissions/);
  }
});
