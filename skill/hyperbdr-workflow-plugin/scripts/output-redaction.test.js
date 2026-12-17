'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { redactOutput } = require('./output-redaction');

const AK = 'synthetic-AK-credential';
const OTHER_AK = 'synthetic-other-AK';
const SK = 'synthetic-SK-credential';
const UUID = '028e82b4-d0cf-4806-a442-4db609c83839';
const cleanJSON = (body, secrets) => JSON.parse(redactOutput(JSON.stringify(body), secrets));
function assertHidden(output, secrets) {
  for (const secret of secrets) {
    assert.equal(output.includes(secret), false, `output exposed synthetic value ${secret}`);
  }
}

test('AK/SK account aliases and duplicate echoes are hidden without masking public controls', () => {
  const result = cleanJSON({
    code: '00000000',
    data: {
      uuid: UUID, cloud_auth_type: 'aksk', username: AK, display_username: AK,
      metadata: { access_id: AK, access_secret: SK, use_internal_ip_for_control: '0' },
      message: `echo ${AK} and ${SK}`,
    },
  });
  assertHidden(JSON.stringify(result), [AK, SK]);
  assert.equal(result.data.username, '<private>');
  assert.equal(result.data.display_username, '<private>');
  assert.equal(result.data.uuid, UUID);
  assert.equal(result.data.metadata.use_internal_ip_for_control, '0');
  assert.equal(result.code, '00000000');
});

test('access-key fields imply account context even without an auth type', () => {
  for (const key of ['access_id', 'access_key_id', 'accessKeyId', 'access_key', 'ak', 'sk']) {
    const result = cleanJSON({
      username: AK, display_username: OTHER_AK, metadata: { [key]: 'synthetic-key-field' },
    });
    assertHidden(JSON.stringify(result), [AK, OTHER_AK, 'synthetic-key-field']);
  }
});

test('auth mode alone marks distinct aliases private, including nested account metadata', () => {
  const result = cleanJSON({
    cloud_auth_type: 'AKSK',
    username: AK,
    metadata: { display_username: OTHER_AK },
    echoed: [AK, OTHER_AK],
  });
  assertHidden(JSON.stringify(result), [AK, OTHER_AK]);
  assert.equal(result.metadata.display_username, '<private>');
});

test('password-account and unrelated usernames stay public in arrays and wrappers', () => {
  const result = cleanJSON({
    username: 'wrapper-owner',
    accounts: [
      { cloud_auth_type: 'aksk', username: AK, display_username: OTHER_AK },
      { cloud_auth_type: 'password', username: 'alice', display_username: 'Alice',
        metadata: { password: SK, access_id: null, access_key_id: '' }, uuid: UUID },
      { username: 'bob', display_username: 'Bob' },
    ],
  });
  assertHidden(JSON.stringify(result), [AK, OTHER_AK, SK]);
  assert.equal(result.username, 'wrapper-owner');
  assert.equal(result.accounts[1].username, 'alice');
  assert.equal(result.accounts[1].display_username, 'Alice');
  assert.equal(result.accounts[1].uuid, UUID);
  assert.equal(result.accounts[2].username, 'bob');
  assert.equal(result.accounts[2].display_username, 'Bob');
});

test('serialized credential containers imply account context and redact nested serialized echoes', () => {
  const result = cleanJSON({
    username: AK,
    display_username: OTHER_AK,
    metadata: JSON.stringify({ access_key_id: AK, access_key_secret: SK }),
    response: JSON.stringify({
      accounts: [
        { cloud_auth_type: 'aksk', username: OTHER_AK },
        { cloud_auth_type: 'password', username: 'alice', uuid: UUID },
      ],
      echo: JSON.stringify({ value: SK }),
    }),
  });
  assertHidden(JSON.stringify(result), [AK, OTHER_AK, SK]);
  const response = JSON.parse(result.response);
  assert.equal(response.accounts[1].username, 'alice');
  assert.equal(response.accounts[1].uuid, UUID);
});

test('mixed output discovers aliases before or after JSON fragments and serialized records', () => {
  const record = {
    username: AK, display_username: OTHER_AK, cloud_auth_type: 'aksk', uuid: UUID,
  };
  for (const payload of [JSON.stringify(record), JSON.stringify(JSON.stringify(record))]) {
    const output = redactOutput(`earlier echo ${AK}\n[INFO] ${payload}\nlater echo ${OTHER_AK}\n`);
    assertHidden(output, [AK, OTHER_AK]);
    assert.equal(output.includes(UUID), true);
  }
  const passwordOutput = redactOutput('[INFO] {"cloud_auth_type":"password","username":"alice"}');
  assert.equal(passwordOutput.includes('"username":"alice"'), true);
});

test('duplicate credential and alias JSON properties cannot hide overwritten secrets from discovery', () => {
  const raw = `{"cloud_auth_type":"aksk","username":"${AK}","username":"${OTHER_AK}",` +
    `"access_id":"${AK}","access_id":"${OTHER_AK}","uuid":"${UUID}"}`;
  const output = redactOutput(`echo ${AK}\nrecord=${raw}\necho ${OTHER_AK}`);
  assertHidden(output, [AK, OTHER_AK]);
  assert.equal(output.includes(UUID), true);
  const aliasesOnly = `{"cloud_auth_type":"aksk","username":"${AK}","username":"${OTHER_AK}"}`;
  assertHidden(redactOutput(`echo ${AK}\n${aliasesOnly}\necho ${OTHER_AK}`), [AK, OTHER_AK]);
});

test('plain labelled credentials protect repeated aliases while password usernames stay public', () => {
  const output = redactOutput(
    `username=${AK}\naccess_id=${AK}\nusername=alice password=${SK}\n` +
    `cloud_auth_type=aksk display_username=${OTHER_AK}\necho ${OTHER_AK}`);
  assertHidden(output, [AK, OTHER_AK, SK]);
  assert.equal(output.includes('username=alice'), true);
});

test('known secrets and escaped aliases remain hidden while UUID and control strings survive', () => {
  const escaped = 'synthetic\\"AK-tail';
  const result = cleanJSON({
    cloud_auth_type: 'aksk', username: escaped, display_username: AK,
    echoed: JSON.stringify({ message: escaped, other: 'known-secret' }),
    uuid: UUID, enabled: '0', count: '1',
  }, ['known-secret', '']);
  assertHidden(JSON.stringify(result), ['AK-tail', AK, 'known-secret']);
  assert.equal(result.uuid, UUID);
  assert.equal(result.enabled, '0');
  assert.equal(result.count, '1');
  assertHidden(redactOutput('echo known-secret', ['known-secret']), ['known-secret']);
});

test('deeply serialized account payloads and credential-valued object keys are redacted', () => {
  let payload = JSON.stringify({
    cloud_auth_type: 'aksk', username: AK, display_username: OTHER_AK,
    uuid: UUID, controls: ['0', '1'],
  });
  for (let i = 0; i < 6; i++) payload = JSON.stringify(payload);
  const result = cleanJSON({ payload, [AK]: 'echoed key', known: { 'known-secret': 'also echoed' } },
    ['known-secret']);
  assertHidden(JSON.stringify(result), [AK, OTHER_AK, 'known-secret']);
  for (let i = 0; i < 7; i++) result.payload = JSON.parse(result.payload);
  assert.equal(result.payload.uuid, UUID);
  assert.deepEqual(result.payload.controls, ['0', '1']);
});
