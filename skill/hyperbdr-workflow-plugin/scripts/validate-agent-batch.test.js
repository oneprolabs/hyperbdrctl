'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const {
  parseCsv,
  validateText,
  validateCredentialText,
  validateFile,
} = require('./validate-agent-batch');

const header = 'host,port,user,transport,os,endpoint,group,credential_ref\n';
const linuxRow = 'node-01.example.com,22,ops,ssh,linux,https://bdr.example.com:10443,linux-a,vault:ops/linux';

test('parses quoted CSV fields and validates rows without returning credentials', () => {
  const result = validateText(`${header}${linuxRow}\n`);
  assert.equal(result.hostCount, 1);
  assert.equal(result.groups[0].hostCount, 1);
  assert.equal(JSON.stringify(result).includes('vault:ops'), false);
});

test('CSV parser supports escaped quotes, commas, and embedded newlines', () => {
  assert.deepEqual(parseCsv('a,b\r\n"x,y","line 1\nline 2"\r\n'), [
    ['a', 'b'], ['x,y', 'line 1\nline 2'],
  ]);
  assert.throws(() => parseCsv('a,b\nab"cd,ef\n'), /invalid_csv/);
});

test('rejects secret columns and mismatched OS transports', () => {
  assert.throws(() => validateText('host,token\nn1,secret\n'), /invalid_headers/);
  assert.throws(() => validateText(`${header}node-01,22,ops,winrm,linux,https://bdr.example.com,g,v1\n`),
    /unsupported_transport/);
});

test('accepts private password CSV input without including secrets in summaries', () => {
  const text = 'host,port,user,transport,os,endpoint,group,password\n' +
    'node-01.example.com,22,ops,ssh,linux,https://bdr.example.com,linux-a,"p,a""ss"\n';
  const result = validateCredentialText(text);
  assert.equal(result.hostCount, 1);
  assert.equal(JSON.stringify(result).includes('p,a'), false);
  assert.equal(JSON.stringify(result).includes('ops'), false);
});

test('accepts identity-file references without exposing them in summaries', () => {
  const text = 'host,port,user,transport,os,endpoint,group,identity_file\n' +
    'node-01.example.com,22,ops,ssh,linux,https://bdr.example.com,linux-a,/run/secrets/node-01\n';
  const result = validateCredentialText(text);
  assert.equal(result.hostCount, 1);
  assert.equal(JSON.stringify(result).includes('/run/secrets/node-01'), false);
});

test('rejects invalid identity-file paths and mixed authentication modes', () => {
  const keyHeader = 'host,port,user,transport,os,endpoint,group,identity_file\n';
  const row = 'node-01.example.com,22,ops,ssh,linux,https://bdr.example.com,linux-a';
  assert.throws(() => validateCredentialText(`${keyHeader}${row},relative-key\n`),
    /invalid_identity_file/);
  assert.throws(() => validateCredentialText(
    `${header.trimEnd()},password,identity_file\n${linuxRow},secret,/run/secrets/node-01\n`),
  /multiple_credential_sources/);
  const windows = 'win-01.example.com,5986,ops,winrm,windows,https://bdr.example.com,windows-a,/run/secrets/winrm';
  assert.throws(() => validateCredentialText(
    `host,port,user,transport,os,endpoint,group,identity_file\n${windows}\n`),
  /identity_file_requires_linux_ssh/);
});

test('rejects blank passwords and ambiguous credential sources', () => {
  const passwordHeader = 'host,port,user,transport,os,endpoint,group,password\n';
  const row = 'node-01.example.com,22,ops,ssh,linux,https://bdr.example.com:10443,linux-a';
  assert.throws(() => validateCredentialText(`${passwordHeader}${row},\n`),
    /missing_password/);
  assert.throws(() => validateCredentialText(`${passwordHeader.trimEnd()},credential_ref\n${row},secret,vault:ops/linux\n`),
    /multiple_credential_sources/);
});

test('rejects duplicate endpoints and malformed target values', () => {
  assert.throws(() => validateText(`${header}${linuxRow}\n${linuxRow.replace('node-01', 'NODE-01')}\n`),
    /duplicate_host/);
  assert.throws(() => validateText(`${header}${linuxRow.replace('https://bdr.example.com:10443', 'https://user@bdr.example.com')}\n`),
    /invalid_endpoint/);
  assert.throws(() => validateText(`${header}${linuxRow.replace(':10443', ':99999')}\n`),
    /invalid_endpoint/);
});

test('groups hosts by platform, transport, environment, and operator group', () => {
  const windows = 'win-01.example.com,5986,ops,winrm,windows,https://bdr.example.com:10443,windows-a,secret-ref';
  const result = validateText(`${header}${linuxRow}\n${linuxRow.replace('node-01', 'node-02')}\n${windows}\n`);
  assert.equal(result.hostCount, 3);
  assert.equal(result.groupCount, 2);
  assert.deepEqual(result.groups.map(group => group.hostCount), [2, 1]);
});

test('does not impose an arbitrary host-count limit', () => {
  const rows = Array.from({ length: 1001 }, (_, index) =>
    linuxRow.replace('node-01', `node-${index + 1}`));
  assert.equal(validateText(`${header}${rows.join('\n')}`).hostCount, 1001);
});

test('requires private input-file permissions and returns a digest', t => {
  if (process.platform === 'win32') return t.skip('POSIX permission bits unavailable');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-batch-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'hosts.csv');
  const content = `${header}${linuxRow}\n`;
  fs.writeFileSync(file, content, { mode: 0o600 });
  const result = validateFile(file);
  assert.match(result.sha256, /^[a-f0-9]{64}$/);
  const cli = spawnSync(process.execPath, [path.join(__dirname, 'validate-agent-batch.js'), file], {
    encoding: 'utf8',
  });
  assert.equal(cli.status, 0, cli.stderr);
  const summary = JSON.parse(cli.stdout);
  assert.equal(summary.sha256, require('node:crypto').createHash('sha256').update(content).digest('hex'));
  assert.equal(summary.hostCount, 1);
  assert.equal(cli.stdout.includes('vault:ops'), false);
  fs.chmodSync(file, 0o644);
  assert.throws(() => validateFile(file), /file_permissions_must_be_owner_only/);
});
