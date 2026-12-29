// SHOWDECK — live/bridge WebSocket client (shared by every live tool).
//
// One module-level socket to the bridge. Stream events re-emit on the bus as
// topic 'event'; sync/control frames emit dedicated topics ('bridge-state',
// 'obs-status', 'bridge-meta', 'bridge-featured', 'bridge-alert',
// 'sounds-changed') so they never clutter the user-visible event feed.

import { on, emit } from '../core/bus.js';

const BACKOFF_FIRST_MS = 1000;
const BACKOFF_CAP_MS = 10000;

let started = false;
let wantsLoyalty = false;
let socket = null;
let retryTimer = null;
let backoffMs = BACKOFF_FIRST_MS;
let listeners = 0;
let source = null;
let lastStatus = null;

export function liveUrl() {
  if (location.protocol === 'http:' || location.protocol === 'https:') {
    return 'ws://' + location.host + '/events';
  }
  return 'ws://127.0.0.1:7777/events';
}

export function status() {
  if (!lastStatus) return null;
  return { state: lastStatus.state, source: lastStatus.source };
}

export function onEvent(fn) {
  const offBus = on('event', fn);
  listeners += 1;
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

function shouldStayConnected() {
  return started || listeners > 0;
}

function scheduleRetry() {
  if (!shouldStayConnected()) return;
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

  const displayOnly = !wantsLoyalty;
  let ws;
  try {
    ws = new WebSocket(liveUrl() + '?brand=on-change' + (displayOnly ? '&loyalty=off' : ''));
  } catch {
    setStatus(shouldStayConnected() ? 'retrying' : 'offline');
    scheduleRetry();
    return;
  }
  socket = ws;

  ws.onopen = () => {
    // The studio may have started while this display socket was connecting.
    if (displayOnly && wantsLoyalty) ws.send(JSON.stringify({ do: 'subscribe-loyalty' }));
    backoffMs = BACKOFF_FIRST_MS;
    setStatus('live');
  };

  ws.onmessage = (msg) => {
    let event;
    try {
      event = JSON.parse(typeof msg.data === 'string' ? msg.data : '');
    } catch {
      return;
    }
    if (!event || typeof event !== 'object' || typeof event.type !== 'string') {
      return;
    }

    // Bridge control & sync messages route to dedicated bus topics.
    if (event.type === 'state' && event.state) {
      emit('bridge-state', event.state);
      return;
    }
    if (event.type === 'obs-status' && event.obs) {
      emit('obs-status', event.obs);
      return;
    }
    if (event.type === 'bridge-meta' && event.meta) {
      if (typeof event.meta.source === 'string') {
        source = event.meta.source;
        if (lastStatus) setStatus(lastStatus.state);
      }
      emit('bridge-meta', event.meta);
      return;
    }
    if (event.type === 'featured') {
      emit('bridge-featured', event.item || null);
      return;
    }
    if (event.type === 'alert') {
      emit('bridge-alert', event);
      return;
    }
    if (event.type === 'sounds-changed' && Array.isArray(event.sounds)) {
      emit('sounds-changed', event.sounds);
      return;
    }
    if (event.type === 'media-changed' && Array.isArray(event.media)) {
      emit('media-changed', event.media);
      return;
    }
    if (event.type === 'wheel-spin' && event.spin) {
      emit('bridge-wheel-spin', event.spin);
      return;
    }
    if (event.type === 'loyalty-updated' && event.loyalty) {
      emit('loyalty-updated', event.loyalty);
      return;
    }
    if (event.type === 'session-hydrate' && event.session) {
      emit('session-hydrate', event.session);
      return;
    }

    if (event.type === 'system' && typeof event.text === 'string') {
      source = event.text;
      if (lastStatus) setStatus(lastStatus.state);
    }
    emit('event', event);
  };

  ws.onerror = () => {
    if (ws.readyState === WebSocket.CONNECTING || ws.readyState === WebSocket.OPEN) {
      ws.close();
    }
  };

  ws.onclose = () => {
    if (socket !== ws) return;
    socket = null;
    setStatus(shouldStayConnected() ? 'retrying' : 'offline');
    scheduleRetry();
  };
}

export function startBridge({ loyalty = true } = {}) {
  // The studio session stays active across tabs. Only dedicated displays
  // can skip the leaderboard, including when reconnecting after a drop.
  if (loyalty && !wantsLoyalty) {
    wantsLoyalty = true;
    if (socket && socket.readyState === WebSocket.OPEN) sendAction({ do: 'subscribe-loyalty' });
  }
  started = true;
  if (socket || retryTimer) return;
  connect();
}

export function sendAction(obj) {
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    console.warn('[ws] sendAction dropped (bridge not connected):', obj);
    return false;
  }
  socket.send(typeof obj === 'string' ? obj : JSON.stringify(obj));
  return true;
}
