// SHOWDECK — obs-websocket v5 client (Phase 3). Node only (node:crypto + ws).
//
// connectObs({host, port, password}) completes the v5 handshake and
// resolves to { setScene(name), getSceneList(), setSourceVisible(...), setSourceFilter(...), onDisconnect(fn), close() }.
// Protocol (OBS Studio 28+):
//   server -> client   Hello       op 0  { rpcVersion, authentication?: { salt, challenge } }
//   client -> server   Identify    op 1  { rpcVersion, authentication?, eventSubscriptions }
//   server -> client   Identified  op 2  { negotiatedRpcVersion }
//   client -> server   Request     op 6  { requestType, requestId, requestData }
//   server -> client   Response    op 7  { requestType, requestId, requestStatus:{result, code} }
// requestStatus.result === true && requestStatus.code === 100 means the request succeeded.
//
// Authentication — only when the Hello carries authentication.salt + authentication.challenge,
// the standard obs-websocket v5 chain (v5AuthHash implements it exactly):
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
 * authentication.salt/challenge (no password set in OBS), no authentication key is sent.
 * Pure — deep-equal tested.
 * @param {object} helloD the Hello's `d`
 * @param {string} password
 * @returns {{op: number, d: object}}
 */
export function buildIdentify(helloD, password) {
  const d = { rpcVersion: 1 };
  const auth = helloD && typeof helloD.authentication === 'object' && helloD.authentication !== null
    ? helloD.authentication
    : null;
  if (auth && typeof auth.salt === 'string' && typeof auth.challenge === 'string') {
    d.authentication = v5AuthHash(String(password ?? ''), auth.salt, auth.challenge);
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
 * The GetSceneList request frame (op 6).
 * @param {string} requestId
 * @returns {{op: number, d: object}}
 */
export function buildGetSceneListRequest(requestId) {
  return {
    op: 6,
    d: { requestType: 'GetSceneList', requestId, requestData: {} },
  };
}

export function buildGetSceneItemIdRequest(sceneName, sourceName, requestId) {
  return {
    op: 6,
    d: { requestType: 'GetSceneItemId', requestId, requestData: { sceneName, sourceName } },
  };
}

export function buildSetSceneItemEnabledRequest(sceneName, sceneItemId, sceneItemEnabled, requestId) {
  return {
    op: 6,
    d: {
      requestType: 'SetSceneItemEnabled',
      requestId,
      requestData: { sceneName, sceneItemId, sceneItemEnabled: Boolean(sceneItemEnabled) },
    },
  };
}

export function buildSetSourceFilterEnabledRequest(sourceName, filterName, filterEnabled, requestId) {
  return {
    op: 6,
    d: {
      requestType: 'SetSourceFilterEnabled',
      requestId,
      requestData: { sourceName, filterName, filterEnabled: Boolean(filterEnabled) },
    },
  };
}

/**
 * Connect to an obs-websocket v5 server and finish the handshake.
 * Rejects (no retry, no silent fallback) on connect error, close, a
 * non-Hello first frame, wrong Identify response or a 10s handshake
 * timeout.
 * @param {{host?: string, port: number, password?: string, requestTimeoutMs?: number}} opts
 */
export async function connectObs({ host = '127.0.0.1', port, password = '', requestTimeoutMs = REQUEST_TIMEOUT_MS } = {}) {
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
      const status = msg.d.requestStatus;
      const code = status ? Number(status.code) : NaN;
      if (status && status.result === true && code === 100) {
        p.resolve(msg.d);
      } else {
        const comment = status && status.comment ? `: ${status.comment}` : '';
        p.reject(new Error(`obs: ${msg.d.requestType} failed (requestStatus.code ${code}${comment})`));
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

  /** Generic request helper over the connected obs-websocket v5 socket. */
  function sendRawRequest(frame, label) {
    if (dead) return Promise.reject(new Error(`obs: connection is down (${dead.message})`));
    const requestId = frame.d.requestId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(requestId);
        reject(new Error(`obs: ${label} timed out after ${requestTimeoutMs}ms`));
      }, requestTimeoutMs);
      pending.set(requestId, { resolve, reject, timer });
      ws.send(JSON.stringify(frame));
    });
  }

  /**
   * Switch the current program scene. Resolves with the op 7 response `d`
   * on requestStatus.result === true && requestStatus.code === 100, rejects otherwise.
   * @param {string} sceneName
   * @returns {Promise<object>}
   */
  function setScene(sceneName) {
    if (dead) return Promise.reject(new Error(`obs: connection is down (${dead.message})`));
    if (typeof sceneName !== 'string' || sceneName === '') {
      return Promise.reject(new Error('obs: setScene() needs a non-empty scene name'));
    }
    return sendRawRequest(
      buildSetSceneRequest(sceneName, 'req-' + nextReq++),
      `setScene("${sceneName}")`
    );
  }

  /**
   * Fetch all OBS scene names + current program scene.
   * @returns {Promise<{currentScene: string, scenes: string[]}>}
   */
  function getSceneList() {
    return sendRawRequest(
      buildGetSceneListRequest('req-' + nextReq++),
      'GetSceneList'
    ).then((d) => {
      const data = d && d.responseData ? d.responseData : {};
      const rawScenes = Array.isArray(data.scenes) ? data.scenes : [];
      // OBS returns scenes bottom-to-top; reverse so top scenes appear first.
      const scenes = rawScenes
        .map((s) => (s && typeof s.sceneName === 'string' ? s.sceneName : ''))
        .filter(Boolean)
        .reverse();
      const currentScene = typeof data.currentProgramSceneName === 'string'
        ? data.currentProgramSceneName
        : '';
      return { currentScene, scenes };
    });
  }

  /** Register a callback fired if the underlying socket drops. */
  function onDisconnect(fn) {
    if (dead) {
      if (typeof fn === 'function') queueMicrotask(fn);
      return;
    }
    ws.once('close', () => {
      if (typeof fn === 'function') fn();
    });
  }

  /** Show or hide a named source inside a scene. */
  async function setSourceVisible(sceneName, sourceName, enabled) {
    const idRes = await sendRawRequest(
      buildGetSceneItemIdRequest(sceneName, sourceName, 'req-' + nextReq++),
      `GetSceneItemId("${sceneName}","${sourceName}")`
    );
    const sceneItemId = idRes && idRes.responseData ? idRes.responseData.sceneItemId : null;
    if (!Number.isInteger(sceneItemId)) {
      throw new Error(`obs: source "${sourceName}" not found in scene "${sceneName}"`);
    }
    return sendRawRequest(
      buildSetSceneItemEnabledRequest(sceneName, sceneItemId, enabled, 'req-' + nextReq++),
      `SetSceneItemEnabled("${sourceName}", ${Boolean(enabled)})`
    );
  }

  /** Enable or disable a named filter on a source/scene. */
  function setSourceFilter(sourceName, filterName, enabled) {
    return sendRawRequest(
      buildSetSourceFilterEnabledRequest(sourceName, filterName, enabled, 'req-' + nextReq++),
      `SetSourceFilterEnabled("${sourceName}","${filterName}", ${Boolean(enabled)})`
    );
  }

  /** Close the socket. Pending requests reject. */
  function close() {
    try {
      ws.close();
    } catch {
      // already closed
    }
  }

  return { setScene, getSceneList, setSourceVisible, setSourceFilter, onDisconnect, close };
}

/**
 * Resilient OBS WebSocket manager with automatic backoff reconnect,
 * dynamic connect/disconnect from the UI, and scene-list caching.
 * @param {{ onStatus?: (status: object) => void }} [opts]
 */
export function makeObsManager({ onStatus } = {}) {
  const BACKOFF_START_MS = 1500;
  const BACKOFF_MAX_MS = 15000;

  let client = null;
  let config = null; // { host, port, password }
  let state = 'disconnected'; // 'disconnected' | 'connecting' | 'connected' | 'retrying'
  let scenes = [];
  let currentScene = '';
  let lastError = null;
  let retryTimer = null;
  let backoffMs = BACKOFF_START_MS;
  let epoch = 0; // incremented on disconnect/reconnect to cancel stale attempts
  const revertTimers = new Map(); // actionKey -> timerId

  function snapshot() {
    return {
      state,
      host: config ? config.host : '127.0.0.1',
      port: config ? config.port : 4455,
      scenes: scenes.slice(),
      currentScene,
      lastError,
    };
  }

  function announce() {
    if (typeof onStatus === 'function') onStatus(snapshot());
  }

  function clearRetry() {
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  }

  function clearReverts() {
    for (const t of revertTimers.values()) clearTimeout(t);
    revertTimers.clear();
  }

  function releaseClient() {
    clearReverts();
    if (!client) return;
    client.close();
    client = null;
  }

  function scheduleRevert(actionKey, targetClient, myEpoch, delayMs, fn) {
    const prev = revertTimers.get(actionKey);
    if (prev) clearTimeout(prev);
    const t = setTimeout(() => {
      revertTimers.delete(actionKey);
      if (myEpoch !== epoch || client !== targetClient) return;
      fn().catch(() => {});
    }, delayMs);
    revertTimers.set(actionKey, t);
  }

  function scheduleReconnect(myEpoch) {
    if (myEpoch !== epoch || !config) return;
    clearRetry();
    state = 'retrying';
    announce();
    const wait = backoffMs;
    backoffMs = Math.min(backoffMs * 2, BACKOFF_MAX_MS);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      attemptConnect(myEpoch);
    }, wait);
  }

  async function attemptConnect(myEpoch) {
    if (myEpoch !== epoch || !config) return false;
    state = state === 'retrying' ? 'retrying' : 'connecting';
    announce();
    try {
      const c = await connectObs(config);
      if (myEpoch !== epoch) {
        c.close();
        return false;
      }
      client = c;
      let dropped = false;
      // Register disconnect listener BEFORE initial scene fetch so a drop
      // during GetSceneList immediately transitions to retry (bridge39).
      c.onDisconnect(() => {
        if (myEpoch !== epoch || client !== c) return;
        dropped = true;
        clearReverts();
        client = null;
        lastError = 'OBS connection dropped — reconnecting...';
        scheduleReconnect(myEpoch);
      });

      state = 'connected';
      lastError = null;
      backoffMs = BACKOFF_START_MS;
      try {
        const list = await c.getSceneList();
        if (myEpoch !== epoch || dropped || client !== c) return false;
        scenes = list.scenes;
        currentScene = list.currentScene;
      } catch {
        if (myEpoch !== epoch || dropped || client !== c) return false;
        // Older/mock OBS servers might not support GetSceneList; stay connected
      }
      announce();
      return true;
    } catch (err) {
      if (myEpoch !== epoch) return false;
      releaseClient();
      lastError = err && err.message ? err.message : String(err);
      scheduleReconnect(myEpoch);
      return false;
    }
  }

  /** Connect (or reconnect with new config). Never throws; enters retry loop if OBS is closed. */
  async function connect({ host = '127.0.0.1', port = 4455, password = '' } = {}) {
    epoch += 1;
    const myEpoch = epoch;
    clearRetry();
    releaseClient();
    config = { host: host || '127.0.0.1', port: Number(port) || 4455, password: String(password || '') };
    backoffMs = BACKOFF_START_MS;
    lastError = null;
    state = 'connecting';
    const ok = await attemptConnect(myEpoch);
    return { ok, status: snapshot() };
  }

  function disconnect() {
    epoch += 1;
    clearRetry();
    releaseClient();
    config = null;
    state = 'disconnected';
    scenes = [];
    currentScene = '';
    lastError = null;
    announce();
  }

  async function refreshScenes() {
    if (!client) return snapshot();
    try {
      const list = await client.getSceneList();
      scenes = list.scenes;
      currentScene = list.currentScene;
      announce();
    } catch (err) {
      lastError = err && err.message ? err.message : String(err);
    }
    return snapshot();
  }

  async function setScene(sceneName) {
    if (!client) throw new Error('OBS is not connected');
    const res = await client.setScene(sceneName);
    currentScene = sceneName;
    announce();
    return res;
  }

  /** Toggle (or temporarily show/hide) a named OBS source. */
  async function setSourceVisible(sceneName, sourceName, enabled, durationSec = 0) {
    if (!client) throw new Error('OBS is not connected');
    const sc = sceneName || currentScene;
    if (!sc || !sourceName) throw new Error('OBS scene and source names are required');
    const targetClient = client;
    const myEpoch = epoch;
    const res = await targetClient.setSourceVisible(sc, sourceName, enabled);
    const dur = Number(durationSec);
    if (Number.isFinite(dur) && dur > 0) {
      scheduleRevert(
        `source:${sc}:${sourceName}`,
        targetClient,
        myEpoch,
        Math.min(120, dur) * 1000,
        () => targetClient.setSourceVisible(sc, sourceName, !enabled)
      );
    }
    return res;
  }

  /** Toggle (or temporarily enable/disable) a named OBS filter on a source. */
  async function setSourceFilter(sourceName, filterName, enabled, durationSec = 0) {
    if (!client) throw new Error('OBS is not connected');
    if (!sourceName || !filterName) throw new Error('OBS source and filter names are required');
    const targetClient = client;
    const myEpoch = epoch;
    const res = await targetClient.setSourceFilter(sourceName, filterName, enabled);
    const dur = Number(durationSec);
    if (Number.isFinite(dur) && dur > 0) {
      scheduleRevert(
        `filter:${sourceName}:${filterName}`,
        targetClient,
        myEpoch,
        Math.min(120, dur) * 1000,
        () => targetClient.setSourceFilter(sourceName, filterName, !enabled)
      );
    }
    return res;
  }

  return { connect, disconnect, refreshScenes, setScene, setSourceVisible, setSourceFilter, status: snapshot };
}
