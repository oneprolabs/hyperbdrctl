'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { reconcile } = require('./reconcile-agent-batch');

const manifest = Buffer.from([
  'host,port,user,transport,os,endpoint,group,credential_ref',
  'node-01.example.com,22,ops,ssh,linux,https://bdr.example.com,linux-a,vault:ops',
  'node-02.example.com,22,ops,ssh,linux,https://bdr.example.com,linux-a,vault:ops',
].join('\n'));
const digest = crypto.createHash('sha256').update(manifest).digest('hex');
const header = 'manifest_sha256,host,port,transport,status,evidence_ref,reason';
const row = (host, status, evidence = '', reason = '') =>
  `${digest},${host},22,ssh,${status},${evidence},${reason}`;

test('reconciles partial executor results without exposing hostnames or credential refs', () => {
  const report = reconcile(manifest, Buffer.from([
    header,
    row('node-01.example.com', 'verified', 'service-and-platform-readback'),
    row('node-02.example.com', 'unknown', '', 'executor-timeout'),
  ].join('\n')));
  assert.deepEqual(report.counts, {
    verified: 1, failed: 0, blocked: 0, unknown: 1, pending: 0, missing: 0,
  });
  assert.equal(report.hosts[0].nextAction, 'done');
  assert.equal(report.hosts[1].nextAction, 'reconcile-original-attempt');
  assert.equal(JSON.stringify(report).includes('node-01'), false);
  assert.equal(JSON.stringify(report).includes('vault:ops'), false);
});

test('reports absent rows as missing and never marks failures retryable', () => {
  const report = reconcile(manifest, Buffer.from([header, row('node-01.example.com', 'failed', '', 'install-error')].join('\n')));
  assert.equal(report.counts.failed, 1);
  assert.equal(report.counts.missing, 1);
  assert.equal(report.hosts[0].nextAction, 'investigate-before-retry');
  assert.equal(report.hosts[1].nextAction, 'not-reported-by-executor');
});

test('rejects changed manifests, unknown hosts, duplicate results and unverified success', () => {
  const run = lines => reconcile(manifest, Buffer.from([header, ...lines].join('\n')));
  assert.throws(() => run([row('node-01.example.com', 'verified', 'readback') .replace(digest, '0'.repeat(64))]), /manifest_digest_mismatch/);
  assert.throws(() => run([row('elsewhere.example.com', 'failed')]), /unknown_host/);
  assert.throws(() => run([
    row('node-01.example.com', 'failed', '', 'error'),
    row('node-01.example.com', 'failed', '', 'error'),
  ]), /duplicate_result/);
  assert.throws(() => run([row('node-01.example.com', 'verified')]), /verified_evidence_required/);
});

test('rejects secret-bearing evidence fields', () => {
  assert.throws(() => reconcile(manifest, Buffer.from([
    header, row('node-01.example.com', 'failed', '', 'password=hidden'),
  ].join('\n'))), /invalid_reason/);
});
