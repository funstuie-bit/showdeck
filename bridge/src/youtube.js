// SHOWDECK — Native YouTube Live Chat connector (zero API keys / OAuth).
//
// Accepts a YouTube channel handle (@name), channel ID (UC...), video ID, or
// full watch/live URL, extracts the InnerTube live chat continuation token
// from the public watch page, and polls get_live_chat cleanly.

const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/**
 * Normalize a user-provided YouTube URL, handle, or video ID into a fetchable live page URL.
 * @param {string} raw
 * @returns {{ label: string, watchUrl: string } | null}
 */
export function normalizeYoutubeTarget(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;

  // Full URL forms: youtube.com/watch?v=ID, youtu.be/ID, youtube.com/live/ID, youtube.com/@handle(/live)
  if (/^https?:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      const host = u.hostname.replace(/^www\./i, '').toLowerCase();
      if (host === 'youtu.be') {
        const id = u.pathname.replace(/^\/+/, '').split('/')[0];
        if (id) return { label: id, watchUrl: `https://www.youtube.com/watch?v=${encodeURIComponent(id)}` };
      }
      if (host === 'youtube.com' || host === 'm.youtube.com') {
        const v = u.searchParams.get('v');
        if (v) return { label: v, watchUrl: `https://www.youtube.com/watch?v=${encodeURIComponent(v)}` };
        const liveM = u.pathname.match(/^\/live\/([a-zA-Z0-9_-]{6,})/);
        if (liveM) return { label: liveM[1], watchUrl: `https://www.youtube.com/watch?v=${encodeURIComponent(liveM[1])}` };
        const handleM = u.pathname.match(/^\/(@[^/]+)/);
        if (handleM) return { label: handleM[1], watchUrl: `https://www.youtube.com/${handleM[1]}/live` };
        const chanM = u.pathname.match(/^\/channel\/(UC[a-zA-Z0-9_-]+)/);
        if (chanM) return { label: chanM[1], watchUrl: `https://www.youtube.com/channel/${chanM[1]}/live` };
      }
    } catch {
      return null;
    }
    return null;
  }

  // Raw 11-char video ID
  if (/^[a-zA-Z0-9_-]{11}$/.test(s)) {
    return { label: s, watchUrl: `https://www.youtube.com/watch?v=${encodeURIComponent(s)}` };
  }
  // Channel ID
  if (/^UC[a-zA-Z0-9_-]{18,}$/.test(s)) {
    return { label: s, watchUrl: `https://www.youtube.com/channel/${encodeURIComponent(s)}/live` };
  }
  // Handle (@name or bare name)
  const handle = s.startsWith('@') ? s : '@' + s;
  return { label: handle, watchUrl: `https://www.youtube.com/${encodeURIComponent(handle).replace('%40', '@')}/live` };
}

/**
 * Extract InnerTube API key, client version, and initial live chat continuation token from HTML.
 * @param {string} html
 * @returns {{ apiKey: string, clientVersion: string, continuation: string } | null}
 */
export function extractYoutubeBootstrap(html) {
  const src = String(html || '');
  const keyM = src.match(/"INNERTUBE_API_KEY"\s*:\s*"([^"]+)"/);
  const verM = src.match(/"INNERTUBE_CLIENT_VERSION"\s*:\s*"([^"]+)"/);
  // Find live chat continuation inside liveChatRenderer or reloadContinuationData
  const chatScopeIdx = src.indexOf('liveChatRenderer');
  const searchSlice = chatScopeIdx >= 0 ? src.slice(chatScopeIdx, chatScopeIdx + 12000) : src;
  const contM =
    searchSlice.match(/"continuation"\s*:\s*"([^"]{20,})"/) ||
    src.match(/"reloadContinuationData"\s*:\s*\{\s*"continuation"\s*:\s*"([^"]{20,})"/);

  if (!keyM || !contM) return null;
  return {
    apiKey: keyM[1],
    clientVersion: (verM && verM[1]) || '2.20250101.00.00',
    continuation: contM[1],
  };
}

function flattenRuns(msgObj) {
  if (!msgObj) return '';
  if (typeof msgObj.simpleText === 'string') return msgObj.simpleText;
  if (!Array.isArray(msgObj.runs)) return '';
  return msgObj.runs
    .map((r) => {
      if (typeof r.text === 'string') return r.text;
      if (r.emoji && Array.isArray(r.emoji.shortcuts) && r.emoji.shortcuts[0]) return r.emoji.shortcuts[0];
      if (r.emoji && r.emoji.emojiId) return r.emoji.emojiId;
      return '';
    })
    .join('');
}

function parseSuperChatCoins(amountText) {
  const numM = String(amountText || '').replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
  if (!numM) return 100;
  // Rough 100 diamonds per $1 equivalent so rules/goals react sensibly
  return Math.max(10, Math.round(Number(numM[1]) * 100));
}

/**
 * Parse a get_live_chat InnerTube JSON response into normalized SHOWDECK events + next continuation.
 * @param {object} json
 * @param {number} [ts]
 * @returns {{ events: object[], nextContinuation: string | null, timeoutMs: number }}
 */
export function parseYoutubeChatActions(json, ts = Date.now()) {
  const out = { events: [], nextContinuation: null, timeoutMs: 2500 };
  if (!json || typeof json !== 'object') return out;
  const chatCont = json.continuationContents && json.continuationContents.liveChatContinuation;
  if (!chatCont || typeof chatCont !== 'object') return out;

  // Next continuation + polling interval
  const conts = Array.isArray(chatCont.continuations) ? chatCont.continuations : [];
  for (const c of conts) {
    const data = c.invalidationContinuationData || c.timedContinuationData || c.reloadContinuationData;
    if (data && data.continuation) {
      out.nextContinuation = data.continuation;
      if (Number.isFinite(Number(data.timeoutMs))) {
        out.timeoutMs = Math.max(1500, Math.min(10000, Number(data.timeoutMs)));
      }
      break;
    }
  }

  const actions = Array.isArray(chatCont.actions) ? chatCont.actions : [];
  for (const act of actions) {
    const item = act && act.addChatItemAction && act.addChatItemAction.item;
    if (!item || typeof item !== 'object') continue;

    if (item.liveChatTextMessageRenderer) {
      const r = item.liveChatTextMessageRenderer;
      const user = (r.authorName && r.authorName.simpleText) || 'YouTube Viewer';
      const text = flattenRuns(r.message).trim();
      if (text) {
        out.events.push({
          type: 'comment',
          platform: 'youtube',
          user,
          text,
          ts,
        });
      }
    } else if (item.liveChatPaidMessageRenderer) {
      const r = item.liveChatPaidMessageRenderer;
      const user = (r.authorName && r.authorName.simpleText) || 'YouTube Supporter';
      const amount = (r.purchaseAmountText && r.purchaseAmountText.simpleText) || 'Super Chat';
      const text = flattenRuns(r.message).trim();
      out.events.push({
        type: 'gift',
        platform: 'youtube',
        user,
        gift: `Super Chat (${amount})`,
        count: 1,
        diamonds: parseSuperChatCoins(amount),
        ...(text ? { text } : {}),
        ts,
      });
      if (text) {
        out.events.push({ type: 'comment', platform: 'youtube', user, text: `[${amount}] ${text}`, ts });
      }
    } else if (item.liveChatPaidStickerRenderer) {
      const r = item.liveChatPaidStickerRenderer;
      const user = (r.authorName && r.authorName.simpleText) || 'YouTube Supporter';
      const amount = (r.purchaseAmountText && r.purchaseAmountText.simpleText) || 'Super Sticker';
      out.events.push({
        type: 'gift',
        platform: 'youtube',
        user,
        gift: `Super Sticker (${amount})`,
        count: 1,
        diamonds: parseSuperChatCoins(amount),
        ts,
      });
    } else if (item.liveChatMembershipItemRenderer) {
      const r = item.liveChatMembershipItemRenderer;
      const user = (r.authorName && r.authorName.simpleText) || 'New Member';
      out.events.push({
        type: 'subscribe',
        platform: 'youtube',
        user,
        count: 1,
        ts,
      });
    }
  }

  return out;
}

/**
 * Connect to a live YouTube stream's chat (anonymous, read-only, zero API keys).
 * @param {string} target  @handle, channel ID, video ID, or YouTube Live URL
 * @param {{ emit: (ev: object) => void, status?: (s: string) => void }} opts
 */
export async function connectYoutube(target, { emit, status, fetchImpl = fetch } = {}) {
  const parsed = normalizeYoutubeTarget(target);
  if (!parsed) throw new Error('Enter a YouTube @handle, video ID, or Live URL');

  const pageRes = await fetchImpl(parsed.watchUrl, {
    headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'en-US,en;q=0.9' },
  });
  if (!pageRes.ok) {
    throw new Error(`YouTube page lookup failed (HTTP ${pageRes.status})`);
  }
  const html = await pageRes.text();
  const boot = extractYoutubeBootstrap(html);
  if (!boot) {
    throw new Error(`No active YouTube Live chat found for "${parsed.label}" (make sure the stream is live with chat enabled)`);
  }

  let continuation = boot.continuation;
  let closed = false;
  let timer = null;
  let activeAbort = null;
  let firstPoll = true;

  status?.('connected');

  async function poll() {
    if (closed || !continuation) return;
    activeAbort = typeof AbortController === 'function' ? new AbortController() : null;
    try {
      const res = await fetchImpl(
        `https://www.youtube.com/youtubei/v1/live_chat/get_live_chat?key=${encodeURIComponent(boot.apiKey)}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': USER_AGENT,
          },
          ...(activeAbort ? { signal: activeAbort.signal } : {}),
          body: JSON.stringify({
            context: {
              client: {
                clientName: 'WEB',
                clientVersion: boot.clientVersion,
              },
            },
            continuation,
          }),
        }
      );
      if (closed) return;
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      if (closed) return;
      const parsedChat = parseYoutubeChatActions(data);
      // Skip emitting historical backlog on the very first poll so old chat doesn't trigger rules
      if (!firstPoll) {
        for (const ev of parsedChat.events) {
          if (closed) return;
          emit(ev);
        }
      }
      firstPoll = false;
      if (closed) return;
      if (parsedChat.nextContinuation) {
        continuation = parsedChat.nextContinuation;
        status?.('connected');
        if (!closed) timer = setTimeout(poll, parsedChat.timeoutMs);
      } else {
        status?.('disconnected');
      }
    } catch {
      if (closed) return;
      status?.('reconnecting');
      timer = setTimeout(poll, 4500);
    } finally {
      activeAbort = null;
    }
  }

  timer = setTimeout(poll, 300);

  return {
    channel: parsed.label,
    disconnect() {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      try { activeAbort?.abort(); } catch { /* ignore */ }
      status?.('disconnected');
    },
  };
}
