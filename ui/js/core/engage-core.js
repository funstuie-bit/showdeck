// SHOWDECK — Pure engagement & moderation core (node-testable, zero DOM).
//
// Covers:
//   - Moderation filter (blocked users, blocked words, link blocker)
//   - Live Chat Polls (!vote 1..N or option label, deduped per user)
//   - Giveaway / Raffle Picker (!enter, gifter bonus weight, winner selection)
//   - Spin Wheel weighted slice selection
//   - Subathon / Countdown timer math (follow/sub/diamond time bumps)

const URL_RE = /(?:https?:\/\/|www\.|[a-z0-9-]+\.(?:com|net|org|gg|tv|io|xyz|co|me|ly|ru|cn)\b)/i;

/**
 * Check an event against moderation rules (blocked users, blocked words, links).
 * @param {object} ev
 * @param {{ blockedUsers?: string[], blockedWords?: string[], blockLinks?: boolean }} mod
 * @returns {{ allowed: boolean, reason?: string }}
 */
export function checkModeration(ev, mod = {}) {
  if (!ev || typeof ev !== 'object') return { allowed: false, reason: 'invalid' };
  const user = String(ev.user || '').trim().toLowerCase();
  const users = Array.isArray(mod.blockedUsers) ? mod.blockedUsers : [];
  if (user && users.some((u) => String(u || '').trim().toLowerCase() === user)) {
    return { allowed: false, reason: 'blocked-user' };
  }
  const text = String(ev.text || '');
  if (text) {
    if (mod.blockLinks && URL_RE.test(text)) {
      return { allowed: false, reason: 'blocked-link' };
    }
    const lower = text.toLowerCase();
    const words = Array.isArray(mod.blockedWords) ? mod.blockedWords : [];
    for (const raw of words) {
      const w = String(raw || '').trim().toLowerCase();
      if (w && lower.includes(w)) {
        return { allowed: false, reason: 'blocked-word' };
      }
    }
  }
  return { allowed: true };
}

/**
 * Live Chat Poll engine. Users vote with "!vote 1", "!vote 2", or matching
 * option text; each user gets 1 vote (can change their vote while active).
 */
export function makePoll({ question = '', options = [], initialCounts = null } = {}) {
  const cleanOpts = (Array.isArray(options) ? options : [])
    .map((o) => String(o || '').trim())
    .filter(Boolean)
    .slice(0, 6);
  const baseCounts = cleanOpts.map((_, i) =>
    Array.isArray(initialCounts) ? Math.max(0, Math.floor(Number(initialCounts[i]) || 0)) : 0
  );
  const counts = baseCounts.slice();
  const baseTotal = baseCounts.reduce((acc, n) => acc + n, 0);
  const votesByUser = new Map(); // userLower -> optionIndex
  let active = cleanOpts.length >= 2;

  function onComment(ev) {
    if (!active || !ev || ev.type !== 'comment') return false;
    const user = String(ev.user || '').trim().toLowerCase();
    if (!user) return false;
    const text = String(ev.text || '').trim();
    const m = text.match(/^!vote\s+(.+)$/i);
    if (!m) return false;
    const arg = m[1].trim();
    let idx = -1;
    if (/^\d+$/.test(arg)) {
      const n = Number(arg) - 1;
      if (n >= 0 && n < cleanOpts.length) idx = n;
    } else {
      idx = cleanOpts.findIndex((o) => o.toLowerCase() === arg.toLowerCase());
    }
    if (idx === -1) return false;
    const previous = votesByUser.get(user);
    if (previous === idx) return true;
    if (previous !== undefined) counts[previous]--;
    counts[idx]++;
    votesByUser.set(user, idx);
    return true;
  }

  function snapshot() {
    const total = baseTotal + votesByUser.size;
    return {
      active,
      question: String(question || '').trim(),
      total,
      options: cleanOpts.map((label, i) => ({
        label,
        votes: counts[i],
        pct: total > 0 ? Math.round((counts[i] / total) * 100) : 0,
      })),
    };
  }

  return {
    onComment,
    snapshot,
    stop() { active = false; return snapshot(); },
    isActive: () => active,
  };
}

/**
 * Giveaway / Raffle Picker engine. Deduplicates entrants by username;
 * optionally gives gifters extra weight entries.
 */
export function makeGiveaway({ keyword = '!enter', gifterWeight = 2, initialEntrants = null, initialWinner = null, active: initialActive = true } = {}) {
  const kw = String(keyword || '!enter').trim().toLowerCase();
  const weightBonus = Math.max(1, Math.min(10, Math.floor(Number(gifterWeight) || 1)));
  const entrants = new Map(); // lowerUser -> { user, platform, weight }
  const gifters = new Set();
  let active = Boolean(initialActive);
  let lastWinner = initialWinner && typeof initialWinner === 'object' ? { ...initialWinner } : null;

  if (Array.isArray(initialEntrants)) {
    for (const raw of initialEntrants) {
      const user = typeof raw === 'string' ? raw.trim() : String(raw && raw.user || '').trim();
      if (!user) continue;
      const key = user.toLowerCase();
      if (!entrants.has(key)) {
        entrants.set(key, {
          user,
          platform: (raw && typeof raw === 'object' && raw.platform) || 'tiktok',
          weight: (raw && typeof raw === 'object' && Number(raw.weight) > 1) ? weightBonus : 1,
        });
      }
    }
  }

  function onEvent(ev) {
    if (!active || !ev) return false;
    const user = String(ev.user || '').trim();
    if (!user) return false;
    const key = user.toLowerCase();
    if (ev.type === 'gift') {
      gifters.add(key);
      if (entrants.has(key)) entrants.get(key).weight = weightBonus;
      return false;
    }
    if (ev.type === 'comment') {
      const text = String(ev.text || '').trim().toLowerCase();
      if (text === kw || text.startsWith(kw + ' ')) {
        if (!entrants.has(key)) {
          entrants.set(key, {
            user,
            platform: ev.platform || 'tiktok',
            weight: gifters.has(key) ? weightBonus : 1,
          });
          return true;
        }
      }
    }
    return false;
  }

  function pickWinner(rng = Math.random) {
    const list = Array.from(entrants.values());
    if (list.length === 0) return null;
    const totalW = list.reduce((s, e) => s + e.weight, 0);
    let target = Math.max(0, Math.min(0.999999, rng())) * totalW;
    let picked = list[list.length - 1];
    for (const item of list) {
      target -= item.weight;
      if (target < 0) { picked = item; break; }
    }
    lastWinner = { user: picked.user, platform: picked.platform, ts: Date.now() };
    return lastWinner;
  }

  function snapshot() {
    // Only the preview is capped. Winner selection uses the entire map.
    const preview = [];
    for (const entrant of entrants.values()) {
      preview.push(entrant.user);
      if (preview.length === 50) break;
    }
    return {
      active,
      keyword: kw,
      gifterWeight: weightBonus,
      entrantsCount: entrants.size,
      entrants: preview,
      winner: lastWinner,
    };
  }

  return {
    onEvent,
    pickWinner,
    snapshot,
    stop() { active = false; return snapshot(); },
    clear() { entrants.clear(); lastWinner = null; return snapshot(); },
  };
}

/**
 * Pick a weighted slice index for the Spin Wheel.
 * @param {{ label: string, weight?: number, color?: string }[]} slices
 * @param {() => number} [rng]
 */
export function pickWheelSlice(slices, rng = Math.random) {
  const list = (Array.isArray(slices) ? slices : []).filter((s) => s && s.label);
  if (list.length === 0) return null;
  const total = list.reduce((acc, s) => acc + Math.max(0.1, Number(s.weight) || 1), 0);
  let r = Math.max(0, Math.min(0.999999, rng())) * total;
  for (let i = 0; i < list.length; i++) {
    r -= Math.max(0.1, Number(list[i].weight) || 1);
    if (r < 0) return { index: i, slice: list[i] };
  }
  return { index: list.length - 1, slice: list[list.length - 1] };
}

/**
 * Compute Subathon Timer time-bump in seconds for a stream event.
 */
export function timerBumpForEvent(ev, cfg = {}) {
  if (!ev || typeof ev !== 'object') return 0;
  if (ev.type === 'follow') return Math.max(0, Number(cfg.secPerFollow) || 0);
  if (ev.type === 'subscribe') return Math.max(0, Number(cfg.secPerSub) || 0);
  if (ev.type === 'gift') {
    const d = Math.max(0, Number(ev.diamonds) || 0);
    const rate = Math.max(0, Number(cfg.secPerDiamond) || 0);
    return Math.round(d * rate);
  }
  return 0;
}
