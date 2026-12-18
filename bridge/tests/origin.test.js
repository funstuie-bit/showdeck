// Origin gate for browser-initiated bridge requests (server.js).
// Browsers attach Origin to cross-site fetches; local tools and OBS's
// embedded browser either send none or send this bridge's own loopback
// origin. Anything else is a foreign website and gets refused.

import test from 'node:test';
import assert from 'node:assert/strict';
import { originAllowed } from '../src/server.js';

const req = (origin) => ({ headers: origin === undefined ? {} : { origin } });

test('no Origin header at all is allowed (curl, OBS CEF, local clients)', () => {
  assert.equal(originAllowed(req(undefined)), true);
  assert.equal(originAllowed(req(null)), true);
});

test('the bridge own loopback origins are allowed on any port', () => {
  assert.equal(originAllowed(req('http://127.0.0.1:7777')), true);
  assert.equal(originAllowed(req('http://localhost:7777')), true);
  assert.equal(originAllowed(req('http://localhost')), true);
  assert.equal(originAllowed(req('https://127.0.0.1:9000')), true);
  assert.equal(originAllowed(req('http://[::1]:7777')), true);
});

test('foreign websites are refused', () => {
  assert.equal(originAllowed(req('https://evil.example')), false);
  assert.equal(originAllowed(req('http://127.0.0.1.evil.example')), false);
  assert.equal(originAllowed(req('http://evil.example/127.0.0.1')), false);
  assert.equal(originAllowed(req('null')), false);
});

test('loopback lookalikes with credentials or subdomains are refused', () => {
  assert.equal(originAllowed(req('http://user@127.0.0.1:7777')), false);
  assert.equal(originAllowed(req('http://sub.localhost:7777')), false);
});
