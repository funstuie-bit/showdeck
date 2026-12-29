// SHOWDECK — shared bridge state store (syncs app UI <-> OBS browser sources).
// Pure & testable when filePath is omitted.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const FEATURED_USER_CAP = 80;
const FEATURED_TEXT_CAP = 300;
const MAX_BOARD = 60;
const GAME_IDS = ['none', 'likerace', 'giftdrop', 'wheel', 'timer'];

export const DEFAULT_BRAND = {
  name: '',
  tagline: '',
  accent: '#e63946',
  textColor: '#ffffff',
  logo: null,
  handles: {
    kick: '',
    twitch: '',
    youtube: '',
    tiktok: '',
    facebook: '',
    instagram: '',
  },
};

export const DEFAULT_WHEEL_SLICES = [
  { label: 'Hydrate', weight: 2, color: '#38bdf8' },
  { label: '10 Pushups', weight: 1, color: '#e63946' },
  { label: 'Song Pick', weight: 2, color: '#3dd68c' },
  { label: 'Shoutout', weight: 3, color: '#f5b942' },
  { label: 'Voice FX 2m', weight: 1, color: '#a855f7' },
  { label: 'Bonus Spin!', weight: 1, color: '#ec4899' },
];

export const DEFAULT_STATE = {
  brand: DEFAULT_BRAND,
  goal: { target: 5000 },
  goals: { diamonds: 5000, followers: 50, likes: 10000 },
  games: { game: 'none', likeGoal: 1000, board: 10 },
  featured: null,
  producerCue: null,
  moderation: {
    blockedUsers: [],
    blockedWords: [],
    blockLinks: false,
    featuredAutoHideSec: 12,
  },
  highlights: {
    enabled: true,
    questions: true,
    keywords: [],
    bigGiftDiamonds: 100,
  },
  poll: { active: false, question: '', options: [], total: 0 },
  giveaway: { active: false, keyword: '!enter', gifterWeight: 2, entrantsCount: 0, entrants: [], winner: null },
  wheel: { slices: DEFAULT_WHEEL_SLICES, lastSpin: null },
  timer: {
    running: false,
    remainingSec: 1800,
    endsAt: null,
    label: 'SUBATHON TIMER',
    secPerFollow: 30,
    secPerSub: 300,
    secPerDiamond: 1,
    lastBump: null,
  },
  tts: {
    enabled: true,
    voiceName: '',
    rate: 1,
    pitch: 1,
    maxChars: 180,
    customUrl: '',
  },
};

function deepClone(v) {
  return JSON.parse(JSON.stringify(v));
}

export function sanitizeBrand(raw) {
  const out = deepClone(DEFAULT_BRAND);
  if (!raw || typeof raw !== 'object') return out;
  for (const key of Object.keys(DEFAULT_BRAND)) {
    const val = raw[key];
    if (key === 'handles') {
      const h = val && typeof val === 'object' ? val : {};
      for (const k of Object.keys(DEFAULT_BRAND.handles)) {
        out.handles[k] = typeof h[k] === 'string' ? h[k].slice(0, 100) : '';
      }
    } else if (key === 'logo') {
      out.logo = typeof val === 'string' && val.length <= 400_000 ? val : null;
    } else if (typeof val === 'string') {
      out[key] = val.slice(0, 200);
    }
  }
  return out;
}

export function sanitizeGames(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const likeGoal = Number(r.likeGoal);
  const board = Number(r.board);
  return {
    game: GAME_IDS.includes(r.game) ? r.game : 'none',
    likeGoal: Number.isFinite(likeGoal) && likeGoal > 0 ? Math.floor(likeGoal) : 1000,
    board: Number.isFinite(board) && board > 0 ? Math.min(MAX_BOARD, Math.floor(board)) : 10,
  };
}

export function sanitizeGoal(raw) {
  const t = Number(raw && typeof raw === 'object' ? raw.target : raw);
  return { target: Number.isFinite(t) && t > 0 ? Math.floor(t) : 5000 };
}

export function sanitizeGoals(raw, fallbackDiamonds = 5000) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const pos = (v, def) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : def;
  };
  return {
    diamonds: pos(r.diamonds, fallbackDiamonds),
    followers: pos(r.followers, 50),
    likes: pos(r.likes, 10000),
  };
}

export function sanitizeModeration(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const cleanList = (arr) => (Array.isArray(arr) ? arr : [])
    .map((x) => String(x || '').trim().slice(0, 80))
    .filter(Boolean)
    .slice(0, 200);
  const hide = Number(r.featuredAutoHideSec);
  return {
    blockedUsers: cleanList(r.blockedUsers),
    blockedWords: cleanList(r.blockedWords),
    blockLinks: Boolean(r.blockLinks),
    featuredAutoHideSec: Number.isFinite(hide) && hide >= 0 ? Math.min(300, Math.floor(hide)) : 12,
  };
}

export function sanitizeHighlights(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const keywords = (Array.isArray(r.keywords) ? r.keywords : [])
    .map((x) => String(x || '').trim().slice(0, 60))
    .filter(Boolean)
    .slice(0, 50);
  const big = Number(r.bigGiftDiamonds);
  return {
    enabled: r.enabled !== false,
    questions: r.questions !== false,
    keywords,
    bigGiftDiamonds: Number.isFinite(big) && big >= 1 ? Math.min(1_000_000, Math.floor(big)) : 100,
  };
}

export function sanitizeWheel(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const slices = Array.isArray(r.slices) && r.slices.length > 0
    ? r.slices
        .filter((s) => s && typeof s === 'object' && String(s.label || '').trim())
        .slice(0, 16)
        .map((s, idx) => ({
          label: String(s.label).trim().slice(0, 40),
          weight: Math.max(0.1, Math.min(100, Number(s.weight) || 1)),
          color: typeof s.color === 'string' && /^#[0-9a-f]{6}$/i.test(s.color)
            ? s.color
            : DEFAULT_WHEEL_SLICES[idx % DEFAULT_WHEEL_SLICES.length].color,
        }))
    : deepClone(DEFAULT_WHEEL_SLICES);
  return {
    slices: slices.length ? slices : deepClone(DEFAULT_WHEEL_SLICES),
    lastSpin: r.lastSpin && typeof r.lastSpin === 'object' ? deepClone(r.lastSpin) : null,
  };
}

export function sanitizeTimer(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const num = (v, def, min = 0) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= min ? n : def;
  };
  return {
    running: Boolean(r.running),
    remainingSec: Math.max(0, Math.floor(num(r.remainingSec, 1800))),
    endsAt: Number.isFinite(Number(r.endsAt)) ? Number(r.endsAt) : null,
    label: String(r.label || 'SUBATHON TIMER').slice(0, 50),
    secPerFollow: num(r.secPerFollow, 30),
    secPerSub: num(r.secPerSub, 300),
    secPerDiamond: num(r.secPerDiamond, 1),
    lastBump: r.lastBump && typeof r.lastBump === 'object' ? deepClone(r.lastBump) : null,
  };
}

export function isLoopbackHttpUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return false;
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const h = u.hostname.toLowerCase();
    return h === '127.0.0.1' || h === 'localhost' || h === '::1' || h === '[::1]';
  } catch {
    return false;
  }
}

export function sanitizeTts(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const clamp = (v, lo, hi, def) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : def;
  };
  const url = typeof r.customUrl === 'string' ? r.customUrl.trim() : '';
  return {
    enabled: r.enabled !== false,
    voiceName: typeof r.voiceName === 'string' ? r.voiceName.slice(0, 120) : '',
    rate: clamp(r.rate, 0.5, 2.0, 1),
    pitch: clamp(r.pitch, 0.5, 2.0, 1),
    maxChars: Math.floor(clamp(r.maxChars, 20, 500, 180)),
    customUrl: isLoopbackHttpUrl(url) ? url.slice(0, 200) : '',
  };
}

export function sanitizeFeatured(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const text = String(raw.text ?? '').slice(0, FEATURED_TEXT_CAP);
  if (!text) return null;
  return {
    user: String(raw.user ?? '').slice(0, FEATURED_USER_CAP),
    text,
    platform: typeof raw.platform === 'string' ? raw.platform.slice(0, 20) : '',
    ts: Number.isFinite(Number(raw.ts)) ? Number(raw.ts) : Date.now(),
  };
}

export function sanitizeProducerCue(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const text = String(raw.text ?? '').trim().slice(0, 220);
  if (!text) return null;
  const level = ['info', 'warn', 'urgent'].includes(raw.level) ? raw.level : 'info';
  return {
    text,
    level,
    ts: Number.isFinite(Number(raw.ts)) ? Number(raw.ts) : Date.now(),
  };
}

export function sanitizeState(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const goal = sanitizeGoal(r.goal);
  const goals = sanitizeGoals(r.goals, goal.target);
  return {
    brand: sanitizeBrand(r.brand),
    goal: { target: goals.diamonds },
    goals,
    games: sanitizeGames(r.games),
    featured: sanitizeFeatured(r.featured),
    producerCue: sanitizeProducerCue(r.producerCue),
    moderation: sanitizeModeration(r.moderation),
    highlights: sanitizeHighlights(r.highlights),
    poll: r.poll && typeof r.poll === 'object' ? deepClone(r.poll) : deepClone(DEFAULT_STATE.poll),
    giveaway: r.giveaway && typeof r.giveaway === 'object' ? deepClone(r.giveaway) : deepClone(DEFAULT_STATE.giveaway),
    wheel: sanitizeWheel(r.wheel),
    timer: sanitizeTimer(r.timer),
    tts: sanitizeTts(r.tts),
  };
}

export function makeStateStore({ filePath } = {}) {
  let state = deepClone(DEFAULT_STATE);

  if (filePath && existsSync(filePath)) {
    try {
      const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
      state = sanitizeState(parsed);
    } catch {
      // corrupt file — fall back to defaults
    }
  }

  let retrySave = false;
  function persist(partial) {
    if (!filePath) return;
    try {
      const onDisk = {
        brand: state.brand,
        goal: state.goal,
        goals: state.goals,
        games: state.games,
        moderation: state.moderation,
        highlights: state.highlights,
        wheel: { slices: state.wheel.slices, lastSpin: null },
        timer: {
          running: false,
          remainingSec: state.timer.remainingSec,
          endsAt: null,
          label: state.timer.label,
          secPerFollow: state.timer.secPerFollow,
          secPerSub: state.timer.secPerSub,
          secPerDiamond: state.timer.secPerDiamond,
          lastBump: null,
        },
        tts: state.tts,
      };
      // A vote, giveaway entry, featured message or cue only changes live state.
      // Use the actual saved keys so a mixed patch still persists immediately.
      if (partial && !retrySave && !Object.keys(onDisk).some(key => key in partial)) return;
      writeFileSync(filePath, JSON.stringify(onDisk, null, 2) + '\n', 'utf8');
      retrySave = false;
    } catch {
      retrySave = true; // Retry on the next patch, including live updates.
    }
  }

  return {
    get() {
      // The sanitised logo is a string or null. Share that immutable value
      // without serialising the entire data URL for every live snapshot.
      const copy = deepClone({ ...state, brand: { ...state.brand, logo: null } });
      copy.brand.logo = state.brand.logo;
      return copy;
    },
    patch(partial) {
      if (!partial || typeof partial !== 'object') return this.get();
      if ('brand' in partial) state.brand = sanitizeBrand(partial.brand);
      if ('goal' in partial) {
        state.goal = sanitizeGoal(partial.goal);
        state.goals.diamonds = state.goal.target;
      }
      if ('goals' in partial) {
        state.goals = sanitizeGoals({ ...state.goals, ...partial.goals }, state.goal.target);
        state.goal = { target: state.goals.diamonds };
      }
      if ('games' in partial) state.games = sanitizeGames(partial.games);
      if ('moderation' in partial) state.moderation = sanitizeModeration({ ...state.moderation, ...partial.moderation });
      if ('highlights' in partial) state.highlights = sanitizeHighlights({ ...state.highlights, ...partial.highlights });
      if ('poll' in partial && partial.poll && typeof partial.poll === 'object') {
        state.poll = deepClone(partial.poll);
      }
      if ('giveaway' in partial && partial.giveaway && typeof partial.giveaway === 'object') {
        state.giveaway = deepClone(partial.giveaway);
      }
      if ('wheel' in partial) state.wheel = sanitizeWheel({ ...state.wheel, ...partial.wheel });
      if ('timer' in partial) state.timer = sanitizeTimer({ ...state.timer, ...partial.timer });
      if ('tts' in partial) state.tts = sanitizeTts({ ...state.tts, ...partial.tts });
      if ('featured' in partial) {
        state.featured = partial.featured ? sanitizeFeatured(partial.featured) : null;
      }
      if ('producerCue' in partial) {
        state.producerCue = partial.producerCue ? sanitizeProducerCue(partial.producerCue) : null;
      }
      persist(partial);
      return this.get();
    },
    setFeatured(user, text, platform = '') {
      state.featured = {
        user: String(user ?? '').slice(0, FEATURED_USER_CAP),
        text: String(text ?? '').slice(0, FEATURED_TEXT_CAP),
        ...(platform ? { platform: String(platform).slice(0, 20) } : {}),
        ts: Date.now(),
      };
      return { ...state.featured };
    },
    clearFeatured() {
      state.featured = null;
    },
    getFeatured() {
      return state.featured ? { ...state.featured } : null;
    },
    reset() {
      state = deepClone(DEFAULT_STATE);
      persist();
      return this.get();
    },
  };
}
