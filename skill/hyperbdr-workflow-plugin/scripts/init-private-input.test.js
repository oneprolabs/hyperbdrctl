'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { configHome, initialize } = require('./init-private-input');

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-input-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('configuration override takes priority without modifying the process environment', () => {
  assert.equal(configHome({ HYPERBDR_WORKFLOW_CONFIG_HOME: 'isolated', XDG_CONFIG_HOME: 'other' }), 'isolated');
  assert.equal(configHome({ XDG_CONFIG_HOME: 'other' }), path.join('other', 'hyperbdr-tool'));
});

for (const kind of [
  'environment', 'source', 'license', 'openstack-block', 'openstack-object', 'huawei-block',
  'aliyun-block', 'huawei-object', 'huawei-object-account', 'aliyun-object', 'aliyun-object-account', 'custom-object',
]) {
  test(`${kind}: create private input, return absolute path and preserve filled content`, (t) => {
    const dir = fixture(t);
    const env = { HYPERBDR_WORKFLOW_CONFIG_HOME: dir };
    const file = initialize(kind, undefined, env);
    assert.equal(path.isAbsolute(file), true);
    assert.equal(path.dirname(file), dir);
    if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    fs.writeFileSync(file, 'user-completed-value\n');
    assert.equal(initialize(kind, undefined, env), file);
    assert.equal(fs.readFileSync(file, 'utf8'), 'user-completed-value\n');
  });
}

test('explicit file and per-type overrides work independently', (t) => {
  const dir = fixture(t);
  const override = path.join(dir, 'overridden.env');
  const explicit = path.join(dir, 'explicit.env');
  assert.equal(initialize('source', undefined, { HYPERBDR_SOURCE_INPUT_FILE: override }), override);
  assert.equal(initialize('source', explicit, { HYPERBDR_SOURCE_INPUT_FILE: override }), explicit);
});

test('provider templates contain exactly three empty OBS/OSS fields', (t) => {
  const dir = fixture(t);
  for (const kind of ['huawei-object', 'huawei-object-account', 'aliyun-object', 'aliyun-object-account']) {
    const file = initialize(kind, path.join(dir, `${kind}.env`));
    const assignments = fs.readFileSync(file, 'utf8').split('\n')
      .filter((line) => line && !line.startsWith('#'));
    assert.equal(assignments.length, 3);
    assert.equal(assignments.every((line) => /^[A-Z_]+=""$/.test(line)), true);
  }
});

test('Huawei Object account has an independent three-field file and preserves old bucket input', t => {
  const dir = fixture(t);
  const env = { HYPERBDR_WORKFLOW_CONFIG_HOME: dir };
  const bucket = initialize('huawei-object', undefined, env);
  fs.writeFileSync(bucket, 'old-bucket-input-must-not-be-reused\n');
  const account = initialize('huawei-object-account', undefined, env);
  assert.equal(path.basename(account), 'huawei-object-account.env');
  assert.notEqual(account, bucket);
  const { parseEnv } = require('node:util');
  assert.deepEqual(parseEnv(fs.readFileSync(account, 'utf8')), {
    HUAWEI_OBS_ACCESS_KEY_ID: '',
    HUAWEI_OBS_ACCESS_KEY_SECRET: '',
    HUAWEI_OBS_REGION_ID: '',
  });
  assert.equal(fs.readFileSync(bucket, 'utf8'), 'old-bucket-input-must-not-be-reused\n');
});

test('Alibaba Object account starts blank independently of existing OSS bucket credentials', t => {
  const dir = fixture(t);
  const env = { HYPERBDR_WORKFLOW_CONFIG_HOME: dir };
  const bucket = initialize('aliyun-object', undefined, env);
  fs.writeFileSync(bucket, 'previous-bucket-settings\n');
  const account = initialize('aliyun-object-account', undefined, env);
  assert.equal(path.basename(account), 'aliyun-object-account.env');
  assert.notEqual(account, bucket);
  const { parseEnv } = require('node:util');
  assert.deepEqual(parseEnv(fs.readFileSync(account, 'utf8')), {
    ALIYUN_OSS_ACCESS_KEY_ID: '',
    ALIYUN_OSS_ACCESS_KEY_SECRET: '',
    ALIYUN_OSS_REGION_ID: '',
  });
  assert.equal(fs.readFileSync(bucket, 'utf8'), 'previous-bucket-settings\n');
});

test('OpenStack Object starts with four blank authentication fields', (t) => {
  const dir = fixture(t);
  const file = initialize('openstack-object', undefined, { HYPERBDR_WORKFLOW_CONFIG_HOME: dir });
  assert.equal(path.basename(file), 'openstack-object.env');
  const values = Object.fromEntries(fs.readFileSync(file, 'utf8').split('\n')
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => line.split('=')));
  assert.deepEqual(values, {
    OPENSTACK_AUTH_URL: '""',
    OPENSTACK_USERNAME: '""',
    OPENSTACK_PASSWORD: '""',
    OPENSTACK_USER_DOMAIN_ID: '""',
  });
});

test('reject unknown kinds and non-regular existing inputs', (t) => {
  const dir = fixture(t);
  assert.throws(() => initialize('not-a-provider', path.join(dir, 'input.env')), /Unknown input type/);
  assert.throws(() => initialize('source', dir), /regular file/);
});

test('reject symlinks without changing their targets', { skip: process.platform === 'win32' }, (t) => {
  const dir = fixture(t);
  const target = path.join(dir, 'target');
  const link = path.join(dir, 'link');
  fs.writeFileSync(target, 'unchanged');
  fs.symlinkSync(target, link);
  assert.throws(() => initialize('source', link), /regular file/);
  assert.equal(fs.readFileSync(target, 'utf8'), 'unchanged');
});
