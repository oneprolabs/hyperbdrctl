'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const { initialize } = require('./init-private-input');
const { inspect, validateText } = require('./validate-huawei-object-account-input');

function text(secret = '"private-fixture-value"', region = '"cn-north-1"') {
  return [
    'HUAWEI_OBS_ACCESS_KEY_ID="fixture-access-id"',
    `HUAWEI_OBS_ACCESS_KEY_SECRET=${secret}`,
    `HUAWEI_OBS_REGION_ID=${region}`,
  ].join('\n');
}

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-huawei-account-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return initialize('huawei-object-account', path.join(dir, 'input.env'));
}

test('blank Huawei account template reports three missing fields without rewriting', t => {
  const file = fixture(t);
  const before = fs.readFileSync(file);
  assert.deepEqual(inspect(file), {
    valid: false,
    missing: ['HUAWEI_OBS_ACCESS_KEY_ID', 'HUAWEI_OBS_ACCESS_KEY_SECRET', 'HUAWEI_OBS_REGION_ID'],
    invalid: [],
  });
  assert.deepEqual(fs.readFileSync(file), before);
});

test('AK/SK discovery permits missing region only when explicitly requested', () => {
  assert.equal(validateText(text('"private-fixture-value"', '""')).valid, false);
  assert.equal(validateText(text('"private-fixture-value"', '""'),
    { allowMissingRegion: true }).valid, true);
  const result = validateText(text('""', '""'), { allowMissingRegion: true });
  assert.deepEqual(result.missing, ['HUAWEI_OBS_ACCESS_KEY_SECRET']);
});

test('quoted special characters are data; malformed empty, multiline, NUL and duplicates fail', () => {
  assert.equal(validateText(text("'private # $() = fixture'")).valid, true);
  assert.deepEqual(validateText(text('""private-fixture-value""')).missing,
    ['HUAWEI_OBS_ACCESS_KEY_SECRET']);
  for (const secret of ['"first\nsecond"', '"first\0second"']) {
    assert.deepEqual(validateText(text(secret)).invalid, ['HUAWEI_OBS_ACCESS_KEY_SECRET']);
  }
  assert.deepEqual(validateText(text() + '\nexport HUAWEI_OBS_ACCESS_KEY_ID="other"').invalid,
    ['HUAWEI_OBS_ACCESS_KEY_ID']);
});

test('region syntax rejects names and URLs but does not pretend to validate catalog membership', () => {
  for (const region of ['Beijing', 'https://example.invalid', ' cn-north-1 ', 'CN-NORTH-1']) {
    for (const allowMissingRegion of [false, true]) {
      assert.deepEqual(validateText(text('"private-fixture-value"', `"${region}"`),
        { allowMissingRegion }).invalid, ['HUAWEI_OBS_REGION_ID']);
    }
  }
  assert.equal(validateText(text('"private-fixture-value"', '"future-region-99"')).valid, true);
});

test('CLI reports field names only, preserves values and rejects unknown options', t => {
  const file = fixture(t);
  const script = path.join(__dirname, 'validate-huawei-object-account-input.js');
  fs.writeFileSync(file, text());
  const before = fs.readFileSync(file);
  for (const flags of [[], ['--unknown']]) {
    const run = spawnSync(process.execPath, [script, file, ...flags], { encoding: 'utf8' });
    assert.equal(run.status, flags.length ? 1 : 0);
    assert.doesNotMatch(run.stdout + run.stderr, /private-fixture-value|fixture-access-id|cn-north-1/);
  }
  assert.deepEqual(fs.readFileSync(file), before);
  fs.writeFileSync(file, text('"private-fixture-value"', '""'));
  const discoveryBefore = fs.readFileSync(file);
  const discovery = spawnSync(process.execPath, [script, file, '--allow-missing-region'],
    { encoding: 'utf8' });
  assert.equal(discovery.status, 0);
  assert.deepEqual(fs.readFileSync(file), discoveryBefore);
});

test('rejects nonregular inputs, symlinks and broad POSIX permissions', t => {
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
