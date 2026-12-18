// SHOWDECK — Anonymous read-only Twitch IRC connector (zero API keys / OAuth).
//
// Connects to wss://irc-ws.chat.twitch.tv:443 as justinfan<rand>, joins the
// requested channel, and emits normalized internal-schema events tagged with
// platform: 'twitch'. Bits cheers emit both a gift event (diamonds = bits)
// and a comment event.

import WebSocket from 'ws';

/**
 * Parse a single raw Twitch IRCv3 line into zero or more normalized events.
 * Pure — unit tested directly in bridge/tests/.
 * @param {string} rawLine
 * @param {number} [ts]
 * @returns {object[]}
 */
export function parseTwitchIrcLine(rawLine, ts = Date.now()) {
  const line = String(rawLine || '').trim();
  if (!line) return [];

  let rest = line;
  const tags = {};
  if (rest.startsWith('@')) {
    const sp = rest.indexOf(' ');
    if (sp === -1) return [];
    const rawTags = rest.slice(1, sp);
    rest = rest.slice(sp + 1);
    for (const pair of rawTags.split(';')) {
      const eq = pair.indexOf('=');
      if (eq > 0) tags[pair.slice(0, eq)] = pair.slice(eq + 1);
    }
  }

  // :nick!nick@nick.tmi.twitch.tv PRIVMSG #channel :hello world
  const m = rest.match(/^:([^!\s]+)![^\s]+\s+PRIVMSG\s+#[^\s]+\s+:(.*)$/);
  if (!m) return [];

  const user = (tags['display-name'] || m[1] || 'unknown').trim();
  const text = m[2] || '';
  const bits = Number(tags.bits) || 0;
  const events = [];

  if (bits > 0) {
    events.push({
      type: 'gift',
      platform: 'twitch',
      user,
      gift: 'Bits',
      count: bits,
      diamonds: bits,
      ts,
    });
  }
  events.push({
    type: 'comment',
    platform: 'twitch',
    user,
    text,
    color: tags.color || '',
    ts,
  });
  return events;
}

/**
 * Connect to a Twitch channel's live chat (anonymous, read-only).
 * Auto-reconnects on drop until disconnect() is called.
 * @param {string} channel
 * @param {{ emit: (ev: object) => void, status?: (s: string) => void }} opts
 */
export function connectTwitch(channel, { emit, status } = {}) {
  const clean = String(channel || '').trim().toLowerCase().replace(/^[@#]/, '');
  if (!clean) throw new Error('Twitch channel name is required');

  let ws = null;
  let closed = false;
  let retryTimer = null;

  function open() {
    if (closed) return;
    ws = new WebSocket('wss://irc-ws.chat.twitch.tv:443');
    ws.on('open', () => {
      const nick = 'justinfan' + (10000 + Math.floor(Math.random() * 89999));
      ws.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
      ws.send('PASS SCHMOOPIIE');
      ws.send('NICK ' + nick);
      ws.send('JOIN #' + clean);
      status?.('connected');
    });
    ws.on('message', (data) => {
      const chunk = typeof data === 'string' ? data : data.toString('utf8');
      for (const line of chunk.split(/\r?\n/)) {
        if (!line) continue;
        if (line.startsWith('PING')) {
          try { ws.send('PONG ' + line.slice(5)); } catch { /* ignore */ }
          continue;
        }
        const evs = parseTwitchIrcLine(line);
        for (const ev of evs) emit(ev);
      }
    });
    ws.on('close', () => {
      if (closed) return;
      status?.('reconnecting');
      retryTimer = setTimeout(open, 3000);
    });
    ws.on('error', () => {
      try { ws.close(); } catch { /* ignore */ }
    });
  }

  open();

  return {
    channel: clean,
    disconnect() {
      closed = true;
      clearTimeout(retryTimer);
      try { if (ws) ws.close(); } catch { /* ignore */ }
      status?.('disconnected');
    },
  };
}
