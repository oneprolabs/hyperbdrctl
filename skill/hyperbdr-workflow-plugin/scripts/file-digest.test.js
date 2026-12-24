'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { sha256File } = require('./file-digest');

test('file digest uses bounded reads with exact bytes and closes descriptors on failure', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-file-digest-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const file = path.join(home, 'binary');
  const bytes = crypto.randomBytes(1024 * 1024 + 7);
  fs.writeFileSync(file, bytes);
  const read = fs.readSync;
  const wholeFile = fs.readFileSync;
  t.after(() => { fs.readSync = read; fs.readFileSync = wholeFile; });
  let descriptor;
  let fail = false;
  fs.readFileSync = () => { throw new Error('whole-file reads are not allowed'); };
  fs.readSync = (fd, buffer, ...args) => {
    descriptor = fd;
    assert.ok(buffer.length <= 64 * 1024);
    if (fail) throw new Error('synthetic-read-failure');
    return read(fd, buffer, ...args);
  };
  assert.equal(sha256File(file), crypto.createHash('sha256').update(bytes).digest('hex'));
  assert.throws(() => fs.fstatSync(descriptor), { code: 'EBADF' });
  fail = true;
  assert.throws(() => sha256File(file), /synthetic-read-failure/);
  assert.throws(() => fs.fstatSync(descriptor), { code: 'EBADF' });
});
