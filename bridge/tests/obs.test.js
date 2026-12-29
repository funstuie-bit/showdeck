// obs-websocket v5 client tests (Phase 3 + PR #20 audit fixes):
//
// AUTH CHAIN (obs-websocket v5 protocol, "Authentication"):
//   secret = base64( sha256( password + salt ) )      salt / challenge are
//   auth   = base64( sha256( secret + challenge ) )   the base64 STRINGS
//                                                    carried in Hello d.authentication.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocketServer } from 'ws';
import { v5AuthHash, buildIdentify, buildSetSceneRequest, connectObs, makeObsManager } from '../src/obs.js';

test('v5AuthHash: matches independently computed OBS v5 Base64 vector (tests15)', () => {
  const password = 'hunter2';
  const salt = 'c2FsdDEyMw==';
  const challenge = 'Y2hhbGxlbmdlNDI2OTA=';
  // Independently derived with Python hashlib + base64
  assert.equal(v5AuthHash(password, salt, challenge), 'krG83ZljAHT7FKTKxVSuXbfT5xWy5Qq89WiH8rwvwIQ=');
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

test('buildIdentify: op 1 with rpcVersion 1 + authentication when Hello carries d.authentication (bridge30)', () => {
  const hello = {
    obsWebSocketVersion: '5.5.0',
    rpcVersion: 1,
    authentication: { salt: 'QUFB', challenge: 'QkJC' },
  };
  assert.deepEqual(buildIdentify(hello, 'pw'), {
    op: 1,
    d: {
      rpcVersion: 1,
      authentication: v5AuthHash('pw', 'QUFB', 'QkJC'),
      eventSubscriptions: 0,
    },
  });
});

test('buildIdentify: no d.authentication in Hello -> no authentication key', () => {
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
  await assert.rejects(
    connectObs({ host: '127.0.0.1', port: 46581, password: 'x' }),
    (err) => err instanceof Error
  );
});

function startMockObs({ password = 'secret', dropOnSceneList = false, onRequest } = {}) {
  const salt = 'c2FsdDEyMw==';
  const challenge = 'Y2hhbGxlbmdlNDI2OTA=';
  const expectedAuth = password ? v5AuthHash(password, salt, challenge) : null;
  const seenRequests = [];

  return new Promise((resolve) => {
    const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 }, () => {
      const port = wss.address().port;
      resolve({
        port,
        seenRequests,
        close: () => new Promise((r) => {
          for (const c of wss.clients) c.terminate();
          wss.close(() => r());
        }),
      });
    });

    wss.on('connection', (ws) => {
      const helloD = expectedAuth
        ? { rpcVersion: 1, authentication: { salt, challenge } }
        : { rpcVersion: 1 };
      ws.send(JSON.stringify({ op: 0, d: helloD }));

      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString('utf8'));
        if (msg.op === 1) {
          if (expectedAuth && msg.d?.authentication !== expectedAuth) {
            ws.close(4009, 'Authentication failed');
            return;
          }
          ws.send(JSON.stringify({ op: 2, d: { negotiatedRpcVersion: 1 } }));
          return;
        }
        if (msg.op === 6 && msg.d) {
          seenRequests.push(msg.d);
          if (typeof onRequest === 'function' && onRequest(ws, msg.d) === true) return;
          if (msg.d.requestType === 'GetSceneList') {
            if (dropOnSceneList) {
              ws.close();
              return;
            }
            ws.send(JSON.stringify({
              op: 7,
              d: {
                requestType: 'GetSceneList',
                requestId: msg.d.requestId,
                requestStatus: { result: true, code: 100 },
                responseData: {
                  currentProgramSceneName: 'Main',
                  scenes: [{ sceneName: 'BRB' }, { sceneName: 'Main' }],
                },
              },
            }));
            return;
          }
          if (msg.d.requestType === 'GetSceneItemId') {
            ws.send(JSON.stringify({
              op: 7,
              d: {
                requestType: 'GetSceneItemId',
                requestId: msg.d.requestId,
                requestStatus: { result: true, code: 100 },
                responseData: { sceneItemId: 7 },
              },
            }));
            return;
          }
          if (msg.d.requestType === 'SetCurrentProgramScene' && msg.d.requestData?.sceneName === 'FAIL') {
            ws.send(JSON.stringify({
              op: 7,
              d: {
                requestType: 'SetCurrentProgramScene',
                requestId: msg.d.requestId,
                requestStatus: { result: false, code: 600, comment: 'Scene not found' },
              },
            }));
            return;
          }
          ws.send(JSON.stringify({
            op: 7,
            d: {
              requestType: msg.d.requestType,
              requestId: msg.d.requestId,
              requestStatus: { result: true, code: 100 },
              responseData: {},
            },
          }));
        }
      });
    });
  });
}

test('bridge30 & bridge31 & tests20: authenticated & open OBS v5 handshake and code 100 responses', async () => {
  const srv = await startMockObs({ password: 'hunter2' });
  try {
    // Wrong password rejected
    await assert.rejects(connectObs({ host: '127.0.0.1', port: srv.port, password: 'wrong' }));

    // Right password succeeds and handles code 100
    const obs = await connectObs({ host: '127.0.0.1', port: srv.port, password: 'hunter2' });
    const list = await obs.getSceneList();
    assert.deepEqual(list.scenes, ['Main', 'BRB']);
    assert.equal(list.currentScene, 'Main');

    const okRes = await obs.setScene('BRB');
    assert.equal(okRes.requestStatus.code, 100);

    // Non-100 failure rejects
    await assert.rejects(obs.setScene('FAIL'), /code 600/);
    obs.close();
  } finally {
    await srv.close();
  }

  // Open (passwordless) server works too
  const openSrv = await startMockObs({ password: '' });
  try {
    const obs = await connectObs({ host: '127.0.0.1', port: openSrv.port });
    const list = await obs.getSceneList();
    assert.equal(list.currentScene, 'Main');
    obs.close();
  } finally {
    await openSrv.close();
  }
});

test('bridge39: socket drop during initial GetSceneList enters retrying instead of staying connected', async () => {
  const srv = await startMockObs({ password: '', dropOnSceneList: true });
  const mgr = makeObsManager();
  try {
    const res = await mgr.connect({ host: '127.0.0.1', port: srv.port });
    assert.equal(res.ok, false);
    assert.equal(mgr.status().state, 'retrying');
  } finally {
    mgr.disconnect();
    await srv.close();
  }
});

test('bridge40: delayed source/filter reversals are cancelled when OBS reconnects', async () => {
  const srv1 = await startMockObs({ password: '' });
  const srv2 = await startMockObs({ password: '' });
  const mgr = makeObsManager();
  try {
    const r1 = await mgr.connect({ host: '127.0.0.1', port: srv1.port });
    assert.equal(r1.ok, true);

    await mgr.setSourceVisible('Main', 'Meme', true, 0.12);
    await mgr.setSourceFilter('Webcam', 'Blur', true, 0.12);

    // Switch to a completely different OBS session before the 120ms revert fires
    const r2 = await mgr.connect({ host: '127.0.0.1', port: srv2.port });
    assert.equal(r2.ok, true);

    await new Promise((r) => setTimeout(r, 220));
    const leaked = srv2.seenRequests.filter(
      (req) => req.requestType === 'SetSceneItemEnabled' || req.requestType === 'SetSourceFilterEnabled'
    );
    assert.equal(leaked.length, 0, 'old session reversals must not fire on replacement OBS connection');
  } finally {
    mgr.disconnect();
    await srv1.close();
    await srv2.close();
  }
});
