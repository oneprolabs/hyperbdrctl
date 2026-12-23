'use strict';

const fs = require('node:fs');
const crypto = require('node:crypto');

function sha256File(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const hash = crypto.createHash('sha256');
    const buffer = Buffer.allocUnsafe(64 * 1024);
    let size;
    while ((size = fs.readSync(fd, buffer, 0, buffer.length, null)) !== 0) {
      hash.update(buffer.subarray(0, size));
    }
    return hash.digest('hex');
  } finally { fs.closeSync(fd); }
}

module.exports = { sha256File };
