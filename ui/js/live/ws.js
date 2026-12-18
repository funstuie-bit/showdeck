// BACKSTAGE — live/bridge WebSocket client (shared by every live tool).
//
// One module-level socket to the bridge. Every parsed event is re-emitted
// on the bus as topic 'event' for tools to render; the connection
// lifecycle is topic 'bridge-status' with {state, source}, where source
// is the text of the first system event seen (e.g. 'mock'). When the
// socket drops, retries back off 1s, 2s, 4s ... capped at 10s — but only
// while at least one tool is listening (subscribed via onEvent()).

import { on, emit } from '../core/bus.js';

const BACKOFF_FIRST_MS = 1000;
const BACKOFF_CAP_MS = 10000;

let started = false;    // startBridge() has been called at least once
let socket = null;      // the live WebSocket, null between attempts
let retryTimer = null; // pending setTimeout id for the next attempt
let backoffMs = BACKOFF_FIRST_MS;
let listeners = 0;     // tools currently subscribed via onEvent()
let source = null;     // text of the first system event seen (sticky)
let lastStatus = null; // last emitted {state, source}

/**
 * WebSocket URL of the bridge /events endpoint. Served pages (http/https)
 * reuse the current host; a page opened straight from disk (file://)
 * falls back to the bridge's default port.
 * @returns {string}
 */
export function liveUrl() {
  if (location.protocol === 'http:' || location.protocol === 'https:') {
    return 'ws://' + location.host + '/events';
  }
  return 'ws://127.0.0.1:7777/events';
}

/**
 * The most recent bridge-status object ({state, source}), or null before
 * the first status. Returns a copy.
 * @returns {{state: string, source: string|null}|null}
 */
export function status() {
  if (!lastStatus) return null;
  return { state: lastStatus.state, source: lastStatus.source };
}

/**
 * Subscribe to bridge events. Same shape as bus.on('event', fn) but
 * counted, so the auto-reconnect loop only runs while somebody listens.
 * @param {(event: object) => void} fn
 * @returns {() => void} unsubscribe
 */
export function onEvent(fn) {
  const offBus = on('event', fn); // same contract as bus.on('event', fn)
  listeners += 1;
  // Somebody started caring again after we gave up: pick the socket up.
  if (started && !socket && !retryTimer) connect();
  return () => {
    listeners = Math.max(0, listeners - 1);
    offBus();
  };
}

function setStatus(state) {
  lastStatus = { state, source };
  emit('bridge-status', lastStatus);
}

function scheduleRetry() {
  if (listeners <= 0) return; // nobody listening — stay offline
  clearTimeout(retryTimer);
  const wait = backoffMs;
  backoffMs = Math.min(backoffMs * 2, BACKOFF_CAP_MS);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    connect();
  }, wait);
}

function connect() {
  clearTimeout(retryTimer);
  retryTimer = null;

  let ws;
  try {
    ws = new WebSocket(liveUrl());
  } catch {
    setStatus(listeners > 0 ? 'retrying' : 'offline');
    scheduleRetry();
    return;
  }
  socket = ws;

  ws.onopen = () => {
    backoffMs = BACKOFF_FIRST_MS; // a good connect resets the ladder
    setStatus('live');
  };

  ws.onmessage = (msg) => {
    let event;
    try {
      event = JSON.parse(typeof msg.data === 'string' ? msg.data : '');
    } catch {
      return; // the bridge only ever sends JSON; anything else is noise
    }
    if (!event || typeof event !== 'object' || typeof event.type !== 'string') {
      return;
    }
    if (event.type === 'system' && source === null && typeof event.text === 'string') {
      source = event.text; // e.g. 'mock' or 'connected' — first one wins
      // Re-announce so tools already showing a status can pick the source
      // up without waiting for the next state change.
      if (lastStatus) setStatus(lastStatus.state);
    }
    emit('event', event);
  };

  ws.onerror = () => {
    // A failed connect is always followed by onclose; closing here routes
    // every failure through that single handler below.
    if (ws.readyState === WebSocket.CONNECTING || ws.readyState === WebSocket.OPEN) {
      ws.close();
    }
  };

  ws.onclose = () => {
    if (socket !== ws) return; // a newer attempt already replaced this socket
    socket = null;
    setStatus(listeners > 0 ? 'retrying' : 'offline');
    scheduleRetry();
  };
}

/**
 * Open the bridge socket. Idempotent: module-level singleton, safe to
 * call on every tool mount. Events arrive on bus topic 'event', the
 * lifecycle on 'bridge-status' ({state:'live'|'offline'|'retrying', source}).
 * @returns {void}
 */
export function startBridge() {
  started = true;
  if (socket || retryTimer) return; // already connected, or on our way back
  connect();
}

/**
 * Send an action (e.g. {do:'obs', scene:'Wheel Spin'}) to the bridge over
 * the live socket, the outbound counterpart of the event stream. Actions
 * are fire-and-forget: when the bridge is not connected the action is
 * dropped with a console warning — never queued, never thrown.
 * @param {object} obj JSON-serializable action
 * @returns {boolean} true when the action was actually sent
 */
export function sendAction(obj) {
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    console.warn('[ws] sendAction dropped (bridge not connected):', obj);
    return false;
  }
  socket.send(typeof obj === 'string' ? obj : JSON.stringify(obj));
  return true;
}
