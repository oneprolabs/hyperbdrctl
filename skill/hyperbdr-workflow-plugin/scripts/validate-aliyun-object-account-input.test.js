'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const { initialize } = require('./init-private-input');
const { inspect, validateText } = require('./validate-aliyun-object-account-input');

function text(secret = '"private-fixture-value"', region = '"cn-beijing"') {
  return [
    'ALIYUN_OSS_ACCESS_KEY_ID="fixture-access-id"',
    `ALIYUN_OSS_ACCESS_KEY_SECRET=${secret}`,
    `ALIYUN_OSS_REGION_ID=${region}`,
  ].join('\n');
}

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-aliyun-account-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return initialize('aliyun-object-account', path.join(dir, 'input.env'));
}

test('blank Alibaba account template reports three missing fields without changing input', t => {
  const file = fixture(t);
  const before = fs.readFileSync(file);
  assert.deepEqual(inspect(file), {
    valid: false,
    missing: ['ALIYUN_OSS_ACCESS_KEY_ID', 'ALIYUN_OSS_ACCESS_KEY_SECRET', 'ALIYUN_OSS_REGION_ID'],
    invalid: [],
  });
  assert.deepEqual(fs.readFileSync(file), before);
});

test('only explicit discovery mode permits a missing region and still requires AK/SK', () => {
  assert.equal(validateText(text('"private-fixture-value"', '""')).valid, false);
  assert.equal(validateText(text('"private-fixture-value"', '""'),
    { allowMissingRegion: true }).valid, true);
  assert.deepEqual(validateText(text('""', '""'), { allowMissingRegion: true }).missing,
    ['ALIYUN_OSS_ACCESS_KEY_SECRET']);
});

test('OSS region identifiers are rejected rather than silently rewritten for an account', t => {
  const file = fixture(t);
  const input = text('"private-fixture-value"', '"oss-cn-beijing"');
  fs.writeFileSync(file, input);
  for (const allowMissingRegion of [false, true]) {
    assert.deepEqual(inspect(file, { allowMissingRegion }), {
      valid: false, missing: [], invalid: ['ALIYUN_OSS_REGION_ID'],
    });
  }
  assert.equal(fs.readFileSync(file, 'utf8'), input);
});

test('special characters remain data; empty quotes, duplicates, multiline and NUL values fail', () => {
  assert.equal(validateText(text("'private # $() = fixture'")).valid, true);
  assert.deepEqual(validateText(text('""private-fixture-value""')).missing,
    ['ALIYUN_OSS_ACCESS_KEY_SECRET']);
  for (const secret of ['"first\nsecond"', '"first\0second"']) {
    assert.deepEqual(validateText(text(secret)).invalid, ['ALIYUN_OSS_ACCESS_KEY_SECRET']);
  }
  assert.deepEqual(validateText(text() + '\nexport ALIYUN_OSS_ACCESS_KEY_ID="other"').invalid,
    ['ALIYUN_OSS_ACCESS_KEY_ID']);
});

test('region syntax excludes names and endpoints without claiming catalog verification', () => {
  for (const region of ['Beijing', 'oss-cn-beijing.aliyuncs.com', 'https://example.invalid',
    ' cn-beijing ', 'CN-BEIJING']) {
    assert.deepEqual(validateText(text('"private-fixture-value"', `"${region}"`)).invalid,
      ['ALIYUN_OSS_REGION_ID']);
  }
  assert.equal(validateText(text('"private-fixture-value"', '"future-region-99"')).valid, true);
});

test('CLI output never exposes field values, preserves input and rejects unknown flags', t => {
  const file = fixture(t);
  const script = path.join(__dirname, 'validate-aliyun-object-account-input.js');
  fs.writeFileSync(file, text());
  const before = fs.readFileSync(file);
  for (const flags of [[], ['--unknown']]) {
    const run = spawnSync(process.execPath, [script, file, ...flags], { encoding: 'utf8' });
    assert.equal(run.status, flags.length ? 1 : 0);
    assert.doesNotMatch(run.stdout + run.stderr, /private-fixture-value|fixture-access-id|cn-beijing/);
    assert.deepEqual(fs.readFileSync(file), before);
  }
  fs.writeFileSync(file, text('"private-fixture-value"', '""'));
  const discovery = spawnSync(process.execPath, [script, file, '--allow-missing-region'],
    { encoding: 'utf8' });
  assert.equal(discovery.status, 0);
  assert.equal(JSON.parse(discovery.stdout).valid, true);
  assert.doesNotMatch(discovery.stdout + discovery.stderr, /private-fixture-value|fixture-access-id/);
});

test('nonregular inputs, symlinks and broad POSIX permissions are refused', t => {
  const file = fixture(t);
  assert.throws(() => inspect(path.dirname(file)), /regular file/);
  if (process.platform !== 'win32') {
    const link = path.join(path.dirname(file), 'link');
    fs.symlinkSync(file, link);
    assert.throws(() => inspect(link), /regular file/);
    fs.chmodSync(file, 0o644);
    assert.throws(() => inspect(file), /permissions/);
  }
});
