'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const helper = path.join(__dirname, '../skills/hyperbdr-workflow/scripts/install-linux-agent-ssh.sh');
const posixTest = (name, run) => test(name, {
  skip: process.platform === 'win32'
    ? 'POSIX executable fixtures; native Windows uses the Python SSH helper' : false,
}, run);

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'linux-agent-ssh-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  const log = path.join(dir, 'ssh-args');
  fs.writeFileSync(path.join(bin, 'ssh'), [
    '#!/bin/sh',
    'printf "%s\\n" "$*" > "$SSH_TEST_LOG"',
    'printf "RESULT|NO_AGENT|||ubuntu|x86_64\\n"',
  ].join('\n'), { mode: 0o700 });
  fs.writeFileSync(path.join(bin, 'sshpass'), [
    '#!/bin/sh',
    'shift',
    'exec "$@"',
  ].join('\n'), { mode: 0o700 });
  return { dir, bin, log };
}

function run(fixture, args = [], password) {
  const env = { ...process.env, PATH: `${fixture.bin}:${process.env.PATH}`, SSH_TEST_LOG: fixture.log };
  if (password) env.SSH_PASSWORD = password;
  return spawnSync(helper, [
    '--target', 'ops@192.0.2.30',
    '--endpoint', 'https://bdr.example.com:10443',
    ...args,
  ], { encoding: 'utf8', env });
}

posixTest('defaults to configured SSH key authentication', t => {
  const fixture = setup(t);
  const result = run(fixture);
  assert.equal(result.status, 0, result.stderr);
  const args = fs.readFileSync(fixture.log, 'utf8');
  assert.match(args, /BatchMode=yes/);
  assert.doesNotMatch(args, /PreferredAuthentications=password|PubkeyAuthentication=no/);
});

posixTest('uses only the explicitly selected identity file', t => {
  const fixture = setup(t);
  const key = path.join(fixture.dir, 'id_ed25519');
  fs.writeFileSync(key, 'test-key');
  const result = run(fixture, ['--identity-file', key]);
  assert.equal(result.status, 0, result.stderr);
  const args = fs.readFileSync(fixture.log, 'utf8');
  assert.match(args, /IdentitiesOnly=yes/);
  assert.ok(args.includes(`-i ${key}`));
});

posixTest('uses password authentication without public-key fallback', t => {
  const fixture = setup(t);
  const result = run(fixture, ['--password-env', 'SSH_PASSWORD'], 'private-fixture-password');
  assert.equal(result.status, 0, result.stderr);
  const args = fs.readFileSync(fixture.log, 'utf8');
  assert.match(args, /BatchMode=no/);
  assert.match(args, /PreferredAuthentications=password/);
  assert.match(args, /PubkeyAuthentication=no/);
  assert.doesNotMatch(args, /private-fixture-password/);
});

posixTest('skips SSH host-key verification only when explicitly requested', t => {
  const strictFixture = setup(t);
  const strictResult = run(strictFixture, ['--password-env', 'SSH_PASSWORD'], 'private-fixture-password');
  assert.equal(strictResult.status, 0, strictResult.stderr);
  const strictArgs = fs.readFileSync(strictFixture.log, 'utf8');
  assert.doesNotMatch(strictArgs, /StrictHostKeyChecking=no|UserKnownHostsFile=\/dev\/null/);

  const relaxedFixture = setup(t);
  const relaxedResult = run(relaxedFixture, [
    '--password-env', 'SSH_PASSWORD', '--skip-host-key-check',
  ], 'private-fixture-password');
  assert.equal(relaxedResult.status, 0, relaxedResult.stderr);
  const relaxedArgs = fs.readFileSync(relaxedFixture.log, 'utf8');
  assert.match(relaxedArgs, /StrictHostKeyChecking=no/);
  assert.match(relaxedArgs, /UserKnownHostsFile=\/dev\/null/);
});

posixTest('rejects selecting password and identity file together before connecting', t => {
  const fixture = setup(t);
  const key = path.join(fixture.dir, 'id_ed25519');
  fs.writeFileSync(key, 'test-key');
  const result = run(fixture, [
    '--password-env', 'SSH_PASSWORD', '--identity-file', key,
  ], 'private-fixture-password');
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Choose either password authentication/);
  assert.equal(fs.existsSync(fixture.log), false);
});
