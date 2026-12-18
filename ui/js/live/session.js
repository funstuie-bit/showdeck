// BACKSTAGE — Persistent Live Session & Rules Engine Singleton.
//
// Previously, counters, feed history, and the rules executor lived inside
// live.js's mount(), so navigating to Overlay / Games / Brand reset every
// counter to 0 and silently stopped rules from firing mid-stream!
//
// Lifting session state + rules execution here means:
// - Rules keep firing (audio, TTS, OBS scenes, on-stream alerts) no matter
//   which tool tab is open.
// - Session counters, top gifter, latest follower, feed & action log survive
//   every tab switch.
// - Brand, goal target, games config, and featured comment sync bi-directionally
//   with the bridge (/state) so OBS browser sources stay 100% in sync.

import { emit as busEmit, on as busOn } from '../core/bus.js';
import * as brandStore from '../store/brand.js';
import { startBridge, onEvent, sendAction, status as bridgeStatus } from './ws.js';
import { newRule, match, apply, applyRules } from './rules.js';
import { makeSounds } from './sounds.js';
import { makeTts } from './tts.js';

const GOAL_KEY = 'backstage.goal';
const RULES_KEY = 'backstage.rules';
const GAMES_KEY = 'backstage.games';
const GOAL_DEFAULT = 5000;
const GAME_IDS = ['none', 'likerace', 'giftdrop'];
const FEED_LIMIT = 80;
const ACTION_LOG_LIMIT = 40;

let booted = false;
let sounds = null;
let tts = null;
let alertTimer = null;

const state = {
  stats: { diamonds: 0, likes: 0, follows: 0, shares: 0, comments: 0 },
  latestFollower: null,
  topGifter: { user: null, total: 0 },
  giftTotals: new Map(),
  goalTarget: GOAL_DEFAULT,
  games: { game: 'none', likeGoal: 1000, board: 10 },
  featured: null,
  activeAlert: null, // { text, user, gift, diamonds, confetti }
  feed: [],          // newest first
  actionLog: [],     // newest first: { ts, text }
  rules: [],
  obs: { state: 'disconnected', host: '127.0.0.1', port: 4455, scenes: [], currentScene: '', lastError: null },
  meta: { version: '', port: 7777, mode: 'idle', source: 'idle', handle: '', hasKey: false, mockRate: 0.5, lastError: null },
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

function readGamesLocal() {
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

function postState(partial) {
  if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
  fetch('/state', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(partial),
  }).catch(() => {});
}

// -- formatting & logging ---------------------------------------------------

export function actionSummary(a) {
  switch (a.do) {
    case 'sound': return 'sound:' + (a.id || '?') + (a.playback ? '[' + a.playback + ']' : '');
    case 'tts':   return 'tts:' + (a.text || '');
    case 'alert': return 'alert:' + (a.text || '') + (a.confetti ? ' 🎉' : '');
    case 'obs':   return 'obs:' + (a.scene || '?');
    case 'goal':  return 'goal:+' + (Number(a.amount) || 100);
    case 'keys':  return 'keys (disabled)';
    default:      return a.do || '?';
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
      const r = tts.speak(a.text, { rate: a.rate, voiceName: a.voiceName });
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
      };
      // Show locally AND broadcast over bridge so OBS renders the alert on stream!
      showLocalAlert(payload);
      sendAction(payload);
      addActionLog('alert "' + payload.text + '" (sent to OBS)' + via);
      break;
    }
    case 'obs': {
      sendAction({ do: 'obs', scene: a.scene });
      addActionLog('obs → ' + (a.scene || '?') + via);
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
    default:
      break;
  }

  state.feed.unshift(ev);
  if (state.feed.length > FEED_LIMIT) state.feed.length = FEED_LIMIT;

  // Execute rules continuously (even when the user is on Overlay / Games / Brand!)
  // Skip if the current tab is the OBS overlay route so OBS doesn't double-fire rules.
  const isObsRoute = location.hash.replace(/^#\/?/, '').split('?')[0].trim() === 'overlay-live';
  if (!isObsRoute) {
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

  busEmit('session:updated', { kind: 'event', event: ev });
}

function applyBridgeState(remote) {
  if (!remote || typeof remote !== 'object') return;
  if (remote.brand) {
    // Only overwrite local brand if bridge has non-empty brand or local is empty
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
      // Seed bridge from existing localStorage brand so OBS receives it immediately!
      postState({ brand: localBrand });
    }
  }
  if (remote.goal && Number.isFinite(Number(remote.goal.target)) && Number(remote.goal.target) > 0) {
    state.goalTarget = Math.floor(Number(remote.goal.target));
    writeGoalLocal(state.goalTarget);
  }
  if (remote.games) {
    state.games = sanitizeGames(remote.games);
    writeGamesLocal(state.games);
  }
  if ('featured' in remote) {
    state.featured = remote.featured || null;
  }
  busEmit('session:updated', { kind: 'state' });
}

// -- public API -------------------------------------------------------------

export function initSession() {
  if (booted) return;
  booted = true;

  state.goalTarget = readGoalLocal();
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
    busEmit('session:updated', { kind: 'meta' });
  });
  busOn('bridge-featured', (item) => {
    state.featured = item || null;
    busEmit('session:updated', { kind: 'featured' });
  });
  busOn('sounds-changed', (list) => {
    sounds.syncCustom(list).then(() => busEmit('session:updated', { kind: 'sounds' }));
  });

  // Initial hydration from /api/status (also populates sounds + sessions list)
  if (location.protocol === 'http:' || location.protocol === 'https:') {
    refreshStatus();
  }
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
    };
    if (data.obs) state.obs = { ...state.obs, ...data.obs };
    if (Array.isArray(data.sessions)) state.sessions = data.sessions;
    if (data.state) applyBridgeState(data.state);
    if (Array.isArray(data.sounds)) await sounds.syncCustom(data.sounds);
    busEmit('session:updated', { kind: 'status' });
    return data;
  } catch {
    return null;
  }
}

export function getState() {
  return state;
}

export function getSounds() {
  if (!booted) initSession();
  return sounds;
}

export function getBridgeStatus() {
  return bridgeStatus();
}

export function setGoalTarget(n) {
  const clean = Math.floor(Number(n));
  if (!Number.isFinite(clean) || clean <= 0) return state.goalTarget;
  state.goalTarget = clean;
  writeGoalLocal(clean);
  postState({ goal: { target: clean } });
  busEmit('session:updated', { kind: 'goal' });
  return clean;
}

export function setGamesConfig(patch) {
  state.games = sanitizeGames({ ...state.games, ...patch });
  writeGamesLocal(state.games);
  postState({ games: state.games });
  busEmit('session:updated', { kind: 'games' });
  return state.games;
}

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

/** Test a rule cleanly: constructs a synthetic event guaranteed to satisfy its `when` filters. */
export function testRule(rule) {
  const minVal = Number(rule.when && rule.when.gte);
  const qty = Number.isFinite(minVal) && minVal > 0 ? Math.max(10, Math.ceil(minVal)) : 10;
  const fake = {
    type: (rule.when && rule.when.type) || 'gift',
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

/** Fire a synthetic event through the bridge so BOTH the app AND OBS receive it! */
export function injectEvent(ev) {
  const payload = { ...ev, ts: Date.now() };
  if (!sendAction({ do: 'event', event: payload })) {
    busEmit('event', payload);
  }
}

export async function featureComment(user, text) {
  const res = await fetch('/featured', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ user: user || '', text: text || '' }),
  });
  if (res.status !== 204 && !res.ok) throw new Error('HTTP ' + res.status);
  state.featured = { user: user || '', text: text || '', ts: Date.now() };
  addActionLog('featured "' + (text || '') + '" by ' + (user || '?'));
  busEmit('session:updated', { kind: 'featured' });
}

export async function clearFeatured() {
  const res = await fetch('/featured', { method: 'DELETE' });
  if (res.status !== 204 && !res.ok) throw new Error('HTTP ' + res.status);
  state.featured = null;
  addActionLog('cleared featured comment from overlay');
  busEmit('session:updated', { kind: 'featured' });
}

export function stopAllAudio() {
  if (sounds) sounds.stop();
  try {
    if (window.speechSynthesis) window.speechSynthesis.cancel();
  } catch { /* ignore */ }
  addActionLog('PANIC MUTE — stopped all sounds & TTS');
}

export function resetCounters() {
  state.stats = { diamonds: 0, likes: 0, follows: 0, shares: 0, comments: 0 };
  state.latestFollower = null;
  state.topGifter = { user: null, total: 0 };
  state.giftTotals.clear();
  addActionLog('session counters reset');
  busEmit('session:updated', { kind: 'stats' });
}

export async function switchBridgeSource(opts) {
  const res = await fetch('/api/connect', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'backstage',
    },
    body: JSON.stringify(opts || {}),
  });
  const data = await res.json().catch(() => ({ ok: false, error: 'HTTP ' + res.status }));
  if (data.status) {
    state.meta = { ...state.meta, ...data.status };
    busEmit('session:updated', { kind: 'meta' });
  }
  return data;
}

export async function controlObs(opts) {
  const res = await fetch('/api/obs', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'backstage',
    },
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
