// SHOWDECK — Persistent Live Session & Rules Engine Singleton.
//
// Keeps stream counters, multi-platform chat, moderation, polls, giveaways,
// spin wheel, subathon timer, TTS, media library, and rule actions running
// seamlessly across every tool tab — and synced bi-directionally with OBS via /state.

import { emit as busEmit, on as busOn } from '../core/bus.js';
import {
  checkModeration,
  makePoll,
  makeGiveaway,
  pickWheelSlice,
  timerBumpForEvent,
} from '../core/engage-core.js';
import { mergeBattleState } from '../core/highlights-core.js';
import { buildBackupPayload, parseBackupPayload } from '../core/backup-core.js';
import { DEFAULT_WHEEL_SLICES, makeSharedDefaults, sanitizeWheelSlices } from '../core/state-defaults.js';
import * as brandStore from '../store/brand.js';
import { startBridge, onEvent, sendAction, status as bridgeStatus } from './ws.js';
import { newRule, match, apply, applyRules } from './rules.js';
import { makeSounds } from './sounds.js';
import { makeTts } from './tts.js';

const GOAL_KEY = 'showdeck.goal';
const RULES_KEY = 'showdeck.rules';
const GAMES_KEY = 'showdeck.games';
const GOAL_DEFAULT = 5000;
const GAME_IDS = ['none', 'likerace', 'giftdrop', 'wheel', 'timer'];
const FEED_LIMIT = 100;
const ACTION_LOG_LIMIT = 50;

let booted = false;
let sounds = null;
let tts = null;
let alertTimer = null;
let featuredHideTimer = null;
let pollInst = null;
let giveawayInst = null;
let receivedWsHydrate = false;
let receivedLiveEvent = false;

const state = {
  stats: { diamonds: 0, likes: 0, follows: 0, shares: 0, comments: 0, viewers: 0, peakViewers: 0 },
  startedAt: null,
  battle: null,
  latestFollower: null,
  topGifter: { user: null, total: 0 },
  giftTotals: new Map(),
  goalTarget: GOAL_DEFAULT,
  goals: { diamonds: GOAL_DEFAULT, followers: 50, likes: 10000 },
  games: { game: 'none', likeGoal: 1000, board: 10 },
  featured: null,
  producerCue: null,
  activeAlert: null,
  feed: [],
  actionLog: [],
  rules: [],
  media: [], // [{ id, filename, kind, url }]
  ...makeSharedDefaults(),
  wheel: { slices: DEFAULT_WHEEL_SLICES.map((s) => ({ ...s })), lastSpin: null },
  tts: {
    enabled: true,
    voiceName: '',
    rate: 1.05,
    pitch: 1.0,
    maxChars: 180,
    customUrl: '',
  },
  obs: { state: 'disconnected', host: '127.0.0.1', port: 4455, scenes: [], currentScene: '', lastError: null },
  meta: {
    version: '',
    port: 7777,
    mode: 'idle',
    source: 'idle',
    handle: '',
    hasKey: false,
    mockRate: 0.5,
    lastError: null,
    platforms: {
      twitch: { state: 'disconnected', channel: '', error: null },
      kick: { state: 'disconnected', channel: '', error: null },
      youtube: { state: 'disconnected', channel: '', error: null },
    },
  },
  loyalty: { config: null, totalViewers: 0, topViewers: [], recentRedemptions: [] },
  sessions: [],
};

// -- persistence helpers ----------------------------------------------------

function readGoalLocal() {
  try {
    const n = Number(localStorage.getItem(GOAL_KEY));
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : GOAL_DEFAULT;
  } catch {
    return GOAL_DEFAULT;
  }
}

function writeGoalLocal(n) {
  try { localStorage.setItem(GOAL_KEY, String(n)); } catch { /* ignore */ }
}

function sanitizeGames(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const likeGoal = Number(r.likeGoal);
  const board = Number(r.board);
  return {
    game: GAME_IDS.includes(r.game) ? r.game : 'none',
    likeGoal: Number.isFinite(likeGoal) && likeGoal > 0 ? Math.floor(likeGoal) : 1000,
    board: Number.isFinite(board) && board > 0 ? Math.min(60, Math.floor(board)) : 10,
  };
}

export function readGamesLocal() {
  try {
    return sanitizeGames(JSON.parse(localStorage.getItem(GAMES_KEY) || 'null'));
  } catch {
    return sanitizeGames(null);
  }
}

function writeGamesLocal(cfg) {
  try { localStorage.setItem(GAMES_KEY, JSON.stringify(cfg)); } catch { /* ignore */ }
}

function sanitizeRule(raw) {
  const base = newRule();
  return {
    id: typeof raw.id === 'string' && raw.id !== '' ? raw.id : base.id,
    enabled: raw.enabled === false ? false : true,
    when: raw.when && typeof raw.when === 'object' ? { ...raw.when } : base.when,
    then: Array.isArray(raw.then)
      ? raw.then.filter((a) => a && typeof a === 'object' && typeof a.do === 'string')
      : [],
    cooldown: Number.isFinite(Number(raw.cooldown)) ? Number(raw.cooldown) : base.cooldown,
    lastFired: Number.isFinite(Number(raw.lastFired)) ? Number(raw.lastFired) : 0,
  };
}

function readRulesLocal() {
  try {
    const raw = JSON.parse(localStorage.getItem(RULES_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter((r) => r && typeof r === 'object').map(sanitizeRule);
  } catch {
    return [];
  }
}

function writeRulesLocal(rules) {
  try { localStorage.setItem(RULES_KEY, JSON.stringify(rules)); } catch { /* ignore */ }
}

async function postState(partial) {
  if (location.protocol !== 'http:' && location.protocol !== 'https:') {
    return { ok: true, localOnly: true };
  }
  try {
    const res = await fetch('/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify(partial),
    });
    if (res.status !== 204 && !res.ok) {
      return { ok: false, error: 'HTTP ' + res.status };
    }
    return { ok: true, localOnly: false };
  } catch (err) {
    return { ok: false, error: (err && err.message) || 'network error' };
  }
}

function isObsRoute() {
  const r = location.hash.replace(/^#\/?/, '').split('?')[0].trim();
  return r === 'overlay-live' || r === 'monitor';
}

// -- formatting & logging ---------------------------------------------------

export function actionSummary(a) {
  switch (a.do) {
    case 'sound': return 'sound:' + (a.id || '?') + (a.playback ? '[' + a.playback + ']' : '');
    case 'tts': return 'tts:' + (a.text || '');
    case 'alert': return 'alert:' + (a.text || '') + (a.mediaUrl ? ' 🎬' : '') + (a.confetti ? ' 🎉' : '');
    case 'obs': return 'obs scene:' + (a.scene || '?');
    case 'obs-source': return 'obs source:' + (a.source || '?') + (a.seconds ? ` (${a.seconds}s)` : '');
    case 'obs-filter': return 'obs filter:' + (a.filter || '?') + (a.seconds ? ` (${a.seconds}s)` : '');
    case 'wheel': return 'spin wheel';
    case 'goal': return 'goal:+' + (Number(a.amount) || 100);
    case 'keys': return 'keys (disabled)';
    default: return a.do || '?';
  }
}

export function ruleSummary(rule) {
  const w = rule.when || {};
  let when = w.type;
  if (w.name) when += ' ' + w.name;
  if (w.gte !== undefined && w.gte !== null && w.gte !== '') when += ' ≥' + w.gte;
  if (w.command) when += ' "' + w.command + '"';
  const then = (rule.then || []).map(actionSummary).join(' + ') || 'nothing';
  return when + ' → ' + then + ' (cd ' + (rule.cooldown ?? 0) + 's)';
}

function addActionLog(text) {
  const t = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = pad(t.getHours()) + ':' + pad(t.getMinutes()) + ':' + pad(t.getSeconds());
  state.actionLog.unshift({ ts: stamp, text });
  if (state.actionLog.length > ACTION_LOG_LIMIT) state.actionLog.length = ACTION_LOG_LIMIT;
  busEmit('session:updated', { kind: 'actionLog' });
}

function showLocalAlert(payload) {
  state.activeAlert = payload;
  busEmit('session:updated', { kind: 'alert' });
  clearTimeout(alertTimer);
  const secs = Math.max(1, Number(payload.seconds) || 4);
  alertTimer = setTimeout(() => {
    state.activeAlert = null;
    busEmit('session:updated', { kind: 'alert' });
  }, secs * 1000);
}

// -- rule execution ---------------------------------------------------------

function runAction(a, ev) {
  const via = ' — via ' + ((ev && ev.user) || '?');
  switch (a.do) {
    case 'sound': {
      const ok = sounds.play(a.id, typeof a.gain === 'number' ? a.gain : 1, { mode: a.playback });
      addActionLog(
        'sound ' + (a.id || '?') + (a.playback ? ' [' + a.playback + ']' : '') +
        (ok ? '' : ' (click page once to unlock audio)') + via
      );
      break;
    }
    case 'tts': {
      if (state.tts.enabled === false) {
        addActionLog('tts skipped (muted in TTS settings)' + via);
        break;
      }
      const r = tts.speak(a.text, {
        rate: typeof a.rate === 'number' ? a.rate : state.tts.rate,
        pitch: state.tts.pitch,
        voiceName: a.voiceName || state.tts.voiceName,
        maxChars: state.tts.maxChars,
        customUrl: state.tts.customUrl,
      });
      addActionLog('tts "' + (a.text || '') + '"' + (r === 'no-voices' ? ' (no-voices)' : '') + via);
      break;
    }
    case 'alert': {
      const seconds = Math.max(1, Number(a.seconds) || 4);
      const confetti = Boolean(a.confetti || (ev && Number(ev.diamonds) >= 100));
      const payload = {
        do: 'alert',
        text: a.text || '',
        seconds,
        user: (ev && ev.user) || '',
        gift: (ev && ev.gift) || '',
        diamonds: (ev && Number(ev.diamonds)) || 0,
        confetti,
        ...(a.mediaUrl ? { mediaUrl: a.mediaUrl, mediaType: a.mediaType || 'image' } : {}),
      };
      showLocalAlert(payload);
      const forwarded = sendAction(payload);
      addActionLog(
        'alert "' + payload.text + '"' +
        (a.mediaUrl ? ' + media' : '') +
        (forwarded ? ' (sent to OBS)' : ' (local only — bridge offline)') +
        via
      );
      break;
    }
    case 'obs': {
      const ok = sendAction({ do: 'obs', scene: a.scene });
      addActionLog('obs scene → ' + (a.scene || '?') + (ok ? '' : ' (dropped — bridge offline)') + via);
      break;
    }
    case 'obs-source': {
      const ok = sendAction({
        do: 'obs-source',
        scene: a.scene || state.obs.currentScene || '',
        source: a.source || '',
        enabled: a.enabled !== false,
        seconds: Number(a.seconds) || 0,
      });
      addActionLog('obs source "' + (a.source || '?') + '"' + (a.seconds ? ` for ${a.seconds}s` : '') + (ok ? '' : ' (dropped — bridge offline)') + via);
      break;
    }
    case 'obs-filter': {
      const ok = sendAction({
        do: 'obs-filter',
        source: a.source || '',
        filter: a.filter || '',
        enabled: a.enabled !== false,
        seconds: Number(a.seconds) || 0,
      });
      addActionLog('obs filter "' + (a.filter || '?') + '" on ' + (a.source || '?') + (ok ? '' : ' (dropped — bridge offline)') + via);
      break;
    }
    case 'wheel': {
      spinWheel((ev && ev.user) || 'Rule');
      break;
    }
    case 'goal': {
      const bump = Number(a.amount) || (ev && Number(ev.diamonds)) || 100;
      state.stats.diamonds += bump;
      busEmit('session:updated', { kind: 'stats' });
      addActionLog('goal +' + bump + ' diamonds' + via);
      break;
    }
    case 'keys':
      addActionLog('keys disabled in this build: ' + (a.text || '') + via);
      break;
    default:
      addActionLog('unknown action ' + JSON.stringify(a) + via);
  }
}

function handleEvent(ev) {
  if (ev && ev.type === 'viewers') {
    const v = Math.max(0, Math.floor(Number(ev.count) || 0));
    state.stats.viewers = v;
    if (v > state.stats.peakViewers) state.stats.peakViewers = v;
    busEmit('session:updated', { kind: 'stats' });
    return;
  }
  if (ev && ev.type === 'battle') {
    state.battle = mergeBattleState(state.battle, ev);
    busEmit('session:updated', { kind: 'battle' });
    return;
  }

  const mod = checkModeration(ev, state.moderation);
  const enriched = mod.allowed ? ev : { ...ev, _blocked: mod.reason };

  switch (ev.type) {
    case 'gift': {
      const d = Number(ev.diamonds) || 0;
      state.stats.diamonds += d;
      const user = ev.user || 'unknown';
      const total = (state.giftTotals.get(user) || 0) + d;
      state.giftTotals.set(user, total);
      if (total > state.topGifter.total) state.topGifter = { user, total };
      break;
    }
    case 'like':
      state.stats.likes += Number(ev.count) || 0;
      break;
    case 'follow':
      state.stats.follows += 1;
      state.latestFollower = ev.user || 'unknown';
      break;
    case 'share':
      state.stats.shares += 1;
      break;
    case 'comment':
      state.stats.comments += 1;
      break;
  }

  receivedLiveEvent = true;
  state.feed.unshift(enriched);
  if (state.feed.length > FEED_LIMIT) state.feed.length = FEED_LIMIT;

  if (!isObsRoute()) {
    // Moderation gate: blocked users/words/links do not trigger polls, giveaways, or rules.
    if (mod.allowed) {
      if (pollInst && pollInst.isActive() && pollInst.onComment(ev)) {
        state.poll = pollInst.snapshot();
        postState({ poll: state.poll });
        busEmit('session:updated', { kind: 'poll' });
      }
      if (giveawayInst && giveawayInst.onEvent(ev)) {
        state.giveaway = giveawayInst.snapshot();
        postState({ giveaway: state.giveaway });
        busEmit('session:updated', { kind: 'giveaway' });
      }
      if (state.timer.running) {
        const bump = timerBumpForEvent(ev, state.timer);
        if (bump > 0) {
          addTimerSeconds(bump, `${ev.user || 'viewer'} (${ev.type})`);
        }
      }

      const now = Date.now();
      const fired = applyRules(state.rules, ev, now);
      for (const f of fired) {
        for (const a of f.actions) runAction(a, ev);
      }
      for (const rule of state.rules) {
        if (fired.some((f) => f.rule === rule)) continue;
        if (!rule.enabled || !match(rule, ev)) continue;
        if (now - (rule.lastFired || 0) < (Number(rule.cooldown) || 0) * 1000) {
          addActionLog('blocked: cooldown — ' + ruleSummary(rule) + ' — via ' + (ev.user || '?'));
        }
      }
    }
  }

  busEmit('session:updated', { kind: 'event', event: enriched });
}

function applyBridgeState(remote) {
  if (!remote || typeof remote !== 'object') return;
  if (remote.brand) {
    const localBrand = brandStore.get();
    const bridgeHasData = Boolean(
      remote.brand.name || remote.brand.tagline || remote.brand.logo ||
      (remote.brand.accent && remote.brand.accent !== '#e63946') ||
      Object.values(remote.brand.handles || {}).some(Boolean)
    );
    const localHasData = Boolean(
      localBrand.name || localBrand.tagline || localBrand.logo ||
      (localBrand.accent && localBrand.accent !== '#e63946') ||
      Object.values(localBrand.handles || {}).some(Boolean)
    );
    if (bridgeHasData) {
      brandStore.applyRemote(remote.brand);
      busEmit('brand:changed', brandStore.get());
    } else if (localHasData) {
      postState({ brand: localBrand });
    }
  }
  if (remote.goals && typeof remote.goals === 'object') {
    state.goals = { ...state.goals, ...remote.goals };
    state.goalTarget = state.goals.diamonds;
    writeGoalLocal(state.goalTarget);
  } else if (remote.goal && Number.isFinite(Number(remote.goal.target)) && Number(remote.goal.target) > 0) {
    state.goalTarget = Math.floor(Number(remote.goal.target));
    state.goals.diamonds = state.goalTarget;
    writeGoalLocal(state.goalTarget);
  }
  if (remote.games) {
    state.games = sanitizeGames(remote.games);
    writeGamesLocal(state.games);
  }
  if (remote.moderation) {
    state.moderation = { ...state.moderation, ...remote.moderation };
    reapplyFeedModeration();
  }
  if (remote.highlights) state.highlights = { ...state.highlights, ...remote.highlights };
  if (remote.poll) {
    state.poll = remote.poll;
    if (!isObsRoute()) {
      if (remote.poll.active && !pollInst && Array.isArray(remote.poll.options) && remote.poll.options.length >= 2) {
        pollInst = makePoll({
          question: remote.poll.question,
          options: remote.poll.options.map((o) => o.label),
          initialCounts: remote.poll.options.map((o) => Number(o.votes) || 0),
        });
      } else if (!remote.poll.active) {
        pollInst = null;
      }
    }
  }
  if (remote.giveaway) {
    state.giveaway = remote.giveaway;
    if (!isObsRoute()) {
      const g = remote.giveaway;
      const previewList = Array.isArray(g.entrants) ? g.entrants : [];
      const count = Math.max(0, Number(g.entrantsCount) || 0);
      if (g.active && !giveawayInst) {
        if (count <= previewList.length) {
          giveawayInst = makeGiveaway({
            keyword: g.keyword,
            gifterWeight: g.gifterWeight,
            initialEntrants: previewList,
            initialWinner: g.winner || null,
            active: true,
          });
        } else {
          // Entrant list exceeded the 50-name preview and cannot be rebuilt authoritatively after reload.
          state.giveaway = { ...g, active: false };
          postState({ giveaway: state.giveaway });
          addActionLog('giveaway closed after reload (more than 50 entrants could not be restored)');
        }
      } else if (!g.active && !giveawayInst && count > 0 && count <= previewList.length) {
        giveawayInst = makeGiveaway({
          keyword: g.keyword,
          gifterWeight: g.gifterWeight,
          initialEntrants: previewList,
          initialWinner: g.winner || null,
          active: false,
        });
      } else if (!g.active && count === 0) {
        giveawayInst = null;
      }
    }
  }
  if (remote.wheel) state.wheel = remote.wheel;
  if (remote.timer) state.timer = { ...state.timer, ...remote.timer };
  if (remote.tts) state.tts = { ...state.tts, ...remote.tts };
  if ('featured' in remote) state.featured = remote.featured || null;
  if ('producerCue' in remote) state.producerCue = remote.producerCue || null;
  busEmit('session:updated', { kind: 'state' });
}

function hydrateFeedEvent(ev) {
  if (!ev || typeof ev !== 'object') return ev;
  const copy = { ...ev };
  delete copy._blocked;
  const mod = checkModeration(copy, state.moderation);
  return mod.allowed ? copy : { ...copy, _blocked: mod.reason };
}

function reapplyFeedModeration() {
  if (!state.feed.length) return;
  state.feed = state.feed.map(hydrateFeedEvent);
}

function applySessionSnapshot(sess, { replaceFeed = false } = {}) {
  if (!sess || typeof sess !== 'object') return;
  if (sess.stats) state.stats = { ...state.stats, ...sess.stats };
  if ('startedAt' in sess) state.startedAt = sess.startedAt;
  if ('battle' in sess) state.battle = sess.battle;
  if (sess.topGifter) state.topGifter = { ...sess.topGifter };
  if ('latestFollower' in sess) state.latestFollower = sess.latestFollower;

  state.giftTotals.clear();
  if (sess.giftTotals && typeof sess.giftTotals === 'object') {
    for (const [u, tot] of Object.entries(sess.giftTotals)) {
      const n = Number(tot) || 0;
      if (n > 0) state.giftTotals.set(u, n);
    }
  } else {
    if (Array.isArray(sess.recentEvents)) {
      for (const ev of sess.recentEvents) {
        if (ev && ev.type === 'gift') {
          const u = ev.user || 'unknown';
          state.giftTotals.set(u, (state.giftTotals.get(u) || 0) + (Number(ev.diamonds) || 0));
        }
      }
    }
    if (state.topGifter.user && state.topGifter.total > (state.giftTotals.get(state.topGifter.user) || 0)) {
      state.giftTotals.set(state.topGifter.user, state.topGifter.total);
    }
  }

  if (Array.isArray(sess.recentEvents) && (replaceFeed || state.feed.length === 0)) {
    state.feed = sess.recentEvents.slice().reverse().slice(0, FEED_LIMIT).map(hydrateFeedEvent);
  }
}

// -- public API -------------------------------------------------------------

/** Return true when this call started the persistent session. */
export function initSession() {
  if (booted) return false;
  booted = true;

  state.goalTarget = readGoalLocal();
  state.goals.diamonds = state.goalTarget;
  state.games = readGamesLocal();
  state.rules = readRulesLocal();

  sounds = makeSounds();
  tts = makeTts();

  startBridge();
  onEvent(handleEvent);

  busOn('bridge-state', applyBridgeState);
  busOn('obs-status', (obs) => {
    state.obs = { ...state.obs, ...obs };
    busEmit('session:updated', { kind: 'obs' });
  });
  busOn('bridge-meta', (meta) => {
    state.meta = { ...state.meta, ...meta };
    if (meta && meta.liveSession) {
      if ('startedAt' in meta.liveSession) state.startedAt = meta.liveSession.startedAt;
      if ('battle' in meta.liveSession) state.battle = meta.liveSession.battle;
    }
    busEmit('session:updated', { kind: 'meta' });
  });
  busOn('bridge-featured', (item) => {
    state.featured = item || null;
    busEmit('session:updated', { kind: 'featured' });
  });
  busOn('sounds-changed', (list) => {
    sounds.syncCustom(list).then(() => busEmit('session:updated', { kind: 'sounds' }));
  });
  busOn('media-changed', (list) => {
    state.media = Array.isArray(list) ? list : [];
    busEmit('session:updated', { kind: 'media' });
  });
  busOn('bridge-wheel-spin', (spin) => {
    state.wheel.lastSpin = spin;
    busEmit('session:updated', { kind: 'wheel' });
  });
  busOn('loyalty-updated', (loyalty) => {
    state.loyalty = loyalty;
    busEmit('session:updated', { kind: 'loyalty' });
  });
  busOn('session-hydrate', (sess) => {
    if (!sess || typeof sess !== 'object') return;
    receivedWsHydrate = true;
    applySessionSnapshot(sess, { replaceFeed: true });
    busEmit('session:updated', { kind: 'stats' });
  });

  if (location.protocol === 'http:' || location.protocol === 'https:') {
    refreshStatus();
  }
  return true;
}

export async function refreshStatus() {
  try {
    const res = await fetch('/api/status');
    if (!res.ok) return null;
    const data = await res.json();
    state.meta = {
      version: data.version || '',
      port: data.port || 7777,
      mode: data.mode || 'idle',
      source: data.source || 'idle',
      handle: data.handle || '',
      hasKey: Boolean(data.hasKey),
      mockRate: data.mockRate || 0.5,
      lastError: data.lastError || null,
      platforms: data.platforms || state.meta.platforms,
    };
    if (data.obs) state.obs = { ...state.obs, ...data.obs };
    if (Array.isArray(data.sessions)) state.sessions = data.sessions;
    if (Array.isArray(data.media)) state.media = data.media;
    if (data.loyalty) state.loyalty = data.loyalty;
    if (data.state) applyBridgeState(data.state);
    if (data.liveSession && !receivedWsHydrate && !receivedLiveEvent) {
      applySessionSnapshot(data.liveSession, { replaceFeed: false });
    }
    if (Array.isArray(data.sounds)) await sounds.syncCustom(data.sounds);
    busEmit('session:updated', { kind: 'status' });
    return data;
  } catch {
    return null;
  }
}

export function getState() { return state; }

export function getSounds() {
  if (!booted) initSession();
  return sounds;
}

export function getTts() {
  if (!booted) initSession();
  return tts;
}

export function getBridgeStatus() { return bridgeStatus(); }

export function setGoalTarget(n) {
  return setGoals({ diamonds: n }).diamonds;
}

export function setGoals(patch) {
  const next = { ...state.goals };
  for (const k of ['diamonds', 'followers', 'likes']) {
    if (k in patch) {
      const clean = Math.floor(Number(patch[k]));
      if (Number.isFinite(clean) && clean > 0) next[k] = clean;
    }
  }
  state.goals = next;
  state.goalTarget = next.diamonds;
  writeGoalLocal(next.diamonds);
  postState({ goals: next, goal: { target: next.diamonds } });
  busEmit('session:updated', { kind: 'goal' });
  return next;
}

export function setGamesConfig(patch) {
  state.games = sanitizeGames({ ...state.games, ...patch });
  writeGamesLocal(state.games);
  postState({ games: state.games });
  busEmit('session:updated', { kind: 'games' });
  return state.games;
}

// -- Moderation & TTS -------------------------------------------------------

export function setModeration(patch) {
  state.moderation = { ...state.moderation, ...patch };
  reapplyFeedModeration();
  postState({ moderation: state.moderation });
  busEmit('session:updated', { kind: 'moderation' });
  return state.moderation;
}

export function setHighlights(patch) {
  state.highlights = { ...state.highlights, ...patch };
  postState({ highlights: state.highlights });
  busEmit('session:updated', { kind: 'highlights' });
  return state.highlights;
}

export function blockUser(user) {
  const clean = String(user || '').trim();
  if (!clean) return;
  if (!state.moderation.blockedUsers.some((u) => u.toLowerCase() === clean.toLowerCase())) {
    state.moderation.blockedUsers = [...state.moderation.blockedUsers, clean];
    postState({ moderation: state.moderation });
    addActionLog('moderation: blocked @' + clean);
    busEmit('session:updated', { kind: 'moderation' });
  }
}

export function unblockUser(user) {
  const target = String(user || '').trim().toLowerCase();
  state.moderation.blockedUsers = state.moderation.blockedUsers.filter((u) => u.toLowerCase() !== target);
  postState({ moderation: state.moderation });
  busEmit('session:updated', { kind: 'moderation' });
}

export function setTtsConfig(patch) {
  state.tts = { ...state.tts, ...patch };
  postState({ tts: state.tts });
  busEmit('session:updated', { kind: 'tts' });
  return state.tts;
}

export function testTts(sampleText = 'Welcome to Showdeck! Thanks for the gift!') {
  if (!tts) initSession();
  return tts.speak(sampleText, {
    rate: state.tts.rate,
    pitch: state.tts.pitch,
    voiceName: state.tts.voiceName,
    maxChars: state.tts.maxChars,
    customUrl: state.tts.customUrl,
  });
}

// -- Polls ------------------------------------------------------------------

export function startPoll({ question, options }) {
  pollInst = makePoll({ question, options });
  state.poll = pollInst.snapshot();
  postState({ poll: state.poll });
  addActionLog('poll started: "' + state.poll.question + '"');
  busEmit('session:updated', { kind: 'poll' });
  return state.poll;
}

export function stopPoll() {
  if (pollInst) state.poll = pollInst.stop();
  else state.poll = { ...state.poll, active: false };
  postState({ poll: state.poll });
  addActionLog('poll closed (' + state.poll.total + ' votes)');
  busEmit('session:updated', { kind: 'poll' });
  return state.poll;
}

export function clearPoll() {
  pollInst = null;
  state.poll = { active: false, question: '', options: [], total: 0 };
  postState({ poll: state.poll });
  busEmit('session:updated', { kind: 'poll' });
}

// -- Giveaways --------------------------------------------------------------

export function startGiveaway({ keyword = '!enter', gifterWeight = 2 } = {}) {
  giveawayInst = makeGiveaway({ keyword, gifterWeight });
  state.giveaway = giveawayInst.snapshot();
  postState({ giveaway: state.giveaway });
  addActionLog('giveaway opened — type ' + state.giveaway.keyword);
  busEmit('session:updated', { kind: 'giveaway' });
  return state.giveaway;
}

export function pickGiveawayWinner() {
  if (!giveawayInst) return null;
  const winner = giveawayInst.pickWinner();
  state.giveaway = giveawayInst.snapshot();
  postState({ giveaway: state.giveaway });
  if (winner) {
    addActionLog('🎉 giveaway winner: ' + winner.user + ' (' + state.giveaway.entrantsCount + ' entries)');
  }
  busEmit('session:updated', { kind: 'giveaway' });
  return winner;
}

export function stopGiveaway() {
  if (giveawayInst) state.giveaway = giveawayInst.stop();
  else state.giveaway = { ...state.giveaway, active: false };
  postState({ giveaway: state.giveaway });
  busEmit('session:updated', { kind: 'giveaway' });
}

export function clearGiveaway() {
  giveawayInst = null;
  state.giveaway = { active: false, keyword: '!enter', gifterWeight: 2, entrantsCount: 0, entrants: [], winner: null };
  postState({ giveaway: state.giveaway });
  busEmit('session:updated', { kind: 'giveaway' });
}

// -- Spin Wheel -------------------------------------------------------------

export function setWheelSlices(slices) {
  const clean = sanitizeWheelSlices(slices);
  state.wheel.slices = clean;
  postState({ wheel: { slices: clean } });
  busEmit('session:updated', { kind: 'wheel' });
  return clean;
}

export function spinWheel(by = 'Host') {
  const picked = pickWheelSlice(state.wheel.slices);
  if (!picked) return null;
  const spin = {
    id: String(Date.now()) + '-' + Math.floor(Math.random() * 10000),
    index: picked.index,
    label: picked.slice.label,
    by,
    ts: Date.now(),
  };
  state.wheel.lastSpin = spin;
  sendAction({ do: 'wheel-spin', ...spin });
  addActionLog('🎡 wheel spun by ' + by + ' → ' + spin.label);
  busEmit('session:updated', { kind: 'wheel' });
  return spin;
}

// -- Subathon Timer ---------------------------------------------------------

export function getTimerRemainingSec() {
  const t = state.timer;
  if (t.running && t.endsAt) {
    return Math.max(0, Math.ceil((t.endsAt - Date.now()) / 1000));
  }
  return Math.max(0, Math.floor(t.remainingSec || 0));
}

export function setTimerConfig(patch) {
  state.timer = { ...state.timer, ...patch };
  postState({ timer: state.timer });
  busEmit('session:updated', { kind: 'timer' });
  return state.timer;
}

export function startTimer() {
  const rem = getTimerRemainingSec();
  state.timer = {
    ...state.timer,
    running: true,
    remainingSec: rem,
    endsAt: Date.now() + rem * 1000,
  };
  postState({ timer: state.timer });
  addActionLog('⏱ subathon timer started');
  busEmit('session:updated', { kind: 'timer' });
}

export function pauseTimer() {
  const rem = getTimerRemainingSec();
  state.timer = {
    ...state.timer,
    running: false,
    remainingSec: rem,
    endsAt: null,
  };
  postState({ timer: state.timer });
  addActionLog('⏱ subathon timer paused');
  busEmit('session:updated', { kind: 'timer' });
}

export function resetTimer(minutes = 30) {
  const sec = Math.max(10, Math.floor(Number(minutes) || 30) * 60);
  state.timer = {
    ...state.timer,
    running: false,
    remainingSec: sec,
    endsAt: null,
    lastBump: null,
  };
  postState({ timer: state.timer });
  busEmit('session:updated', { kind: 'timer' });
}

export function addTimerSeconds(deltaSec, reason = 'Host') {
  const add = Math.floor(Number(deltaSec) || 0);
  if (add === 0) return;
  const rem = Math.max(0, getTimerRemainingSec() + add);
  const bump = { id: Date.now() + Math.random(), sec: add, reason, ts: Date.now() };
  state.timer = {
    ...state.timer,
    remainingSec: rem,
    endsAt: state.timer.running ? Date.now() + rem * 1000 : null,
    lastBump: bump,
  };
  postState({ timer: state.timer });
  addActionLog(`⏱ timer ${add > 0 ? '+' : ''}${add}s (${reason})`);
  busEmit('session:updated', { kind: 'timer' });
}

// -- Rules ------------------------------------------------------------------

export function addRule(rule) {
  state.rules.push(sanitizeRule(rule));
  writeRulesLocal(state.rules);
  addActionLog('rule saved: ' + ruleSummary(rule));
  busEmit('session:updated', { kind: 'rules' });
}

export function toggleRule(rule, enabled) {
  rule.enabled = Boolean(enabled);
  writeRulesLocal(state.rules);
  busEmit('session:updated', { kind: 'rules' });
}

export function deleteRule(rule) {
  const i = state.rules.indexOf(rule);
  if (i !== -1) state.rules.splice(i, 1);
  writeRulesLocal(state.rules);
  busEmit('session:updated', { kind: 'rules' });
}

export function testRule(rule) {
  const minVal = Number(rule.when && rule.when.gte);
  const qty = Number.isFinite(minVal) && minVal > 0 ? Math.max(10, Math.ceil(minVal)) : 10;
  const fake = {
    type: (rule.when && rule.when.type) || 'gift',
    platform: 'tiktok',
    user: 'test_viewer',
    gift: (rule.when && rule.when.name) || 'lion',
    count: qty,
    diamonds: qty,
    text: (rule.when && rule.when.command) ? rule.when.command + ' test!' : 'test comment',
    ts: Date.now(),
  };
  const saved = rule.lastFired;
  rule.lastFired = 0;
  const res = apply(rule, fake, Date.now());
  rule.lastFired = saved;
  addActionLog('test fire → ' + ruleSummary(rule));
  for (const a of res.actions || []) runAction(a, fake);
}

export function injectEvent(ev) {
  const payload = { ...ev, ts: Date.now() };
  if (!sendAction({ do: 'event', event: payload })) {
    busEmit('event', payload);
  }
}

export async function featureComment(user, text, platform = '') {
  const res = await fetch('/featured', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ user: user || '', text: text || '', platform }),
  });
  if (res.status !== 204 && !res.ok) throw new Error('HTTP ' + res.status);
  state.featured = { user: user || '', text: text || '', platform, ts: Date.now() };
  addActionLog('featured "' + (text || '') + '" by ' + (user || '?'));
  busEmit('session:updated', { kind: 'featured' });

  clearTimeout(featuredHideTimer);
  const autoHide = Number(state.moderation.featuredAutoHideSec) || 0;
  if (autoHide > 0) {
    featuredHideTimer = setTimeout(() => {
      clearFeatured().catch((err) => {
        addActionLog('auto-hide featured failed: ' + (err && err.message ? err.message : err));
      });
    }, autoHide * 1000);
  }
}

export async function clearFeatured() {
  const res = await fetch('/featured', { method: 'DELETE' });
  if (res.status !== 204 && !res.ok) throw new Error('HTTP ' + res.status);
  clearTimeout(featuredHideTimer);
  state.featured = null;
  addActionLog('cleared featured comment from overlay');
  busEmit('session:updated', { kind: 'featured' });
}

/** Send a private Producer -> Creator Cue to the Creator Monitor (never shown on OBS!). */
export async function sendProducerCue(text, level = 'info') {
  const clean = String(text || '').trim().slice(0, 220);
  if (!clean) return clearProducerCue();
  const payload = { text: clean, level, ts: Date.now() };
  const res = await postState({ producerCue: payload });
  if (!res.ok) {
    addActionLog('cue failed (' + res.error + '): "' + clean + '"');
    throw new Error(res.error || 'could not send cue');
  }
  state.producerCue = res.localOnly ? { ...payload, _localOnly: true } : payload;
  addActionLog((res.localOnly ? 'cue (local preview): "' : 'cue sent to bridge: "') + clean + '"');
  busEmit('session:updated', { kind: 'cue' });
  return state.producerCue;
}

export async function clearProducerCue() {
  const res = await postState({ producerCue: null });
  if (!res.ok) {
    addActionLog('clear cue failed (' + res.error + ')');
    throw new Error(res.error || 'could not clear cue');
  }
  state.producerCue = null;
  addActionLog('cleared producer cue');
  busEmit('session:updated', { kind: 'cue' });
}

/** Open the dedicated Creator Monitor in a separate window (native window on macOS!). */
export function openCreatorMonitor() {
  const origin = (location.protocol === 'http:' || location.protocol === 'https:')
    ? location.origin
    : 'http://127.0.0.1:7777';
  const url = origin + '/#/monitor';
  const w = window.open(url, 'showdeck-monitor', 'width=1160,height=760,menubar=no,toolbar=no,location=no,status=no');
  if (w && w.focus) w.focus();
  return w;
}

export function stopAllAudio() {
  if (sounds) sounds.stop();
  if (tts) tts.clear();
  addActionLog('PANIC MUTE — stopped all sounds & TTS');
}

export function resetCounters({ clearFeed = false, remote = true } = {}) {
  state.stats = { diamonds: 0, likes: 0, follows: 0, shares: 0, comments: 0, viewers: 0, peakViewers: 0 };
  state.battle = null;
  state.latestFollower = null;
  state.topGifter = { user: null, total: 0 };
  state.giftTotals.clear();
  if (clearFeed) state.feed = [];
  if (remote) sendAction({ do: 'reset-session' });
  addActionLog(clearFeed ? 'switched stream — cleared previous stats & feed' : 'session counters reset');
  busEmit('session:updated', { kind: 'stats' });
}

// -- 1-Click Settings Backup & Restore --------------------------------------

export async function exportSettingsBackup() {
  let theme = 'slate';
  let monitorPrefs = null;
  try {
    theme = localStorage.getItem('showdeck.theme') === 'light' ? 'light' : 'slate';
    monitorPrefs = {
      fontSize: Number(localStorage.getItem('showdeck.monitor.fontSize')) || 22,
      compact: localStorage.getItem('showdeck.monitor.compact') === '1',
    };
  } catch { /* ignore */ }

  const payload = buildBackupPayload({
    appVersion: state.meta.version || '0.11.0',
    brand: brandStore.get(),
    goals: state.goals,
    games: state.games,
    moderation: state.moderation,
    highlights: state.highlights,
    wheel: state.wheel,
    timer: state.timer,
    tts: state.tts,
    rules: state.rules,
    loyaltyConfig: state.loyalty && state.loyalty.config ? state.loyalty.config : null,
    theme,
    monitorPrefs,
  });

  const stamp = new Date().toISOString().slice(0, 10);
  const filename = `showdeck-backup-${stamp}.json`;
  const json = JSON.stringify(payload, null, 2) + '\n';

  if (window.__showdeckNative && typeof window.__showdeckNative.saveTextFile === 'function') {
    const nativeRes = await window.__showdeckNative.saveTextFile(filename, json);
    if (nativeRes && typeof nativeRes === 'object') {
      if (nativeRes.ok) {
        const savedName = nativeRes.filename || filename;
        addActionLog('exported settings backup: ' + savedName);
        return { ok: true, filename: savedName, payload };
      }
      return {
        ok: false,
        cancelled: Boolean(nativeRes.cancelled),
        error: nativeRes.cancelled ? 'Backup save cancelled.' : (nativeRes.error || 'Could not save backup file.'),
        filename,
        payload,
      };
    }
  } else {
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  addActionLog('exported settings backup: ' + filename);
  return { ok: true, filename, payload };
}

export async function importSettingsBackup(rawText) {
  const parsed = parseBackupPayload(rawText);
  if (!parsed.ok) return parsed;

  const { statePatch, rules, loyaltyConfig, ui } = parsed.backup;
  const summary = { ...parsed.summary };
  const isHttp = location.protocol === 'http:' || location.protocol === 'https:';
  const failures = [];
  let appliedAny = false;

  if (statePatch && Object.keys(statePatch).length > 0) {
    let stateSynced = true;
    if (isHttp) {
      try {
        const res = await fetch('/state', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
          body: JSON.stringify(statePatch),
        });
        if (!res.ok) {
          stateSynced = false;
          failures.push(`studio state (HTTP ${res.status})`);
        }
      } catch (err) {
        stateSynced = false;
        failures.push(`studio state (${err && err.message ? err.message : 'network error'})`);
      }
    }
    if (stateSynced) {
      if (statePatch.brand) {
        brandStore.save(statePatch.brand, { sync: false });
        busEmit('brand:changed', brandStore.get());
      }
      applyBridgeState(statePatch);
      appliedAny = true;
    } else {
      summary.hasBrand = false;
      summary.hasGoals = false;
      summary.hasModeration = false;
      summary.hasHighlights = false;
      summary.hasWheel = false;
      summary.hasTimer = false;
      summary.hasTts = false;
    }
  }

  if (Array.isArray(rules)) {
    state.rules = rules.map(sanitizeRule);
    writeRulesLocal(state.rules);
    appliedAny = true;
  }

  if (loyaltyConfig) {
    if (isHttp) {
      try {
        await updateLoyaltyConfig(loyaltyConfig);
        appliedAny = true;
      } catch (err) {
        summary.hasLoyalty = false;
        failures.push(`loyalty config (${err && err.message ? err.message : 'request failed'})`);
      }
    } else {
      summary.hasLoyalty = false;
      failures.push('loyalty config (bridge offline)');
    }
  }

  if (ui && ui.theme) {
    if (ui.theme === 'light') document.documentElement.setAttribute('data-theme', 'light');
    else document.documentElement.removeAttribute('data-theme');
    try { localStorage.setItem('showdeck.theme', ui.theme); } catch { /* ignore */ }
  }
  if (ui && ui.monitorPrefs) {
    try {
      if (Number.isFinite(Number(ui.monitorPrefs.fontSize))) {
        localStorage.setItem('showdeck.monitor.fontSize', String(ui.monitorPrefs.fontSize));
      }
      if ('compact' in ui.monitorPrefs) {
        localStorage.setItem('showdeck.monitor.compact', ui.monitorPrefs.compact ? '1' : '0');
      }
    } catch { /* ignore */ }
  }
  if (ui && (ui.theme || ui.monitorPrefs)) {
    busEmit('monitor:prefs', {
      ...(ui.theme ? { theme: ui.theme } : {}),
      ...(ui.monitorPrefs ? ui.monitorPrefs : {}),
    });
  }

  busEmit('session:updated', { kind: 'state' });

  if (failures.length > 0) {
    const msg = appliedAny
      ? `Partially restored — failed to sync ${failures.join(' & ')}.`
      : `Could not sync restored settings: ${failures.join(' & ')}.`;
    addActionLog('backup restore warning: ' + msg);
    return { ok: false, partial: appliedAny, error: msg, failures, summary };
  }

  addActionLog('restored settings backup' + (summary.rulesCount ? ` (${summary.rulesCount} rules)` : ''));
  return { ok: true, summary };
}

// -- Bridge control APIs ----------------------------------------------------

export async function switchBridgeSource(opts) {
  const prevMode = state.meta.mode;
  const prevHandle = state.meta.handle;
  let res;
  try {
    res = await fetch('/api/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'showdeck' },
      body: JSON.stringify(opts || {}),
    });
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : 'Network error' };
  }
  const data = await res.json().catch(() => ({ ok: false, error: 'HTTP ' + res.status }));
  if (!res.ok) data.ok = false;
  if (data.status) {
    const nextMode = data.status.mode;
    const nextHandle = data.status.handle;
    state.meta = { ...state.meta, ...data.status };
    // Reconcile local session from the bridge's fresh snapshot when switching
    // sources — NEVER send a second remote reset-session that would wipe
    // initial events (e.g. 142 mock viewers) already emitted! (live30)
    const changedSource =
      prevMode !== nextMode ||
      (nextMode === 'tiktok' && prevHandle && nextHandle && prevHandle !== nextHandle);
    if (changedSource && (prevMode === 'mock' || nextMode === 'tiktok' || nextMode === 'mock')) {
      const sess = data.status.liveSession;
      if (sess && typeof sess === 'object') {
        state.stats = { diamonds: 0, likes: 0, follows: 0, shares: 0, comments: 0, viewers: 0, peakViewers: 0, ...(sess.stats || {}) };
        state.startedAt = 'startedAt' in sess ? sess.startedAt : null;
        state.battle = 'battle' in sess ? sess.battle : null;
        state.topGifter = sess.topGifter ? { ...sess.topGifter } : { user: null, total: 0 };
        state.latestFollower = 'latestFollower' in sess ? sess.latestFollower : null;
        state.giftTotals.clear();
        state.feed = Array.isArray(sess.recentEvents) ? sess.recentEvents.slice().reverse().slice(0, FEED_LIMIT) : [];
        busEmit('session:updated', { kind: 'stats' });
      } else {
        resetCounters({ clearFeed: true, remote: false });
      }
    }
    busEmit('session:updated', { kind: 'meta' });
  }
  return data;
}

export async function connectPlatform(opts) {
  let res;
  try {
    res = await fetch('/api/platforms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'showdeck' },
      body: JSON.stringify(opts || {}),
    });
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : 'Network error' };
  }
  const data = await res.json().catch(() => ({ ok: false, error: 'HTTP ' + res.status }));
  if (!res.ok) data.ok = false;
  if (data.status) {
    state.meta = { ...state.meta, ...data.status };
    busEmit('session:updated', { kind: 'meta' });
  }
  return data;
}

export async function uploadMedia(file) {
  const buf = await file.arrayBuffer();
  const res = await fetch('/api/media', {
    method: 'POST',
    headers: {
      'X-Requested-With': 'showdeck',
      'X-Media-Name': file.name,
      'Content-Type': 'application/octet-stream',
    },
    body: buf,
  });
  if (!res.ok) throw new Error((await res.text()) || 'HTTP ' + res.status);
  const data = await res.json();
  if (Array.isArray(data.media)) {
    state.media = data.media;
    busEmit('session:updated', { kind: 'media' });
  }
  return data;
}

export async function deleteMedia(filename) {
  const res = await fetch('/api/media/' + encodeURIComponent(filename), {
    method: 'DELETE',
    headers: { 'X-Requested-With': 'showdeck' },
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const data = await res.json();
  if (Array.isArray(data.media)) {
    state.media = data.media;
    busEmit('session:updated', { kind: 'media' });
  }
  return data;
}

export async function controlObs(opts) {
  const res = await fetch('/api/obs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'showdeck' },
    body: JSON.stringify(opts || {}),
  });
  const data = await res.json().catch(() => ({ ok: false }));
  if (data.obs) {
    state.obs = { ...state.obs, ...data.obs };
    busEmit('session:updated', { kind: 'obs' });
  }
  return data;
}

export function switchObsScene(sceneName) {
  if (!sceneName) return;
  sendAction({ do: 'obs', scene: sceneName });
  addActionLog('obs scene → ' + sceneName);
}

// -- Loyalty & Analytics APIs -----------------------------------------------

export async function refreshLoyalty() {
  try {
    const res = await fetch('/api/loyalty');
    if (!res.ok) return null;
    const data = await res.json();
    state.loyalty = data;
    busEmit('session:updated', { kind: 'loyalty' });
    return data;
  } catch {
    return null;
  }
}

export async function updateLoyaltyConfig(patch) {
  const res = await fetch('/api/loyalty/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'showdeck' },
    body: JSON.stringify(patch || {}),
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const data = await res.json();
  state.loyalty = data;
  busEmit('session:updated', { kind: 'loyalty' });
  return data;
}

export async function adjustViewerPoints(user, delta, platform = 'tiktok') {
  const res = await fetch('/api/loyalty/adjust', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'showdeck' },
    body: JSON.stringify({ user, delta, platform }),
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const data = await res.json();
  if (data.loyalty) state.loyalty = data.loyalty;
  busEmit('session:updated', { kind: 'loyalty' });
  return data;
}

export async function redeemViewerReward(user, reward) {
  const res = await fetch('/api/loyalty/redeem', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'showdeck' },
    body: JSON.stringify({ user, reward }),
  });
  const data = await res.json().catch(() => ({ ok: false }));
  if (data.loyalty) state.loyalty = data.loyalty;
  busEmit('session:updated', { kind: 'loyalty' });
  return data;
}

export async function resetLoyaltyPoints() {
  const res = await fetch('/api/loyalty/reset', {
    method: 'POST',
    headers: { 'X-Requested-With': 'showdeck' },
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const data = await res.json();
  state.loyalty = data;
  busEmit('session:updated', { kind: 'loyalty' });
  return data;
}

export async function fetchAnalytics() {
  const res = await fetch('/api/analytics');
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}
