// SHOWDECK — Pure Stream Analytics & Multi-Session History Summarizer.
//
// Reads parsed JSONL session logs (name + raw lines) and computes lifetime
// totals, per-stream trends, hype-spike peaks, platform mix, best streaming
// hours, and top recurring viewers & gifters. Zero DOM, zero I/O, node-testable.

/**
 * Summarize a single session JSONL text into structured metrics.
 * @param {string} name  filename, e.g. '2026-12-18-stuie.jsonl'
 * @param {string} text  raw JSONL contents
 */
export function parseSessionSummary(name, text) {
  const lines = String(text || '').split(/\r?\n/);
  let diamonds = 0;
  let likes = 0;
  let follows = 0;
  let shares = 0;
  let subs = 0;
  let comments = 0;
  let firstTs = Infinity;
  let lastTs = 0;
  const users = new Set();
  const platforms = {};
  const minuteBuckets = new Map();
  const hourCounts = new Map();
  const userTotals = new Map(); // lower -> { user, platform, diamonds, comments, likes, follows }

  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    let ev;
    try { ev = JSON.parse(trimmed); } catch { continue; }
    if (!ev || typeof ev !== 'object' || typeof ev.type !== 'string' || ev.type === 'system') continue;

    const ts = Number(ev.ts) || 0;
    if (ts > 0) {
      if (ts < firstTs) firstTs = ts;
      if (ts > lastTs) lastTs = ts;
      const minKey = Math.floor(ts / 60000);
      minuteBuckets.set(minKey, (minuteBuckets.get(minKey) || 0) + 1);
      const hr = new Date(ts).getHours();
      hourCounts.set(hr, (hourCounts.get(hr) || 0) + 1);
    }

    const plat = String(ev.platform || 'tiktok').toLowerCase();
    platforms[plat] = (platforms[plat] || 0) + 1;

    const uName = String(ev.user || '').trim();
    const uKey = uName.toLowerCase();
    let uRec = null;
    if (uKey) {
      users.add(uKey);
      uRec = userTotals.get(uKey);
      if (!uRec) {
        uRec = { user: uName, platform: plat, diamonds: 0, comments: 0, likes: 0, follows: 0 };
        userTotals.set(uKey, uRec);
      }
    }

    switch (ev.type) {
      case 'gift': {
        const d = Math.max(0, Number(ev.diamonds) || 0);
        diamonds += d;
        if (uRec) uRec.diamonds += d;
        break;
      }
      case 'like': {
        const c = Math.max(0, Number(ev.count) || 0);
        likes += c;
        if (uRec) uRec.likes += c;
        break;
      }
      case 'follow':
        follows += 1;
        if (uRec) uRec.follows += 1;
        break;
      case 'share':
        shares += 1;
        break;
      case 'subscribe':
        subs += Math.max(1, Number(ev.count) || 1);
        break;
      case 'comment':
        comments += 1;
        if (uRec) uRec.comments += 1;
        break;
      default:
        break;
    }
  }

  let peakPerMin = 0;
  for (const cnt of minuteBuckets.values()) {
    if (cnt > peakPerMin) peakPerMin = cnt;
  }

  const durationSec = firstTs < Infinity && lastTs >= firstTs ? Math.round((lastTs - firstTs) / 1000) : 0;
  return {
    name,
    startedAt: firstTs < Infinity ? firstTs : 0,
    durationSec,
    diamonds,
    likes,
    follows,
    shares,
    subs,
    comments,
    uniqueUsers: users.size,
    peakPerMin,
    platforms,
    hourCounts: Object.fromEntries(hourCounts),
    userTotals: Array.from(userTotals.values()),
  };
}

/**
 * Aggregate an array of { name, text } session files into a complete dashboard summary.
 * @param {Array<{ name: string, text: string }>} files
 */
export function summarizeSessions(files = []) {
  const aggregate = makeSessionAggregate();
  for (const f of files) {
    if (f?.name) aggregate.add(parseSessionSummary(f.name, f.text));
  }
  return aggregate.finish();
}

// Fold one parsed log at a time so large histories need not stay in memory.
export function makeSessionAggregate() {
  const sessions = [];
  const totals = {
    streams: 0,
    durationSec: 0,
    diamonds: 0,
    likes: 0,
    follows: 0,
    shares: 0,
    subs: 0,
    comments: 0,
    uniqueUsers: 0,
    peakPerMin: 0,
  };
  const globalPlatforms = {};
  const globalUsers = new Map();
  const byHour = new Array(24).fill(0);

  function add(s) {
    const totalEvents = s.comments + s.follows + s.shares + s.subs + (s.diamonds > 0 ? 1 : 0) + (s.likes > 0 ? 1 : 0);
    if (totalEvents === 0 && s.uniqueUsers === 0) return;

    sessions.push({
      name: s.name,
      startedAt: s.startedAt,
      durationSec: s.durationSec,
      diamonds: s.diamonds,
      likes: s.likes,
      follows: s.follows,
      subs: s.subs,
      comments: s.comments,
      uniqueUsers: s.uniqueUsers,
      peakPerMin: s.peakPerMin,
      platforms: s.platforms,
    });

    totals.streams += 1;
    totals.durationSec += s.durationSec;
    totals.diamonds += s.diamonds;
    totals.likes += s.likes;
    totals.follows += s.follows;
    totals.shares += s.shares;
    totals.subs += s.subs;
    totals.comments += s.comments;
    if (s.peakPerMin > totals.peakPerMin) totals.peakPerMin = s.peakPerMin;

    for (const [p, cnt] of Object.entries(s.platforms)) {
      globalPlatforms[p] = (globalPlatforms[p] || 0) + cnt;
    }
    for (const [hr, cnt] of Object.entries(s.hourCounts)) {
      const h = Number(hr);
      if (h >= 0 && h < 24) byHour[h] += cnt;
    }
    for (const u of s.userTotals) {
      const k = u.user.toLowerCase();
      const prev = globalUsers.get(k) || { user: u.user, platform: u.platform, diamonds: 0, comments: 0, likes: 0, streams: 0 };
      prev.diamonds += u.diamonds;
      prev.comments += u.comments;
      prev.likes += u.likes;
      prev.streams += 1;
      globalUsers.set(k, prev);
    }
  }

  function finish() {
    sessions.sort((a, b) => b.startedAt - a.startedAt || b.name.localeCompare(a.name));
    totals.uniqueUsers = globalUsers.size;

    const topGifters = Array.from(globalUsers.values())
      .filter((u) => u.diamonds > 0)
      .sort((a, b) => b.diamonds - a.diamonds)
      .slice(0, 15);

    const topChatters = Array.from(globalUsers.values())
      .sort((a, b) => b.comments - a.comments || b.streams - a.streams)
      .slice(0, 15);

    return {
      totals,
      platforms: globalPlatforms,
      byHour,
      topGifters,
      topChatters,
      sessions: sessions.slice(0, 40),
    };
  }

  return { add, finish };
}
