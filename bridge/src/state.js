// BACKSTAGE — shared bridge state store (syncs app UI <-> OBS browser sources).
//
// OBS's embedded browser has an isolated localStorage profile and cannot read
// the creator's Chrome/Safari settings. Storing brand, goal, games, and
// featured comment here (and broadcasting updates over /events) lets both
// the app and OBS stay instantaneously in sync, persisted to a single local
// JSON file next to the bridge.
//
// Pure & testable when filePath is omitted.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const FEATURED_USER_CAP = 80;
const FEATURED_TEXT_CAP = 300;
const MAX_BOARD = 60;
const GAME_IDS = ['none', 'likerace', 'giftdrop'];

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

export const DEFAULT_STATE = {
  brand: DEFAULT_BRAND,
  goal: { target: 5000 },
  games: { game: 'none', likeGoal: 1000, board: 10 },
  featured: null,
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

export function sanitizeFeatured(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const text = String(raw.text ?? '').slice(0, FEATURED_TEXT_CAP);
  if (!text) return null;
  return {
    user: String(raw.user ?? '').slice(0, FEATURED_USER_CAP),
    text,
    ts: Number.isFinite(Number(raw.ts)) ? Number(raw.ts) : Date.now(),
  };
}

export function sanitizeState(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    brand: sanitizeBrand(r.brand),
    goal: sanitizeGoal(r.goal),
    games: sanitizeGames(r.games),
    featured: sanitizeFeatured(r.featured),
  };
}

/**
 * Create a bridge state store. When filePath is given, loads any existing
 * JSON on startup and saves changes to disk.
 * @param {{ filePath?: string }} [opts]
 */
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

  function persist() {
    if (!filePath) return;
    try {
      // Do not persist transient featured comment across restarts; keep brand/goal/games.
      const onDisk = { brand: state.brand, goal: state.goal, games: state.games };
      writeFileSync(filePath, JSON.stringify(onDisk, null, 2) + '\n', 'utf8');
    } catch {
      // non-fatal disk write error — in-memory state still works
    }
  }

  return {
    get() {
      return deepClone(state);
    },
    patch(partial) {
      if (!partial || typeof partial !== 'object') return this.get();
      if ('brand' in partial) state.brand = sanitizeBrand(partial.brand);
      if ('goal' in partial) state.goal = sanitizeGoal(partial.goal);
      if ('games' in partial) state.games = sanitizeGames(partial.games);
      if ('featured' in partial) {
        state.featured = partial.featured ? sanitizeFeatured(partial.featured) : null;
      }
      persist();
      return this.get();
    },
    setFeatured(user, text) {
      state.featured = {
        user: String(user ?? '').slice(0, FEATURED_USER_CAP),
        text: String(text ?? '').slice(0, FEATURED_TEXT_CAP),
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
