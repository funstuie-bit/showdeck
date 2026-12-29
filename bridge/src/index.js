#!/usr/bin/env bun
// SHOWDECK bridge CLI.
//
//   bun src/index.js [--handle <name>] [--key <eulerstream-api-key>] [--port <n>]
//                    [--obs <host:port>] [--obs-pass <pw>] [--mock] [--mock-rate <rate>]
//
// SECURITY: the bridge listens on 127.0.0.1 ONLY. That is deliberately not
// configurable — if LOOPBACK_HOST ever stops being loopback, this file prints
// 'refusing non-loopback bind' and exits 1 before anything is served.

import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { spawn } from 'node:child_process';
import { LOOPBACK_HOST, start } from './server.js';
import { makeLog } from './log.js';
import { startMock } from './mock.js';
import { makeStateStore } from './state.js';
import { makeLoyaltyStore } from './loyalty.js';
import { makeObsManager } from './obs.js';
import { connectTwitch } from './twitch.js';
import { connectKick } from './kick.js';
import { connectYoutube } from './youtube.js';
import { pickWheelSlice } from '../../ui/js/core/engage-core.js';

const DEFAULT_PORT = 7777;
const DEFAULT_MOCK_RATE = 0.5; // events per second
export const APP_VERSION = '0.11.0';

/** Standard writable per-user data directory when running as a packaged app. */
export function defaultPackagedDataDir(platform = process.platform, env = process.env, home = homedir()) {
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'SHOWDECK');
  if (platform === 'win32') return join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'SHOWDECK');
  return join(env.XDG_DATA_HOME || join(home, '.local', 'share'), 'showdeck');
}

export function openBrowser(url) {
  const mac = process.platform === 'darwin';
  const win = process.platform === 'win32';
  const argv = mac ? ['open', url] : win ? ['cmd', '/c', 'start', '', url] : ['xdg-open', url];
  try {
    const child = spawn(argv[0], argv.slice(1), { detached: true, stdio: 'ignore' });
    child.on('error', (e) => {
      console.warn(`[ui] could not open a browser (${e && e.message ? e.message : e})`);
    });
    child.unref();
    console.log(`[ui] opening ${url} in your browser (--no-open disables this)`);
  } catch (e) {
    console.warn(`[ui] could not open a browser (${e && e.message ? e.message : e})`);
  }
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    switch (flag) {
      case '--handle':    args.handle = argv[++i]; break;
      case '--key':       args.key = argv[++i]; break;
      case '--twitch':    args.twitch = argv[++i]; break;
      case '--kick':      args.kick = argv[++i]; break;
      case '--youtube':   args.youtube = argv[++i]; break;
      case '--port':      args.port = Number(argv[++i]); break;
      case '--obs':       args.obs = argv[++i]; break;
      case '--obs-pass':  args.obsPass = argv[++i]; break;
      case '--mock':      args.mock = true; break;
      case '--mock-rate': args.mockRate = Number(argv[++i]); break;
      case '--ui-dir':    args.uiDir = argv[++i]; break;
      case '--data-dir':  args.dataDir = argv[++i]; break;
      case '--no-open':   args.noOpen = true; break;
      case '--version':   console.log(`SHOWDECK bridge ${APP_VERSION}`); process.exit(0);
      case '--help':
        console.log('usage: bridge [--mock] [--mock-rate n] [--handle h] [--key k] [--twitch ch] [--kick ch] [--youtube ch]');
        console.log('              [--port n] [--obs host:port] [--obs-pass pw] [--ui-dir dir] [--data-dir dir] [--no-open] [--version] [--help]');
        console.log('settings may also live in showdeck.conf inside the resolved data directory');
        console.log('(--data-dir / SHOWDECK_DATA_DIR, packaged app data dir, or repo root);');
        console.log('command-line flags always win over the file.');
        process.exit(0);
      default:            console.warn(`unknown arg: ${flag}`); break;
    }
  }
  return args;
}

function fail(msg) {
  console.error(String(msg));
  process.exit(1);
}

export function readConf(dir) {
  const file = join(dir, 'showdeck.conf');
  if (!existsSync(file)) return {};
  const out = {};
  try {
    const text = readFileSync(file, 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq < 1) {
        console.warn(`[conf] skipping malformed line: "${trimmed.slice(0, 40)}"`);
        continue;
      }
      const key = trimmed.slice(0, eq).trim().toLowerCase();
      const val = trimmed.slice(eq + 1).trim();
      switch (key) {
        case 'handle': out.handle = val || undefined; break;
        case 'key': out.key = val || undefined; break;
        case 'twitch': out.twitch = val || undefined; break;
        case 'kick': out.kick = val || undefined; break;
        case 'youtube': out.youtube = val || undefined; break;
        case 'obs': out.obs = val || undefined; break;
        case 'obs-pass': out.obsPass = val || undefined; break;
        case 'mode': {
          const m = val.toLowerCase();
          if (m === 'idle' || m === 'mock' || m === 'tiktok') out.mode = m;
          break;
        }
        case 'mock': out.mock = /^(true|1|yes)$/i.test(val); break;
        case 'no-open': out.noOpen = /^(true|1|yes)$/i.test(val); break;
        case 'port': { const p = Number(val); if (Number.isInteger(p)) out.port = p; break; }
        case 'mock-rate': { const r = Number(val); if (Number.isFinite(r) && r > 0) out.mockRate = r; break; }
        default: console.warn(`[conf] unknown key "${key}" — skipped`); break;
      }
    }
  } catch (e) {
    console.warn(`[conf] could not read ${file}: ${e && e.message ? e.message : e}`);
  }
  return out;
}

export function resolveStartupMode(cli = {}, conf = {}) {
  if (cli.mock) return 'mock';
  if (cli.handle) return 'tiktok';
  if (conf.mode === 'idle' || conf.mode === 'mock' || conf.mode === 'tiktok') {
    if (conf.mode === 'tiktok' && !conf.handle) return 'idle';
    return conf.mode;
  }
  if (conf.mock) return 'mock';
  if (conf.handle) return 'tiktok';
  return 'idle';
}

export function writeConf(dir, settings) {
  const file = join(dir, 'showdeck.conf');
  const mode = settings.mode || (settings.mock ? 'mock' : (settings.handle ? 'tiktok' : 'idle'));
  const lines = [
    '# SHOWDECK local settings (saved from UI; gitignored — do not share)',
    settings.handle ? `handle=${settings.handle}` : '# handle=',
    settings.key ? `key=${settings.key}` : '# key=',
    settings.twitch ? `twitch=${settings.twitch}` : '# twitch=',
    settings.kick ? `kick=${settings.kick}` : '# kick=',
    settings.youtube ? `youtube=${settings.youtube}` : '# youtube=',
    `mode=${mode}`,
    `mock=${mode === 'mock' ? 'true' : 'false'}`,
    `mock-rate=${settings.mockRate ?? DEFAULT_MOCK_RATE}`,
    `port=${settings.port ?? DEFAULT_PORT}`,
    settings.noOpen ? 'no-open=true' : '# no-open=false',
    settings.obs ? `obs=${settings.obs}` : '# obs=127.0.0.1:4455',
    settings.obsPass ? `obs-pass=${settings.obsPass}` : '# obs-pass=',
    '',
  ];
  writeFileSync(file, lines.join('\n'), 'utf8');
}

function parseHostPort(spec) {
  const s = String(spec || '').trim();
  if (!s) return { host: '127.0.0.1', port: 4455 };
  const colonAt = s.lastIndexOf(':');
  const host = colonAt === -1 ? '127.0.0.1' : s.slice(0, colonAt) || '127.0.0.1';
  const port = Number(colonAt === -1 ? s : s.slice(colonAt + 1));
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { host, port };
}

async function main() {
  const cli = parseArgs(process.argv.slice(2));
  const here = dirname(fileURLToPath(import.meta.url));
  const compiled = here.includes('$bunfs');
  const repoRoot = compiled ? process.cwd() : resolve(here, '..', '..');

  const uiDir = resolve(cli.uiDir || process.env.SHOWDECK_UI_DIR || join(repoRoot, 'ui'));
  const dataDir = resolve(
    cli.dataDir ||
    process.env.SHOWDECK_DATA_DIR ||
    (compiled ? defaultPackagedDataDir() : repoRoot)
  );
  mkdirSync(dataDir, { recursive: true });

  const conf = readConf(dataDir);

  // Persisted settings stay strictly separated from runtime-only env/CLI/ephemeral credentials.
  const savedConf = {
    handle: conf.handle || '',
    key: conf.key || '',
    twitch: conf.twitch || '',
    kick: conf.kick || '',
    youtube: conf.youtube || '',
    mode: conf.mode || (conf.mock ? 'mock' : (conf.handle ? 'tiktok' : 'idle')),
    mock: Boolean(conf.mock),
    mockRate: conf.mockRate ?? DEFAULT_MOCK_RATE,
    port: conf.port ?? DEFAULT_PORT,
    noOpen: Boolean(conf.noOpen),
    obs: conf.obs || '',
    obsPass: conf.obsPass || '',
  };

  const args = {
    port: cli.port ?? conf.port ?? DEFAULT_PORT,
    mockRate: cli.mockRate ?? conf.mockRate ?? DEFAULT_MOCK_RATE,
    handle: cli.handle ?? conf.handle,
    key: cli.key ?? conf.key,
    twitch: cli.twitch ?? conf.twitch,
    kick: cli.kick ?? conf.kick,
    youtube: cli.youtube ?? conf.youtube,
    obs: cli.obs ?? conf.obs,
    obsPass: cli.obsPass ?? conf.obsPass,
    mock: cli.mock ?? conf.mock ?? false,
    noOpen: cli.noOpen ?? conf.noOpen ?? false,
  };

  if (!Number.isInteger(args.port) || args.port < 1 || args.port > 65535) {
    fail(`invalid --port: ${args.port}`);
  }
  if (!Number.isFinite(args.mockRate) || args.mockRate <= 0) {
    fail(`invalid --mock-rate: ${args.mockRate}`);
  }
  if (LOOPBACK_HOST !== '127.0.0.1') {
    fail(`refusing non-loopback bind: ${LOOPBACK_HOST}`);
  }

  const sessionsDir = join(dataDir, 'sessions');
  const soundsDir = join(dataDir, 'sounds');
  const mediaDir = join(dataDir, 'media');
  const stateStore = makeStateStore({ filePath: join(dataDir, 'showdeck-state.json') });
  const loyaltyStore = makeLoyaltyStore({ filePath: join(dataDir, 'showdeck-loyalty.json') });
  let demoLoyaltyStore = null;

  const activeLoyalty = () => (currentMode === 'mock' && demoLoyaltyStore ? demoLoyaltyStore : loyaltyStore);
  const loyaltyProxy = {
    onEvent(ev, now) { return activeLoyalty().onEvent(ev, now); },
    adjustPoints(user, delta, platform) { return activeLoyalty().adjustPoints(user, delta, platform); },
    redeem(user, reward) { return activeLoyalty().redeem(user, reward); },
    setConfig(patch) {
      const cfg = loyaltyStore.setConfig(patch);
      if (demoLoyaltyStore) demoLoyaltyStore.setConfig(patch);
      return cfg;
    },
    resetViewers() { return activeLoyalty().resetViewers(); },
    snapshot(limit) { return activeLoyalty().snapshot(limit); },
    flush() { return loyaltyStore.flush(); },
  };

  // Active source tracking (can be switched dynamically from the UI!)
  let currentMode = 'idle'; // 'idle' | 'mock' | 'tiktok'
  let currentHandle = args.handle || '';
  let currentKey = args.key || process.env.EULERSTREAM_API_KEY || '';
  let currentMockRate = args.mockRate;
  let sourceLabel = 'idle';
  let lastSourceError = null;
  let stopActiveSource = null;
  let log = makeLog(dataDir, args.handle);

  // Simultaneous multi-platform chat connectors (Twitch + Kick + YouTube alongside TikTok)
  const platformsState = {
    twitch: { state: 'disconnected', channel: args.twitch || '', error: null },
    kick: { state: 'disconnected', channel: args.kick || '', error: null },
    youtube: { state: 'disconnected', channel: args.youtube || '', error: null },
  };
  let twitchConn = null;
  let kickConn = null;
  let youtubeConn = null;

  let broadcastRef = () => 0;

  // In-memory live session ring buffer so newly opened windows (Creator Monitor,
  // refreshed tabs) immediately hydrate with recent chat, gifts, follows & stats!
  const RECENT_EVENTS_CAP = 80;
  let liveStats = { diamonds: 0, likes: 0, follows: 0, shares: 0, comments: 0, viewers: 0, peakViewers: 0 };
  let liveStartedAt = null;
  let liveBattle = null; // { active, status, competitors: [{ id, name, score }], updatedAt }
  let liveGiftTotals = new Map();
  let liveTopGifter = { user: null, total: 0 };
  let liveLatestFollower = null;
  let liveRecentEvents = []; // chronological (oldest -> newest)

  function mergeBattle(prev, ev) {
    const incoming = Array.isArray(ev.competitors) ? ev.competitors : [];
    const prevList = (prev && Array.isArray(prev.competitors)) ? prev.competitors : [];
    let merged;
    if (incoming.length > 0) {
      merged = incoming.map((c, idx) => {
        const match = prevList.find((p) => p.id && p.id === c.id) || prevList[idx];
        return {
          id: String(c.id || idx),
          name: c.name || (match && match.name) || `Host ${idx + 1}`,
          score: Math.max(0, Math.floor(Number(c.score) || 0)),
        };
      });
    } else {
      merged = prevList.map((p) => ({ ...p }));
    }
    return {
      active: Boolean(ev.active),
      status: ev.status || (ev.active ? 'update' : 'end'),
      competitors: merged,
      updatedAt: Number(ev.ts) || Date.now(),
    };
  }

  function resetLiveSession() {
    liveStats = { diamonds: 0, likes: 0, follows: 0, shares: 0, comments: 0, viewers: 0, peakViewers: 0 };
    liveBattle = null;
    liveGiftTotals = new Map();
    liveTopGifter = { user: null, total: 0 };
    liveLatestFollower = null;
    liveRecentEvents = [];
  }

  function recordLiveEvent(ev) {
    if (!ev || typeof ev !== 'object' || ev.type === 'system') return;
    switch (ev.type) {
      case 'viewers': {
        const v = Math.max(0, Math.floor(Number(ev.count) || 0));
        liveStats.viewers = v;
        if (v > liveStats.peakViewers) liveStats.peakViewers = v;
        return; // keep telemetry lightweight; don't crowd recent chat/gifts buffer
      }
      case 'battle': {
        liveBattle = mergeBattle(liveBattle, ev);
        return;
      }
      case 'gift': {
        const d = Number(ev.diamonds) || 0;
        liveStats.diamonds += d;
        const u = ev.user || 'unknown';
        const tot = (liveGiftTotals.get(u) || 0) + d;
        liveGiftTotals.set(u, tot);
        if (tot > liveTopGifter.total) liveTopGifter = { user: u, total: tot };
        break;
      }
      case 'like':
        liveStats.likes += Number(ev.count) || 0;
        return; // likes count in stats but don't crowd the recent chat/gifts buffer
      case 'follow':
        liveStats.follows += 1;
        liveLatestFollower = ev.user || 'unknown';
        break;
      case 'share':
        liveStats.shares += 1;
        break;
      case 'comment':
        liveStats.comments += 1;
        break;
      case 'envelope':
        break;
      default:
        break;
    }
    liveRecentEvents.push(ev);
    if (liveRecentEvents.length > RECENT_EVENTS_CAP) {
      liveRecentEvents.shift();
    }
  }

  function liveSessionSnapshot() {
    return {
      stats: { ...liveStats },
      startedAt: liveStartedAt,
      battle: liveBattle ? { ...liveBattle, competitors: liveBattle.competitors.map((c) => ({ ...c })) } : null,
      topGifter: { ...liveTopGifter },
      latestFollower: liveLatestFollower,
      recentEvents: liveRecentEvents.slice(),
    };
  }

  const obsManager = makeObsManager({
    onStatus(obsStatus) {
      broadcastRef({ type: 'obs-status', obs: obsStatus, ts: Date.now() });
    },
  });

  function stopSource() {
    if (typeof stopActiveSource === 'function') {
      try { stopActiveSource(); } catch { /* ignore */ }
      stopActiveSource = null;
    }
  }

  function stopAllPlatforms() {
    if (twitchConn) {
      try { twitchConn.disconnect(); } catch { /* ignore */ }
      twitchConn = null;
    }
    if (kickConn) {
      try { kickConn.disconnect(); } catch { /* ignore */ }
      kickConn = null;
    }
    if (youtubeConn) {
      try { youtubeConn.disconnect(); } catch { /* ignore */ }
      youtubeConn = null;
    }
    platformsState.twitch.state = 'disconnected';
    platformsState.kick.state = 'disconnected';
    platformsState.youtube.state = 'disconnected';
  }

  function statusSnapshot() {
    return {
      version: APP_VERSION,
      port: args.port,
      mode: currentMode,
      source: sourceLabel,
      handle: currentHandle,
      hasKey: Boolean(currentKey),
      mockRate: currentMockRate,
      lastError: lastSourceError,
      obs: obsManager.status(),
      platforms: {
        twitch: { ...platformsState.twitch },
        kick: { ...platformsState.kick },
        youtube: { ...platformsState.youtube },
      },
      liveSession: liveSessionSnapshot(),
    };
  }

  function saveCurrentConf(updates = {}) {
    Object.assign(savedConf, updates);
    try {
      writeConf(dataDir, savedConf);
    } catch (e) {
      console.warn('[conf] could not save showdeck.conf:', e && e.message ? e.message : e);
    }
  }

  function runRedemptionEffect(redemption) {
    if (!redemption) return;
    if (redemption.action === 'wheel') {
      const slices = stateStore.get().wheel.slices;
      const picked = pickWheelSlice(slices);
      if (picked) {
        const spin = {
          id: String(Date.now()) + '-' + Math.floor(Math.random() * 10000),
          index: picked.index,
          label: picked.slice.label,
          by: redemption.user,
          ts: Date.now(),
        };
        const next = stateStore.patch({ wheel: { lastSpin: spin } });
        broadcastRef({ type: 'state', state: next, ts: Date.now() });
        broadcastRef({ type: 'wheel-spin', spin, ts: Date.now() });
      }
    }
    if (redemption.action === 'alert' || redemption.action === 'wheel') {
      broadcastRef({
        type: 'alert',
        text: redemption.alertText || `${redemption.user} redeemed ${redemption.rewardName}!`,
        seconds: 5,
        user: redemption.user,
        gift: redemption.rewardName,
        diamonds: redemption.cost,
        confetti: true,
        ts: Date.now(),
      });
    }
  }

  function emitLiveEvent(ev) {
    recordLiveEvent(ev);
    broadcastRef(ev);
    log.append(ev);
    if (ev && ev.type !== 'system') {
      const store = activeLoyalty();
      const lres = store.onEvent(ev);
      if (lres.changed || lres.earned > 0 || lres.redemption || lres.rankUp) {
        broadcastRef({ type: 'loyalty-updated', loyalty: store.snapshot(50), ts: Date.now() });
      }
      if (lres.redemption) {
        runRedemptionEffect(lres.redemption);
      }
      if (lres.rankUp) {
        broadcastRef({
          type: 'alert',
          text: `${lres.rankUp.user} reached ${lres.rankUp.rank} rank!`,
          seconds: 4,
          user: lres.rankUp.user,
          gift: 'RANK UP',
          confetti: true,
          ts: Date.now(),
        });
      }
    }
  }

  async function configurePlatform({ platform, channel, action, saveConf } = {}) {
    const p = String(platform || '').toLowerCase();
    if (p !== 'twitch' && p !== 'kick' && p !== 'youtube') {
      return { ok: false, error: 'Unsupported platform (use twitch, kick, or youtube)', status: statusSnapshot() };
    }
    if (action === 'disconnect' || !String(channel || '').trim()) {
      if (p === 'twitch' && twitchConn) {
        try { twitchConn.disconnect(); } catch { /* ignore */ }
        twitchConn = null;
      }
      if (p === 'kick' && kickConn) {
        try { kickConn.disconnect(); } catch { /* ignore */ }
        kickConn = null;
      }
      if (p === 'youtube' && youtubeConn) {
        try { youtubeConn.disconnect(); } catch { /* ignore */ }
        youtubeConn = null;
      }
      platformsState[p] = { state: 'disconnected', channel: '', error: null };
      if (saveConf) saveCurrentConf({ [p]: '' });
      broadcastRef({ type: 'bridge-meta', meta: statusSnapshot(), ts: Date.now() });
      return { ok: true, status: statusSnapshot() };
    }

    const rawChannel = String(channel).trim();
    const clean = p === 'youtube' ? rawChannel : rawChannel.toLowerCase().replace(/^[@#]/, '');
    platformsState[p] = { state: 'connecting', channel: clean, error: null };
    broadcastRef({ type: 'bridge-meta', meta: statusSnapshot(), ts: Date.now() });

    if (p === 'twitch') {
      if (twitchConn) {
        try { twitchConn.disconnect(); } catch { /* ignore */ }
        twitchConn = null;
      }
      try {
        twitchConn = connectTwitch(clean, {
          emit: emitLiveEvent,
          status(st) {
            platformsState.twitch.state = st;
            broadcastRef({ type: 'bridge-meta', meta: statusSnapshot(), ts: Date.now() });
          },
        });
        console.log(`[twitch] joining #${clean}`);
        if (saveConf) saveCurrentConf({ twitch: clean });
        return { ok: true, status: statusSnapshot() };
      } catch (err) {
        const msg = err && err.message ? err.message : String(err);
        platformsState.twitch = { state: 'error', channel: clean, error: msg };
        broadcastRef({ type: 'bridge-meta', meta: statusSnapshot(), ts: Date.now() });
        return { ok: false, error: msg, status: statusSnapshot() };
      }
    }

    if (p === 'youtube') {
      if (youtubeConn) {
        try { youtubeConn.disconnect(); } catch { /* ignore */ }
        youtubeConn = null;
      }
      try {
        youtubeConn = await connectYoutube(clean, {
          emit: emitLiveEvent,
          status(st) {
            platformsState.youtube.state = st;
            broadcastRef({ type: 'bridge-meta', meta: statusSnapshot(), ts: Date.now() });
          },
        });
        platformsState.youtube.channel = youtubeConn.channel;
        console.log(`[youtube] connected to live chat: ${youtubeConn.channel}`);
        if (saveConf) saveCurrentConf({ youtube: youtubeConn.channel });
        return { ok: true, status: statusSnapshot() };
      } catch (err) {
        const msg = err && err.message ? err.message : String(err);
        platformsState.youtube = { state: 'error', channel: clean, error: msg };
        broadcastRef({ type: 'bridge-meta', meta: statusSnapshot(), ts: Date.now() });
        return { ok: false, error: msg, status: statusSnapshot() };
      }
    }

    // Kick
    if (kickConn) {
      try { kickConn.disconnect(); } catch { /* ignore */ }
      kickConn = null;
    }
    try {
      kickConn = await connectKick(clean, {
        emit: emitLiveEvent,
        status(st) {
          platformsState.kick.state = st;
          broadcastRef({ type: 'bridge-meta', meta: statusSnapshot(), ts: Date.now() });
        },
      });
      console.log(`[kick] subscribed to ${clean} (chatroom ${kickConn.chatroomId})`);
      if (saveConf) saveCurrentConf({ kick: clean });
      return { ok: true, status: statusSnapshot() };
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      platformsState.kick = { state: 'error', channel: clean, error: msg };
      broadcastRef({ type: 'bridge-meta', meta: statusSnapshot(), ts: Date.now() });
      return { ok: false, error: msg, status: statusSnapshot() };
    }
  }

  function announceSource(label) {
    sourceLabel = label;
    broadcastRef({ type: 'system', text: label, ts: Date.now() });
    broadcastRef({ type: 'bridge-meta', meta: statusSnapshot(), ts: Date.now() });
  }

  async function switchSource({ mode, handle, key, mockRate, saveConf } = {}) {
    const prevMode = currentMode;
    const prevHandle = currentHandle;
    stopSource();
    lastSourceError = null;

    if (typeof handle === 'string') currentHandle = handle.trim().replace(/^@/, '');
    if (typeof key === 'string') currentKey = key.trim();
    if (Number.isFinite(Number(mockRate)) && Number(mockRate) > 0) {
      currentMockRate = Number(mockRate);
    }

    const switchingStream =
      prevMode !== mode ||
      (mode === 'tiktok' && prevHandle && currentHandle && prevHandle !== currentHandle);
    if (switchingStream) {
      resetLiveSession();
      broadcastRef({ type: 'session-hydrate', session: liveSessionSnapshot(), ts: Date.now() });
    }

    if (mode === 'mock') {
      currentMode = 'mock';
      sourceLabel = 'mock';
      liveStartedAt = Date.now();
      demoLoyaltyStore = makeLoyaltyStore();
      demoLoyaltyStore.setConfig(loyaltyStore.snapshot().config);
      log.close();
      log = makeLog(dataDir, 'mock');
      const mockSink = (ev) => {
        recordLiveEvent(ev);
        broadcastRef(ev);
        if (ev && ev.type !== 'system' && demoLoyaltyStore) {
          const lres = demoLoyaltyStore.onEvent(ev);
          if (lres.changed || lres.earned > 0 || lres.redemption || lres.rankUp) {
            broadcastRef({ type: 'loyalty-updated', loyalty: demoLoyaltyStore.snapshot(50), ts: Date.now() });
          }
          if (lres.redemption) runRedemptionEffect(lres.redemption);
        }
      };
      stopActiveSource = startMock(mockSink, log, currentMockRate);
      broadcastRef({ type: 'loyalty-updated', loyalty: demoLoyaltyStore.snapshot(50), ts: Date.now() });
      broadcastRef({ type: 'bridge-meta', meta: statusSnapshot(), ts: Date.now() });
      console.log(`[source] mock mode started (${currentMockRate} events/sec) -> ${log.file}`);
    } else if (mode === 'tiktok') {
      if (prevMode === 'mock') {
        demoLoyaltyStore = null;
        broadcastRef({ type: 'loyalty-updated', loyalty: loyaltyStore.snapshot(50), ts: Date.now() });
      }
      if (!currentHandle) {
        currentMode = 'idle';
        liveStartedAt = null;
        lastSourceError = 'Enter a TikTok handle first';
        announceSource('idle');
        return { ok: false, error: lastSourceError, status: statusSnapshot() };
      }
      currentMode = 'tiktok';
      log.close();
      log = makeLog(dataDir, currentHandle);
      const emit = (event) => emitLiveEvent(event);
      console.log(`[source] connecting to @${currentHandle} (TikTok LIVE via EulerStream)...`);
      try {
        const { connect } = await import('./tiktok.js');
        const conn = await connect(currentHandle, {
          emit,
          status: (s) => emit({ type: 'system', text: s, ts: Date.now() }),
          signApiKey: currentKey || undefined,
        });
        stopActiveSource = () => conn && typeof conn.disconnect === 'function' && conn.disconnect();
        liveStartedAt = Date.now();
        announceSource('@' + currentHandle);
        console.log(`[source] connected to @${currentHandle} (room ${conn?.roomId ?? '?'})`);
      } catch (err) {
        currentMode = 'idle';
        liveStartedAt = null;
        lastSourceError =
          `Could not connect to @${currentHandle}: ${err && err.message ? err.message : err}. ` +
          'Make sure the handle is LIVE right now (or switch to Mock Mode to rehearse).';
        console.warn('[source] ' + lastSourceError);
        announceSource('idle');
        return { ok: false, error: lastSourceError, status: statusSnapshot() };
      }
    } else {
      currentMode = 'idle';
      liveStartedAt = null;
      if (prevMode === 'mock') {
        demoLoyaltyStore = null;
        broadcastRef({ type: 'loyalty-updated', loyalty: loyaltyStore.snapshot(50), ts: Date.now() });
      }
      announceSource('idle');
      console.log('[source] switched to idle');
    }

    if (saveConf) {
      const updates = {
        mode: currentMode,
        mock: currentMode === 'mock',
        mockRate: currentMockRate,
      };
      if (mode === 'tiktok') {
        updates.handle = currentHandle;
        if (typeof key === 'string') updates.key = currentKey;
      }
      saveCurrentConf(updates);
    }

    return { ok: true, status: statusSnapshot() };
  }

  const { broadcast, close } = await start({
    uiDir,
    port: args.port,
    host: LOOPBACK_HOST,
    stateStore,
    loyaltyStore: loyaltyProxy,
    sessionsDir,
    soundsDir,
    mediaDir,
    onRedeemAction: runRedemptionEffect,
    onClient(ws) {
      console.log('[ui] events client connected');
      ws.send(JSON.stringify({ type: 'system', text: sourceLabel, ts: Date.now() }));
      ws.send(JSON.stringify({ type: 'obs-status', obs: obsManager.status(), ts: Date.now() }));
      ws.send(JSON.stringify({ type: 'bridge-meta', meta: statusSnapshot(), ts: Date.now() }));
      ws.send(JSON.stringify({ type: 'session-hydrate', session: liveSessionSnapshot(), ts: Date.now() }));
    },
    onStatus() {
      return statusSnapshot();
    },
    async onConnect(body) {
      return switchSource(body || {});
    },
    async onPlatforms(body) {
      return configurePlatform(body || {});
    },
    onIngest(body) {
      const ev = {
        type: String(body.type || 'comment').slice(0, 32),
        platform: String(body.platform || 'custom').toLowerCase().slice(0, 24),
        user: String(body.user || 'viewer').slice(0, 80),
        ...(typeof body.text === 'string' ? { text: body.text.slice(0, 400) } : {}),
        ...(typeof body.gift === 'string' ? { gift: body.gift.slice(0, 80) } : {}),
        ...(Number.isFinite(Number(body.diamonds)) ? { diamonds: Number(body.diamonds) } : {}),
        ...(Number.isFinite(Number(body.count)) ? { count: Number(body.count) } : {}),
        ts: Date.now(),
      };
      emitLiveEvent(ev);
      return ev;
    },
    async onObs(body) {
      const b = body || {};
      if (b.action === 'disconnect') {
        obsManager.disconnect();
        return { ok: true, obs: obsManager.status() };
      }
      if (b.action === 'refresh') {
        const obs = await obsManager.refreshScenes();
        return { ok: true, obs };
      }
      const host = typeof b.host === 'string' && b.host.trim() ? b.host.trim() : '127.0.0.1';
      const port = Number(b.port) || 4455;
      const password = typeof b.password === 'string' ? b.password : '';
      args.obs = `${host}:${port}`;
      args.obsPass = password;
      const res = await obsManager.connect({ host, port, password });
      if (b.saveConf) saveCurrentConf({ obs: `${host}:${port}`, obsPass: password });
      return { ok: res.ok, obs: res.status };
    },
    onAction(action) {
      if (!action || typeof action !== 'object') return;
      if (action.do === 'obs') {
        const scene = typeof action.scene === 'string' ? action.scene : '';
        if (!scene) return;
        obsManager
          .setScene(scene)
          .then(() => console.log(`[obs] scene set: "${scene}"`))
          .catch((err) =>
            console.error(`[obs] setScene("${scene}") failed: ${err && err.message ? err.message : err}`)
          );
        return;
      }
      if (action.do === 'obs-source') {
        const scene = typeof action.scene === 'string' ? action.scene : '';
        const source = typeof action.source === 'string' ? action.source : '';
        if (!scene || !source) return;
        const enabled = action.enabled !== false;
        const sec = Math.max(0, Math.min(120, Number(action.seconds) || 0));
        obsManager
          .setSourceVisible(scene, source, enabled, sec)
          .then(() => console.log(`[obs] source "${source}" in "${scene}" -> ${enabled}${sec ? ` (${sec}s)` : ''}`))
          .catch((err) =>
            console.error(`[obs] setSourceVisible failed: ${err && err.message ? err.message : err}`)
          );
        return;
      }
      if (action.do === 'obs-filter') {
        const source = typeof action.source === 'string' ? action.source : '';
        const filter = typeof action.filter === 'string' ? action.filter : '';
        if (!source || !filter) return;
        const enabled = action.enabled !== false;
        const sec = Math.max(0, Math.min(120, Number(action.seconds) || 0));
        obsManager
          .setSourceFilter(source, filter, enabled, sec)
          .then(() => console.log(`[obs] filter "${filter}" on "${source}" -> ${enabled}${sec ? ` (${sec}s)` : ''}`))
          .catch((err) =>
            console.error(`[obs] setSourceFilter failed: ${err && err.message ? err.message : err}`)
          );
        return;
      }
      if (action.do === 'alert') {
        const rawMedia = typeof action.mediaUrl === 'string' ? action.mediaUrl : '';
        const mediaUrl = rawMedia.startsWith('/media/') ? rawMedia.slice(0, 200) : '';
        const mediaType = action.mediaType === 'video' ? 'video' : (mediaUrl ? 'image' : '');
        broadcast({
          type: 'alert',
          text: String(action.text || '').slice(0, 240),
          seconds: Math.max(1, Math.min(30, Number(action.seconds) || 4)),
          user: String(action.user || '').slice(0, 80),
          gift: String(action.gift || '').slice(0, 80),
          diamonds: Number(action.diamonds) || 0,
          confetti: Boolean(action.confetti),
          ...(mediaUrl ? { mediaUrl, mediaType } : {}),
          ts: Date.now(),
        });
        return;
      }
      if (action.do === 'wheel-spin') {
        const spin = {
          id: String(action.id || Date.now()),
          index: Math.max(0, Math.floor(Number(action.index) || 0)),
          label: String(action.label || '').slice(0, 60),
          by: String(action.by || 'Host').slice(0, 80),
          ts: Date.now(),
        };
        const next = stateStore.patch({ wheel: { lastSpin: spin } });
        broadcast({ type: 'state', state: next, ts: Date.now() });
        broadcast({ type: 'wheel-spin', spin, ts: Date.now() });
        return;
      }
      if (action.do === 'event' && action.event && typeof action.event === 'object') {
        const ev = { ...action.event, ts: Date.now() };
        emitLiveEvent(ev);
        return;
      }
      if (action.do === 'reset-session') {
        resetLiveSession();
        broadcast({ type: 'session-hydrate', session: liveSessionSnapshot(), ts: Date.now() });
        return;
      }
      console.log(`[action] ${JSON.stringify(action)}`);
    },
    onShutdown() {
      console.log('\n[bridge] shutdown requested from the UI — stopping');
      stopSource();
      stopAllPlatforms();
      loyaltyStore.flush();
      obsManager.disconnect();
      close();
      log.close();
      process.exit(0);
    },
  });

  broadcastRef = broadcast;

  const url = `http://${LOOPBACK_HOST}:${args.port}`;
  const eventsUrl = `ws://${LOOPBACK_HOST}:${args.port}/events`;
  console.log(`SHOWDECK bridge v${APP_VERSION} on ${url} — events at ${eventsUrl}`);

  // Start OBS connection in background if configured (auto-retries if OBS opens later).
  if (args.obs) {
    const parsed = parseHostPort(args.obs);
    if (!parsed) {
      fail(`invalid --obs address: ${args.obs} (expected host:port)`);
    }
    obsManager.connect({ host: parsed.host, port: parsed.port, password: args.obsPass || '' }).then((r) => {
      if (r.ok) console.log(`[obs] connected: ${parsed.host}:${parsed.port}`);
      else console.warn(`[obs] waiting for OBS at ${parsed.host}:${parsed.port} (auto-retrying)...`);
    });
  }

  // Boot initial event source. A failed live connect does NOT exit the bridge —
  // the UI still opens so the creator can inspect the error or start Mock Mode.
  const startupMode = resolveStartupMode(cli, conf);
  if (startupMode === 'mock') {
    await switchSource({ mode: 'mock', mockRate: args.mockRate });
  } else if (startupMode === 'tiktok' && args.handle) {
    await switchSource({ mode: 'tiktok', handle: args.handle, key: args.key });
  } else {
    console.log('[source] idle — pick Mock Mode or enter a TikTok handle right in the app');
  }

  // Start Twitch / Kick / YouTube multi-platform chat listeners if configured
  if (args.twitch) {
    configurePlatform({ platform: 'twitch', channel: args.twitch }).catch(() => {});
  }
  if (args.kick) {
    configurePlatform({ platform: 'kick', channel: args.kick }).catch(() => {});
  }
  if (args.youtube) {
    configurePlatform({ platform: 'youtube', channel: args.youtube }).catch(() => {});
  }

  if (!args.noOpen && process.env.NO_BROWSER !== '1') {
    openBrowser(url);
  }

  const shutdown = () => {
    stopSource();
    stopAllPlatforms();
    loyaltyStore.flush();
    obsManager.disconnect();
    close();
    log.close();
    process.exit(0);
  };
  process.on('SIGINT', () => { console.log('\n[bridge] shutting down'); shutdown(); });
  process.on('SIGTERM', shutdown);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain || fileURLToPath(import.meta.url).includes('$bunfs')) {
  main().catch((err) => {
    fail(`bridge failed: ${err && err.stack ? err.stack : err}`);
  });
}
