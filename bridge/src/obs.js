// BACKSTAGE — obs-websocket v5 client (Phase 3). Node only (node:crypto + ws).
//
// connectObs({host, port, password}) completes the v5 handshake and
// resolves to { setScene(name), close() }. Protocol (OBS Studio 28+):
//   server -> client   Hello       op 0  { rpcVersion, salt?, challenge? }
//   client -> server   Identify    op 1  { rpcVersion, authentication?, eventSubscriptions }
//   server -> client   Identified  op 2  { negotiatedRpcVersion }
//   client -> server   Request     op 6  { requestType, requestId, requestData }
//   server -> client   Response    op 7  { requestType, requestId, requestStatus:{result, code} }
// requestStatus.code 0 means the request succeeded.
//
// Authentication — only when the Hello carries salt + challenge, the
// standard obs-websocket v5 chain (v5AuthHash implements it exactly):
//   secret = base64( sha256( password + salt ) )     // salt: base64 str from Hello
//   auth   = base64( sha256( secret + challenge ) )   // challenge: base64 str from Hello
//
// No reconnect, on purpose: a dead OBS fails loudly (rejected promises)
// and the operator sees it. Every request also carries a timeout so a
// silent OBS can never hang a rule action forever.

import { createHash } from 'node:crypto';
import WebSocket from 'ws';

const HANDSHAKE_TIMEOUT_MS = 10000;
const REQUEST_TIMEOUT_MS = 8000;

/**
 * The v5 authentication string. Pure — bridge/tests/obs.test.js checks it
 * against hand-computed vectors.
 * @param {string} password plain-text password
 * @param {string} saltB64      base64 salt string from the Hello
 * @param {string} challengeB64 base64 challenge string from the Hello
 * @returns {string} base64 authentication string for Identify
 */
export function v5AuthHash(password, saltB64, challengeB64) {
  const secret = createHash('sha256')
    .update(String(password ?? '') + String(saltB64 ?? ''))
    .digest('base64');
  return createHash('sha256')
    .update(secret + String(challengeB64 ?? ''))
    .digest('base64');
}

/**
 * The Identify frame (op 1) answering a Hello. When the Hello carries no
 * salt/challenge (no password set in OBS), no authentication key is sent.
 * Pure — deep-equal tested.
 * @param {object} helloD the Hello's `d`
 * @param {string} password
 * @returns {{op: number, d: object}}
 */
export function buildIdentify(helloD, password) {
  const d = { rpcVersion: 1 };
  if (helloD && typeof helloD.salt === 'string' && typeof helloD.challenge === 'string') {
    d.authentication = v5AuthHash(String(password ?? ''), helloD.salt, helloD.challenge);
  }
  d.eventSubscriptions = 0; // request-only client: subscribe to nothing
  return { op: 1, d };
}

/**
 * The SetCurrentProgramScene request frame (op 6). Pure — deep-equal tested.
 * @param {string} sceneName
 * @param {string} requestId
 * @returns {{op: number, d: object}}
 */
export function buildSetSceneRequest(sceneName, requestId) {
  return {
    op: 6,
    d: { requestType: 'SetCurrentProgramScene', requestId, requestData: { sceneName } },
  };
}

/**
 * Connect to an obs-websocket v5 server and finish the handshake.
 * Rejects (no retry, no silent fallback) on connect error, close, a
 * non-Hello first frame, wrong Identify response or a 10s handshake
 * timeout.
 * @param {{host?: string, port: number, password?: string}} opts
 * @returns {Promise<{setScene: (name: string) => Promise<object>, close: () => void}>}
 */
export async function connectObs({ host = '127.0.0.1', port, password = '' } = {}) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`connectObs: invalid port: ${port}`);
  }

  const ws = new WebSocket(`ws://${host}:${port}`);
  const pending = new Map(); // requestId -> { resolve, reject, timer }
  let identifiedD = null; // deferred for the Identified (op 2) frame
  let nextReq = 1;
  let dead = null; // Error once this connection is unusable

  function failAll(err) {
    if (identifiedD) {
      identifiedD.reject(err);
      identifiedD = null;
    }
    for (const p of pending.values()) {
      clearTimeout(p.timer);
      p.reject(err);
    }
    pending.clear();
  }

  ws.on('error', (err) => {
    dead = err instanceof Error ? err : new Error(String(err));
    failAll(dead);
  });

  ws.on('close', () => {
    if (!dead) dead = new Error('obs: socket closed');
    failAll(dead);
  });

  ws.on('message', (raw) => {
    let msg = null;
    try {
      msg = JSON.parse(raw.toString('utf8'));
    } catch {
      return; // the protocol is JSON only; anything else is noise
    }
    if (!msg || typeof msg !== 'object' || typeof msg.op !== 'number') return;

    if (msg.op === 0 && msg.d) {
      // Hello -> answer with Identify immediately.
      ws.send(JSON.stringify(buildIdentify(msg.d, password)));
      return;
    }
    if (msg.op === 2) {
      // Identified -> the handshake is done.
      if (identifiedD) {
        const d = identifiedD;
        identifiedD = null;
        d.resolve(msg.d ?? {});
      }
      return;
    }
    if (msg.op === 7 && msg.d && typeof msg.d.requestId === 'string') {
      const p = pending.get(msg.d.requestId);
      if (!p) return;
      pending.delete(msg.d.requestId);
      clearTimeout(p.timer);
      const code = msg.d.requestStatus ? Number(msg.d.requestStatus.code) : NaN;
      if (code === 0) {
        p.resolve(msg.d);
      } else {
        p.reject(new Error(`obs: ${msg.d.requestType} failed (requestStatus.code ${code})`));
      }
      return;
    }
    // Events (op 5) and everything else: ignored — this client only makes
    // requests.
  });

  const identified = new Promise((resolve, reject) => {
    identifiedD = { resolve, reject };
  });

  // Handshake watchdog: never wait silently on a half-open socket.
  const watchdog = setTimeout(() => {
    if (!identifiedD) return;
    dead = new Error(`obs: handshake timed out after ${HANDSHAKE_TIMEOUT_MS}ms`);
    try {
      ws.close();
    } catch {
      // already gone
    }
    failAll(dead);
  }, HANDSHAKE_TIMEOUT_MS);
  identified.then(
    () => clearTimeout(watchdog),
    () => clearTimeout(watchdog)
  );

  await identified; // rejects on error / close / timeout — loudly

  /**
   * Switch the current program scene. Resolves with the op 7 response `d`
   * on requestStatus.code 0, rejects otherwise (or on timeout/death).
   * @param {string} sceneName
   * @returns {Promise<object>}
   */
  function setScene(sceneName) {
    if (dead) return Promise.reject(new Error(`obs: connection is down (${dead.message})`));
    if (typeof sceneName !== 'string' || sceneName === '') {
      return Promise.reject(new Error('obs: setScene() needs a non-empty scene name'));
    }
    const requestId = 'req-' + nextReq++;
    const frame = buildSetSceneRequest(sceneName, requestId);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(requestId);
        reject(new Error(`obs: setScene("${sceneName}") timed out after ${REQUEST_TIMEOUT_MS}ms`));
      }, REQUEST_TIMEOUT_MS);
      pending.set(requestId, { resolve, reject, timer });
      ws.send(JSON.stringify(frame));
    });
  }

  /** Close the socket. Pending requests reject. */
  function close() {
    try {
      ws.close();
    } catch {
      // already closed
    }
  }

  return { setScene, close };
}
