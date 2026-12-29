// SHOWDECK — Pure Viewer Points, Ranks & Rewards (Loyalty) Engine.
//
// Zero DOM, zero I/O — shared cleanly between bridge/src/loyalty.js (persisted
// on disk in showdeck-loyalty.json) and unit tests in bridge/tests/.

export const DEFAULT_LOYALTY_CONFIG = {
  enabled: true,
  pointsPerComment: 5,
  pointsPerLike: 0.1,
  pointsPerFollow: 50,
  pointsPerSub: 250,
  pointsPerDiamond: 2,
  commentCooldownSec: 15,
  ranks: [
    { name: 'Newcomer', minPoints: 0, color: '#9ca3af' },
    { name: 'Regular', minPoints: 100, color: '#38bdf8' },
    { name: 'VIP', minPoints: 500, color: '#3dd68c' },
    { name: 'Superfan', minPoints: 1500, color: '#f5b942' },
    { name: 'Legend', minPoints: 5000, color: '#e63946' },
  ],
  rewards: [
    { id: 'hydrate', name: 'Hydrate Check', cost: 100, action: 'alert', alertText: '{user} redeemed Hydrate Check!' },
    { id: 'shoutout', name: 'On-Stream Shoutout', cost: 250, action: 'alert', alertText: 'BIG SHOUTOUT to {user}!' },
    { id: 'spin', name: 'Spin the Wheel', cost: 500, action: 'wheel', alertText: '{user} redeemed a Wheel Spin!' },
  ],
};

export const MAX_REWARDS = 24;
export const REWARD_ID_MAX = 28;
export const SUPPORTED_REWARD_ACTIONS = ['alert', 'wheel', 'none'];
const POINTS_PRECISION = 1_000_000;

export function normalizeRewardId(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '')
    .slice(0, REWARD_ID_MAX);
}

function roundPoints(n) {
  return Math.round(Math.max(0, Number(n) || 0) * POINTS_PRECISION) / POINTS_PRECISION;
}

function clone(v) {
  return JSON.parse(JSON.stringify(v));
}

export function sanitizeLoyaltyConfig(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const num = (v, def, min = 0) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= min ? n : def;
  };
  const ranks = Array.isArray(r.ranks) && r.ranks.length > 0
    ? r.ranks
        .filter((x) => x && typeof x === 'object' && String(x.name || '').trim())
        .slice(0, 12)
        .map((x) => ({
          name: String(x.name).trim().slice(0, 32),
          minPoints: Math.max(0, Math.floor(Number(x.minPoints) || 0)),
          color: typeof x.color === 'string' && /^#[0-9a-f]{6}$/i.test(x.color) ? x.color : '#38bdf8',
        }))
        .sort((a, b) => a.minPoints - b.minPoints)
    : clone(DEFAULT_LOYALTY_CONFIG.ranks);

  const seenIds = new Set();
  const rewards = Array.isArray(r.rewards)
    ? r.rewards
        .filter((x) => {
          if (!x || typeof x !== 'object' || !String(x.id || x.name || '').trim()) return false;
          if (x.action !== undefined && !SUPPORTED_REWARD_ACTIONS.includes(x.action)) return false;
          return true;
        })
        .reduce((acc, x) => {
          if (acc.length >= MAX_REWARDS) return acc;
          const id = normalizeRewardId(x.id || x.name) || 'reward';
          if (seenIds.has(id)) return acc;
          seenIds.add(id);
          acc.push({
            id,
            name: String(x.name || x.id).trim().slice(0, 48),
            cost: Math.max(1, Math.floor(Number(x.cost) || 100)),
            action: SUPPORTED_REWARD_ACTIONS.includes(x.action) ? x.action : 'alert',
            alertText: String(x.alertText || '{user} redeemed ' + (x.name || id) + '!').slice(0, 180),
          });
          return acc;
        }, [])
    : clone(DEFAULT_LOYALTY_CONFIG.rewards);

  return {
    enabled: r.enabled !== false,
    pointsPerComment: num(r.pointsPerComment, DEFAULT_LOYALTY_CONFIG.pointsPerComment),
    pointsPerLike: num(r.pointsPerLike, DEFAULT_LOYALTY_CONFIG.pointsPerLike),
    pointsPerFollow: num(r.pointsPerFollow, DEFAULT_LOYALTY_CONFIG.pointsPerFollow),
    pointsPerSub: num(r.pointsPerSub, DEFAULT_LOYALTY_CONFIG.pointsPerSub),
    pointsPerDiamond: num(r.pointsPerDiamond, DEFAULT_LOYALTY_CONFIG.pointsPerDiamond),
    commentCooldownSec: Math.floor(num(r.commentCooldownSec, DEFAULT_LOYALTY_CONFIG.commentCooldownSec)),
    ranks: ranks.length ? ranks : clone(DEFAULT_LOYALTY_CONFIG.ranks),
    rewards,
  };
}

/**
 * Resolve the highest rank a viewer qualifies for at a given point total.
 */
export function rankForPoints(points, ranks = DEFAULT_LOYALTY_CONFIG.ranks) {
  const p = Math.max(0, Number(points) || 0);
  let best = ranks[0] || { name: 'Newcomer', minPoints: 0, color: '#9ca3af' };
  for (const r of ranks) {
    if (p >= r.minPoints) best = r;
  }
  return best;
}

/**
 * Create a pure in-memory Loyalty engine (can hydrate from / serialize to JSON).
 */
export function makeLoyaltyEngine(initial = {}) {
  let config = sanitizeLoyaltyConfig(initial.config);
  const viewers = new Map(); // lowerUser -> { user, platform, points, messages, gifts, diamonds, lastCommentTs, lastSeenTs }
  const redemptions = Array.isArray(initial.redemptions) ? clone(initial.redemptions).slice(0, 60) : [];

  if (initial.viewers && typeof initial.viewers === 'object') {
    const entries = Array.isArray(initial.viewers) ? initial.viewers : Object.values(initial.viewers);
    for (const v of entries) {
      if (!v || !v.user) continue;
      const key = String(v.user).trim().toLowerCase();
      if (!key) continue;
      viewers.set(key, {
        user: String(v.user).trim().slice(0, 80),
        platform: String(v.platform || 'tiktok').slice(0, 24),
        points: roundPoints(v.points),
        messages: Math.max(0, Math.floor(Number(v.messages) || 0)),
        gifts: Math.max(0, Math.floor(Number(v.gifts) || 0)),
        diamonds: Math.max(0, Math.floor(Number(v.diamonds) || 0)),
        lastCommentTs: Number(v.lastCommentTs) || 0,
        lastSeenTs: Number(v.lastSeenTs) || 0,
      });
    }
  }

  // Cache the first 100 rows of a stable full sort, by reference. The
  // bridge requests 50 or 100 and always decorates them with current ranks.
  const capacity = 100;
  const compare = (a, b) =>
    b.points - a.points || b.diamonds - a.diamonds || a.user.localeCompare(b.user);
  let leaders = null;

  function updateLeaders(v, delta = 0) {
    if (!leaders) return;
    const old = leaders.indexOf(v);
    if (delta < 0) {
      // Only a demoted leader can bring an unknown replacement into the list.
      if (old !== -1) leaders = null;
      return;
    }
    if (old !== -1) leaders.splice(old, 1);
    const i = leaders.findIndex(other => compare(v, other) <= 0);
    if (i !== -1 && compare(v, leaders[i]) === 0) {
      // Different names can collate equally. Let Map order break the tie.
      leaders = null;
      return;
    }
    if (i !== -1) leaders.splice(i, 0, v);
    else if (leaders.length < capacity) leaders.push(v);
    if (leaders.length > capacity) leaders.pop();
  }

  function changePoints(v, delta) {
    v.points = roundPoints(v.points + delta);
    updateLeaders(v, delta);
  }

  function getOrCreate(user, platform = 'tiktok', now = Date.now()) {
    const clean = String(user || '').trim().slice(0, 80);
    if (!clean) return null;
    const key = clean.toLowerCase();
    let v = viewers.get(key);
    if (!v) {
      v = { user: clean, platform: String(platform || 'tiktok'), points: 0, messages: 0, gifts: 0, diamonds: 0, lastCommentTs: 0, lastSeenTs: now };
      viewers.set(key, v);
      updateLeaders(v);
    } else {
      v.lastSeenTs = now;
      if (platform) v.platform = String(platform);
    }
    return v;
  }

  function decorate(v) {
    const pts = Math.floor(v.points);
    const rank = rankForPoints(pts, config.ranks);
    return {
      user: v.user,
      platform: v.platform,
      points: pts,
      rank: rank.name,
      rankColor: rank.color,
      messages: v.messages,
      gifts: v.gifts,
      diamonds: v.diamonds,
      lastSeenTs: v.lastSeenTs,
    };
  }

  /**
   * Process an incoming stream event. Awards points and handles !redeem / !points commands.
   * @returns {{ earned: number, redemption?: object, rankUp?: object, pointsQuery?: object }}
   */
  function onEvent(ev, now = Date.now()) {
    const res = { earned: 0, changed: false };
    if (!config.enabled || !ev || typeof ev !== 'object') return res;
    if (ev.type === 'system') return res;
    const v = getOrCreate(ev.user, ev.platform || 'tiktok', now);
    if (!v) return res;

    const prevRank = rankForPoints(Math.floor(v.points), config.ranks);

    if (ev.type === 'comment') {
      v.messages += 1;
      const text = String(ev.text || '').trim();
      const redeemM = text.match(/^!redeem\s+([a-z0-9_-]+)/i);
      if (redeemM) {
        const out = redeem(v.user, redeemM[1], now);
        if (out.ok) {
          res.redemption = out.redemption;
          res.changed = true;
        }
        return res;
      }
      if (/^!(points|rank)\b/i.test(text)) {
        res.pointsQuery = decorate(v);
        return res;
      }
      const cdMs = config.commentCooldownSec * 1000;
      if (!v.lastCommentTs || now - v.lastCommentTs >= cdMs) {
        v.lastCommentTs = now;
        res.earned = config.pointsPerComment;
      }
    } else if (ev.type === 'like') {
      const pts = (Number(ev.count) || 0) * config.pointsPerLike;
      if (pts > 0) res.earned = pts;
    } else if (ev.type === 'follow') {
      res.earned = config.pointsPerFollow;
    } else if (ev.type === 'subscribe') {
      const mult = Math.max(1, Number(ev.count) || 1);
      res.earned = config.pointsPerSub * mult;
    } else if (ev.type === 'gift') {
      const d = Math.max(0, Number(ev.diamonds) || 0);
      v.gifts += 1;
      v.diamonds += d;
      res.earned = d * config.pointsPerDiamond;
    }

    // A zero-point gift still changes gift totals and the diamond tie-breaker.
    if (res.earned > 0 || ev.type === 'gift') {
      changePoints(v, res.earned);
      res.changed = true;
    }
    const nextRank = rankForPoints(Math.floor(v.points), config.ranks);
    if (nextRank.minPoints > prevRank.minPoints) {
      res.rankUp = { user: v.user, platform: v.platform, rank: nextRank.name, color: nextRank.color, points: Math.floor(v.points) };
    }
    return res;
  }

  function adjustPoints(user, delta, platform = 'tiktok', now = Date.now()) {
    const v = getOrCreate(user, platform, now);
    if (!v) return null;
    changePoints(v, Number(delta) || 0);
    return decorate(v);
  }

  function redeem(user, rewardIdOrName, now = Date.now()) {
    const key = String(user || '').trim().toLowerCase();
    const v = viewers.get(key);
    const target = String(rewardIdOrName || '').trim().toLowerCase();
    const reward = config.rewards.find(
      (r) => r.id.toLowerCase() === target || r.name.toLowerCase() === target
    );
    if (!reward) return { ok: false, error: 'Reward not found' };
    if (!SUPPORTED_REWARD_ACTIONS.includes(reward.action)) {
      return { ok: false, error: 'Unsupported reward action: ' + reward.action };
    }
    if (!v || Math.floor(v.points) < reward.cost) {
      return { ok: false, error: 'Not enough points', needed: reward.cost, have: v ? Math.floor(v.points) : 0 };
    }
    changePoints(v, -reward.cost);
    const alertText = reward.alertText
      .replace(/\{user\}/gi, v.user)
      .replace(/\{reward\}/gi, reward.name)
      .replace(/\{cost\}/gi, String(reward.cost));
    const entry = {
      id: String(now) + '-' + Math.floor(Math.random() * 10000),
      user: v.user,
      platform: v.platform,
      rewardId: reward.id,
      rewardName: reward.name,
      cost: reward.cost,
      action: reward.action,
      alertText,
      ts: now,
    };
    redemptions.unshift(entry);
    if (redemptions.length > 60) redemptions.length = 60;
    return { ok: true, redemption: entry, viewer: decorate(v) };
  }

  function setConfig(patch) {
    config = sanitizeLoyaltyConfig({ ...config, ...(patch || {}) });
    return clone(config);
  }

  function topViewers(limit = 50) {
    const count = Math.max(1, limit);
    if (!leaders || count > capacity) {
      const sorted = Array.from(viewers.values()).sort(compare);
      leaders = sorted.slice(0, capacity);
      return sorted.slice(0, count).map(decorate);
    }
    return leaders.slice(0, count).map(decorate);
  }

  function snapshot(limit = 50) {
    return {
      config: clone(config),
      totalViewers: viewers.size,
      topViewers: topViewers(limit),
      recentRedemptions: clone(redemptions.slice(0, 20)),
    };
  }

  function serialize() {
    return {
      config: clone(config),
      viewers: Array.from(viewers.values()),
      redemptions: clone(redemptions),
    };
  }

  function resetViewers() {
    viewers.clear();
    leaders = null;
    redemptions.length = 0;
  }

  return { onEvent, adjustPoints, redeem, setConfig, topViewers, snapshot, serialize, resetViewers };
}
