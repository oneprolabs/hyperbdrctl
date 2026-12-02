'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const oauth = require('./oauth-login');

test('OAuth endpoints require explicit HTTPS and reject URL credentials', () => {
  assert.equal(oauth.validateHttpsUrl('https://login.example.test/'), 'https://login.example.test');
  for (const url of [
    'http://login.example.test', 'https://user:pass@login.example.test',
    'https://login.example.test/#fragment', 'https://login.example.test/?token=value',
  ]) {
    assert.throws(() => oauth.validateHttpsUrl(url), /HTTPS/);
  }
});
