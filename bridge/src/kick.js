// SHOWDECK — Kick live chat connector (Pusher WebSocket, zero API keys).
//
// Resolves the channel's chatroom ID via Kick's public channel endpoint and
// subscribes to chatrooms.<id>.v2 over Pusher WebSocket.

import WebSocket from 'ws';

const PUSHER_URL = 'wss://ws-us2.pusher.com/app/32cbd69e4b950bf97679?protocol=7&client=js&version=8.4.0&flash=false';

/**
 * Parse a Pusher message frame from Kick into normalized event(s).
 * Pure — unit tested directly in bridge/tests/.
 * @param {string|object} rawFrame
 * @param {number} [ts]
 * @returns {object[]}
 */
export function parseKickFrame(rawFrame, ts = Date.now()) {
  let msg = rawFrame;
  if (typeof msg === 'string') {
    try { msg = JSON.parse(msg); } catch { return []; }
  }
  if (!msg || typeof msg !== 'object' || typeof msg.event !== 'string') return [];

  let payload = msg.data;
  if (typeof payload === 'string') {
    try { payload = JSON.parse(payload); } catch { return []; }
  }
  if (!payload || typeof payload !== 'object') return [];

  if (msg.event.includes('ChatMessageEvent')) {
    const user = (payload.sender && (payload.sender.username || payload.sender.slug)) || 'unknown';
    const text = String(payload.content || '');
    return [{ type: 'comment', platform: 'kick', user, text, ts }];
  }
  if (msg.event.includes('SubscriptionEvent') || msg.event.includes('GiftedSubscriptionsEvent')) {
    const user = payload.username || (payload.gifter_username) || 'unknown';
    const count = Number(payload.gifted_usernames?.length || payload.months || 1);
    return [{
      type: 'subscribe',
      platform: 'kick',
      user,
      count,
      ts,
    }];
  }
  return [];
}

/**
 * Connect to a Kick channel's live chat.
 * @param {string} slug
 * @param {{ emit: (ev: object) => void, status?: (s: string) => void }} opts
 */
export async function connectKick(slug, { emit, status } = {}) {
  const clean = String(slug || '').trim().toLowerCase().replace(/^@/, '');
  if (!clean) throw new Error('Kick channel name is required');

  const res = await fetch(`https://kick.com/api/v2/channels/${encodeURIComponent(clean)}`, {
    headers: {
      'Accept': 'application/json',
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
    },
  });
  if (!res.ok) {
    throw new Error(`Kick channel lookup failed (HTTP ${res.status}) — verify "${clean}" exists`);
  }
  const info = await res.json();
  const chatroomId = info && info.chatroom && info.chatroom.id;
  if (!chatroomId) throw new Error(`Kick chatroom ID not found for "${clean}"`);

  let ws = null;
  let closed = false;
  let retryTimer = null;

  function open() {
    if (closed) return;
    ws = new WebSocket(PUSHER_URL);
    ws.on('open', () => {
      ws.send(JSON.stringify({
        event: 'pusher:subscribe',
        data: { auth: '', channel: `chatrooms.${chatroomId}.v2` },
      }));
      status?.('connected');
    });
    ws.on('message', (data) => {
      const text = typeof data === 'string' ? data : data.toString('utf8');
      for (const ev of parseKickFrame(text)) emit(ev);
    });
    ws.on('close', () => {
      if (closed) return;
      status?.('reconnecting');
      retryTimer = setTimeout(open, 3500);
    });
    ws.on('error', () => {
      try { ws.close(); } catch { /* ignore */ }
    });
  }

  open();

  return {
    channel: clean,
    chatroomId,
    disconnect() {
      closed = true;
      clearTimeout(retryTimer);
      try { if (ws) ws.close(); } catch { /* ignore */ }
      status?.('disconnected');
    },
  };
}
