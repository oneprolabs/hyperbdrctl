#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const crypto = require('node:crypto');
const { parseCsv, parseManifest } = require('./validate-agent-batch');

const MAX_BYTES = 5 * 1024 * 1024;
const HEADERS = ['manifest_sha256', 'host', 'port', 'transport', 'status', 'evidence_ref', 'reason'];
const STATUSES = ['verified', 'failed', 'blocked', 'unknown', 'pending'];

function need(condition, code) {
  if (!condition) throw new Error(code);
}

function readPrivate(file) {
  const stat = fs.lstatSync(file);
  need(stat.isFile() && !stat.isSymbolicLink() && stat.size <= MAX_BYTES, 'invalid_file');
  if (process.platform !== 'win32') need((stat.mode & 0o077) === 0, 'file_permissions_must_be_owner_only');
  return fs.readFileSync(file);
}

function safeReference(value) {
  return /^[A-Za-z0-9_.:/-]{1,160}$/.test(value) &&
    !/(?:password|secret|token|key|cookie|bearer|https?:\/\/|-----BEGIN)/i.test(value);
}

function reconcile(manifestBytes, resultBytes) {
  const manifestDigest = crypto.createHash('sha256').update(manifestBytes).digest('hex');
  const hosts = parseManifest(manifestBytes.toString('utf8'));
  const expected = new Map(hosts.map(host => [
    `${host.transport}|${host.host.toLowerCase()}|${host.port}`, host,
  ]));
  const rows = parseCsv(resultBytes.toString('utf8').replace(/^\uFEFF/, ''));
  need(rows.length > 0, 'empty_results');
  const headers = rows[0].map(value => value.trim().toLowerCase());
  need(headers.length === HEADERS.length && headers.every((value, i) => value === HEADERS[i]), 'invalid_result_headers');
  const seen = new Set();
  const results = new Map();

  for (let index = 1; index < rows.length; index += 1) {
    const values = rows[index];
    need(values.length === HEADERS.length, `invalid_result_row_${index + 1}`);
    const row = Object.fromEntries(HEADERS.map((key, column) => [key, values[column].trim()]));
    need(row.manifest_sha256 === manifestDigest, `manifest_digest_mismatch_row_${index + 1}`);
    need(STATUSES.includes(row.status), `invalid_status_row_${index + 1}`);
    const key = `${row.transport}|${row.host.toLowerCase()}|${row.port}`;
    need(expected.has(key), `unknown_host_row_${index + 1}`);
    need(!seen.has(key), `duplicate_result_row_${index + 1}`);
    need(!row.evidence_ref || safeReference(row.evidence_ref), `invalid_evidence_ref_row_${index + 1}`);
    need(!row.reason || safeReference(row.reason), `invalid_reason_row_${index + 1}`);
    if (row.status === 'verified') need(row.evidence_ref, `verified_evidence_required_row_${index + 1}`);
    seen.add(key);
    results.set(key, row);
  }

  const counts = { verified: 0, failed: 0, blocked: 0, unknown: 0, pending: 0, missing: 0 };
  const hostsResult = hosts.map(host => {
    const key = `${host.transport}|${host.host.toLowerCase()}|${host.port}`;
    const row = results.get(key);
    const status = row?.status || 'missing';
    counts[status] += 1;
    return {
      hostRef: crypto.createHash('sha256').update(`${manifestDigest}|${key}`).digest('hex').slice(0, 16),
      status,
      nextAction: ({
        verified: 'done',
        failed: 'investigate-before-retry',
        blocked: 'resolve-blocker',
        unknown: 'reconcile-original-attempt',
        pending: 'wait-and-query-original-attempt',
        missing: 'not-reported-by-executor',
      })[status],
    };
  });
  return { manifestSha256: manifestDigest, hostCount: hosts.length, counts, hosts: hostsResult };
}

if (require.main === module) {
  try {
    const [manifest, results] = process.argv.slice(2);
    need(process.argv.length === 4 && manifest && results, 'usage: node reconcile-agent-batch.js <private-manifest.csv> <private-results.csv>');
    const report = reconcile(readPrivate(manifest), readPrivate(results));
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`Agent batch results rejected: ${error.message}\n`);
    process.exitCode = 2;
  }
}

module.exports = { reconcile };
