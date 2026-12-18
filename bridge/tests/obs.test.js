// obs-websocket v5 client tests (Phase 3): the auth chain + frame shapes.
//
// AUTH CHAIN (obs-websocket v5 protocol, "Authentication"):
//   secret = base64( sha256( password + salt ) )      salt / challenge are
//   auth   = base64( sha256( secret + challenge ) )   the base64 STRINGS
//                                                    carried by the Hello.
// v5AuthHash implements it; the tests below re-derive expected values
// step by step with node:crypto (so a regression in digest order, base64
// vs hex, or string concatenation order is caught).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { v5AuthHash, buildIdentify, buildSetSceneRequest, connectObs } from '../src/obs.js';

const sha256 = (data) => createHash('sha256').update(data).digest();

test('v5AuthHash: matches the manually-derived chain (fixed vector)', () => {
  const password = 'hunter2';
  const salt = 'c2FsdDEyMw==';
  const challenge = 'Y2hhbGxlbmdlNDI2OTA=';
  // manual chain, one step at a time:
  const secret = sha256(password + salt).toString('base64');
  const expected = sha256(secret + challenge).toString('base64');
  assert.equal(v5AuthHash(password, salt, challenge), expected);
  // and it is a plain base64 string (what Identify d.authentication wants)
  assert.match(v5AuthHash(password, salt, challenge), /^[A-Za-z0-9+/]+={0,2}$/);
});

test('v5AuthHash: a different password yields a different hash', () => {
  assert.notEqual(
    v5AuthHash('hunter2', 'c2FsdA==', 'Y2hhbw=='),
    v5AuthHash('hunter3', 'c2FsdA==', 'Y2hhbw==')
  );
});

test('v5AuthHash: salt and challenge are not interchangeable (chain order)', () => {
  assert.notEqual(v5AuthHash('pw', 'QUFB', 'QkJC'), v5AuthHash('pw', 'QkJC', 'QUFB'));
});

test('buildIdentify: op 1 with rpcVersion 1 + authentication when the Hello carries salt+challenge', () => {
  const hello = { obsWebSocketVersion: '5.x', rpcVersion: 1, salt: 'QUFB', challenge: 'QkJC' };
  assert.deepEqual(buildIdentify(hello, 'pw'), {
    op: 1,
    d: {
      rpcVersion: 1,
      authentication: v5AuthHash('pw', 'QUFB', 'QkJC'),
      eventSubscriptions: 0,
    },
  });
});

test('buildIdentify: no salt/challenge in the Hello -> no authentication key', () => {
  const identify = buildIdentify({ rpcVersion: 1 }, '');
  assert.deepEqual(identify, { op: 1, d: { rpcVersion: 1, eventSubscriptions: 0 } });
  assert.ok(!('authentication' in identify.d));
});

test('buildSetSceneRequest: op 6 SetCurrentProgramScene with requestData.sceneName', () => {
  assert.deepEqual(buildSetSceneRequest('Wheel Spin', 'req-1'), {
    op: 6,
    d: {
      requestType: 'SetCurrentProgramScene',
      requestId: 'req-1',
      requestData: { sceneName: 'Wheel Spin' },
    },
  });
});

test('connectObs: fails loudly (rejects, no retry loop) on an unreachable server', async () => {
  // nothing listens on 46581; the client must reject, not hang or retry
  await assert.rejects(
    connectObs({ host: '127.0.0.1', port: 46581, password: 'x' }),
    (err) => err instanceof Error
  );
});
