// SHOWDECK — Dedicated Creator Monitor (route #/monitor).
//
// Designed to be popped out onto a second screen facing the live creator
// (or pinned Always-on-Top in Compact mode on a single screen) while an
// admin/producer manages the stream from the Live Panel.
//
// Features:
//   - Live Viewers, Stream Duration clock, Diamonds/Goal, Likes, Follows, Top Gifter
//   - Active TikTok PK Battle tug-of-war bar (appears automatically during battles)
//   - Private Producer Cue teleprompter banner (never shown on OBS!)
//   - Auto-highlighted chat (questions ?, mentions/keywords, big gifts, coin drops)
//   - Live chat search, Jump-to-Latest button, Pin on Top, Compact mode, Shortcuts

import { registerTool } from '../main.js';
import { get as getBrand, applyRemote as applyRemoteBrand } from '../store/brand.js';
import { on as busOn } from '../core/bus.js';
import { startBridge, onEvent } from '../live/ws.js';
import { checkModeration } from '../core/engage-core.js';
import { classifyHighlight, matchesChatSearch, formatStreamDuration } from '../core/highlights-core.js';
import { formatClock } from '../core/state-defaults.js';

const FONT_SIZE_KEY = 'showdeck.monitor.fontSize';
const COMPACT_KEY = 'showdeck.monitor.compact';
const MAX_CHAT_ROWS = 80;
const MAX_ACTIVITY_ROWS = 28;

const PLAT_META = {
  tiktok:    { tag: 'TT', bg: '#fe2c55', fg: '#ffffff' },
  twitch:    { tag: 'TW', bg: '#9146ff', fg: '#ffffff' },
  kick:      { tag: 'KK', bg: '#53fc18', fg: '#0a0f0a' },
  youtube:   { tag: 'YT', bg: '#ff0000', fg: '#ffffff' },
  instagram: { tag: 'IG', bg: '#e1306c', fg: '#ffffff' },
  facebook:  { tag: 'FB', bg: '#1877f2', fg: '#ffffff' },
  rumble:    { tag: 'RB', bg: '#85c742', fg: '#0a1205' },
  custom:    { tag: 'EX', bg: '#38bdf8', fg: '#091118' },
};

let cleanupWired = false;

function currentRoute() {
  return location.hash.replace(/^#\/?/, '').split('?')[0].trim() || 'home';
}

function wireCleanup() {
  if (cleanupWired) return;
  cleanupWired = true;
  window.addEventListener('hashchange', () => {
    if (currentRoute() !== 'monitor') document.body.classList.remove('monitor-mode');
  });
}

function makeBadge(platform) {
  const m = PLAT_META[String(platform || '').toLowerCase()];
  if (!m) return null;
  const s = document.createElement('span');
  s.className = 'cm-badge';
  s.textContent = m.tag;
  s.style.background = m.bg;
  s.style.color = m.fg;
  return s;
}

function ensureStyles() {
  if (document.getElementById('creator-monitor-css')) return;
  const style = document.createElement('style');
  style.id = 'creator-monitor-css';
  style.textContent = `
body.monitor-mode nav.sidebar,
body.monitor-mode footer.statusbar { display: none !important; }
body.monitor-mode #panel {
  margin: 0 !important; padding: 0 !important; max-width: none !important;
  height: 100vh; overflow: hidden;
}

.cm-shell {
  display: flex; flex-direction: column; height: 100vh;
  background: var(--bg, #141822); color: var(--text, #f4f6fb);
  --cm-chat-size: 22px;
}

/* Top Telemetry Strip */
.cm-topbar {
  display: flex; align-items: center; justify-content: space-between; gap: 14px;
  padding: 12px 20px; background: var(--panel, #1d2332); border-bottom: 1px solid var(--border, #323c54);
  flex-wrap: wrap;
}
.cm-shell.compact .cm-topbar { padding: 8px 14px; gap: 10px; }
.cm-brand-wrap { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.cm-channel {
  font-family: var(--font-display); font-size: 19px; font-weight: 800;
  letter-spacing: 0.04em; color: var(--text-strong, #fff);
}
.cm-pill {
  font-family: var(--font-mono); font-size: 11px; font-weight: 700; letter-spacing: 0.08em;
  padding: 4px 11px; border-radius: 999px; border: 1px solid var(--border, #323c54);
  color: var(--muted); background: var(--bg, #141822); font-variant-numeric: tabular-nums;
}
.cm-pill.live { color: var(--text-strong, #fff); border-color: var(--accent-border); background: var(--accent-dim); }
.cm-pill.demo { color: var(--warn); border-color: rgba(245,185,66,0.55); background: rgba(245,185,66,0.14); }

.cm-stats { display: flex; align-items: center; gap: 18px; flex-wrap: wrap; }
.cm-stat { display: flex; flex-direction: column; }
.cm-stat .k {
  font-family: var(--font-mono); font-size: 10px; letter-spacing: 0.11em;
  text-transform: uppercase; color: var(--muted);
}
.cm-stat .v {
  font-family: var(--font-mono); font-size: 22px; font-weight: 800; color: var(--text-strong, #fff);
  line-height: 1.1; font-variant-numeric: tabular-nums;
}
.cm-shell.compact .cm-stat .v { font-size: 17px; }
.cm-shell.compact .cm-goal-wrap,
.cm-shell.compact .cm-stat-top { display: none; }
.cm-goal-wrap { min-width: 170px; }
.cm-goal-bar {
  height: 7px; border-radius: 999px; background: var(--bg, #141822);
  border: 1px solid var(--border, #323c54); overflow: hidden; margin-top: 5px;
}
.cm-goal-fill {
  height: 100%; width: 0%; background: var(--accent); border-radius: 999px;
  transition: width 0.35s ease;
}

.cm-controls { display: flex; align-items: center; gap: 5px; opacity: 0.85; transition: opacity 0.15s ease; flex-wrap: wrap; }
.cm-topbar:hover .cm-controls { opacity: 1; }
.cm-ctrl-btn {
  background: var(--panel-2, #262e42); border: 1px solid var(--border, #323c54); color: var(--text, #e4e8f4);
  border-radius: 6px; padding: 5px 9px; font-family: var(--font-mono);
  font-size: 11.5px; font-weight: 700; cursor: pointer;
}
.cm-ctrl-btn:hover { border-color: var(--accent); color: var(--text-strong, #fff); }
.cm-ctrl-btn.active { border-color: var(--accent); background: var(--accent-dim); color: var(--text-strong, #fff); }

/* PK Battle Bar */
.cm-battle {
  display: none; flex-direction: column; gap: 6px;
  padding: 10px 22px; background: linear-gradient(90deg, rgba(230,57,70,0.16), rgba(56,189,248,0.16));
  border-bottom: 1px solid var(--border, #323c54);
}
.cm-battle-head {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  font-family: var(--font-display); font-size: 15px; font-weight: 800; color: var(--text-strong, #fff);
}
.cm-battle-tag {
  font-family: var(--font-mono); font-size: 10.5px; letter-spacing: 0.12em;
  padding: 2px 8px; border-radius: 999px; background: var(--accent); color: #fff;
}
.cm-battle-track {
  height: 10px; border-radius: 999px; overflow: hidden;
  background: #38bdf8; display: flex; border: 1px solid var(--border, #323c54);
}
.cm-battle-fill-a {
  height: 100%; background: #fe2c55; transition: width 0.35s ease;
}

/* Private Producer Cue Teleprompter Banner (never shown on OBS!) */
.cm-cue {
  display: none; align-items: center; justify-content: center; gap: 14px;
  padding: 14px 24px; text-align: center;
  background: linear-gradient(90deg, rgba(245, 185, 66, 0.18), rgba(245, 185, 66, 0.28), rgba(245, 185, 66, 0.18));
  border-bottom: 2px solid #f5b942;
  animation: cm-cue-pop 0.3s ease;
}
.cm-cue.urgent {
  background: linear-gradient(90deg, rgba(230, 57, 70, 0.25), rgba(230, 57, 70, 0.38), rgba(230, 57, 70, 0.25));
  border-bottom-color: #e63946;
}
.cm-cue-tag {
  font-family: var(--font-mono); font-size: 12px; font-weight: 800;
  letter-spacing: 0.14em; padding: 4px 10px; border-radius: 6px;
  background: #f5b942; color: #101218; flex: none;
}
.cm-cue.urgent .cm-cue-tag { background: #e63946; color: #fff; }
.cm-cue-text {
  font-family: var(--font-display); font-size: 26px; font-weight: 800; color: #ffffff;
  line-height: 1.2;
}
@keyframes cm-cue-pop {
  from { opacity: 0; transform: translateY(-8px); }
  to   { opacity: 1; transform: none; }
}

/* Shortcuts hint strip */
.cm-shortcuts {
  display: none; gap: 14px; flex-wrap: wrap; align-items: center;
  padding: 7px 20px; background: var(--sidebar-bg, #171c28);
  border-bottom: 1px solid var(--border, #323c54);
  font-family: var(--font-mono); font-size: 11px; color: var(--muted);
}
.cm-shortcuts kbd {
  background: var(--panel-2, #262e42); border: 1px solid var(--border, #323c54);
  border-radius: 4px; padding: 1px 5px; color: var(--text-strong, #fff); font-weight: 700;
}

/* Main Split Workspace */
.cm-body {
  flex: 1; min-height: 0; display: grid;
  grid-template-columns: minmax(0, 1.9fr) minmax(300px, 0.9fr);
  gap: 0;
}
.cm-shell.compact .cm-body { grid-template-columns: 1fr; }
.cm-shell.compact .cm-rail { display: none; }
@media (max-width: 820px) {
  .cm-body { grid-template-columns: 1fr; }
  .cm-rail { display: none; }
}

.cm-chat-col {
  display: flex; flex-direction: column; min-height: 0; position: relative;
  padding: 14px 20px; border-right: 1px solid var(--border, #323c54);
}
.cm-shell.compact .cm-chat-col { padding: 10px 14px; border-right: 0; }

.cm-chat-toolbar {
  display: flex; align-items: center; gap: 8px; margin-bottom: 10px;
}
.cm-search {
  flex: 1; background: var(--panel, #1d2332); border: 1px solid var(--border, #323c54);
  color: var(--text, #f4f6fb); border-radius: 8px; padding: 6px 11px;
  font-size: 13px; font-family: inherit;
}
.cm-search:focus { outline: none; border-color: var(--accent); }
.cm-search-clear {
  display: none; background: var(--panel-2, #262e42); border: 1px solid var(--border, #323c54);
  color: var(--muted); border-radius: 6px; padding: 5px 9px; font-size: 12px; cursor: pointer;
}
.cm-jump-btn {
  display: none; position: absolute; right: 28px; bottom: 20px; z-index: 5;
  background: var(--accent); color: #fff; border: 0; border-radius: 999px;
  padding: 7px 14px; font-family: var(--font-mono); font-size: 12px; font-weight: 800;
  cursor: pointer; box-shadow: 0 6px 18px rgba(0,0,0,0.35);
}

.cm-pinned {
  display: none; margin-bottom: 12px; padding: 12px 16px; border-radius: 14px;
  background: var(--accent-dim); border: 2px solid var(--accent);
}
.cm-pinned-kicker {
  font-family: var(--font-mono); font-size: 11px; font-weight: 800;
  letter-spacing: 0.14em; color: var(--accent); margin-bottom: 4px;
  display: flex; align-items: center; justify-content: space-between;
}
.cm-pinned-user { font-family: var(--font-display); font-size: 18px; font-weight: 800; color: var(--text-strong, #fff); }
.cm-pinned-text { font-size: calc(var(--cm-chat-size) + 3px); font-weight: 700; color: var(--text-strong, #fff); line-height: 1.28; margin-top: 3px; }

.cm-chat-feed {
  flex: 1; min-height: 0; overflow-y: auto;
  display: flex; flex-direction: column; gap: 9px;
  padding-right: 6px;
}
.cm-chat-empty {
  margin: auto; text-align: center; color: var(--muted); font-size: 17px;
}
.cm-chat-row {
  padding: 11px 15px; border-radius: 12px;
  background: var(--panel, #1d2332); border: 1px solid var(--border, #323c54);
  font-size: var(--cm-chat-size); line-height: 1.38;
  word-break: break-word;
}
.cm-chat-row.hl-question {
  border-left: 4px solid #38bdf8;
  background: rgba(56, 189, 248, 0.10);
}
.cm-chat-row.hl-keyword {
  border-left: 4px solid #a855f7;
  background: rgba(168, 85, 247, 0.14);
}
.cm-chat-row.hl-big-gift,
.cm-chat-row.hl-envelope {
  border: 2px solid #f5b942;
  background: rgba(245, 185, 66, 0.15);
}
.cm-hl-tag {
  display: inline-block; padding: 2px 7px; border-radius: 5px; margin-right: 8px;
  font-family: var(--font-mono); font-size: 10.5px; font-weight: 800; letter-spacing: 0.08em;
  vertical-align: middle; text-transform: uppercase;
}
.cm-hl-tag.q { background: rgba(56, 189, 248, 0.22); color: #7dd3fc; border: 1px solid rgba(56, 189, 248, 0.5); }
.cm-hl-tag.kw { background: rgba(168, 85, 247, 0.25); color: #e9d5ff; border: 1px solid rgba(168, 85, 247, 0.55); }
.cm-hl-tag.gold { background: rgba(245, 185, 66, 0.25); color: #fde68a; border: 1px solid rgba(245, 185, 66, 0.65); }
html[data-theme="light"] .cm-hl-tag.q { color: #0369a1; }
html[data-theme="light"] .cm-hl-tag.kw { color: #6b21a8; }
html[data-theme="light"] .cm-hl-tag.gold { color: #92400e; }

.cm-chat-user {
  font-family: var(--font-display); font-weight: 800; margin-right: 9px;
}
.cm-badge {
  display: inline-block; padding: 2px 7px; border-radius: 5px; margin-right: 9px;
  font-family: var(--font-mono); font-size: 12px; font-weight: 800; vertical-align: middle;
}

/* Right Activity Rail (Gifts, Follows, Poll, Timer) */
.cm-rail {
  display: flex; flex-direction: column; gap: 14px; min-height: 0;
  padding: 16px 18px; background: var(--sidebar-bg, #171c28); overflow-y: auto;
}
.cm-rail-sec {
  font-family: var(--font-mono); font-size: 10.5px; font-weight: 700;
  letter-spacing: 0.14em; text-transform: uppercase; color: var(--muted);
  margin-bottom: 8px;
}
.cm-widget-card {
  display: none; background: var(--panel, #1d2332); border: 1px solid var(--border, #323c54);
  border-radius: 12px; padding: 14px 16px;
}
.cm-timer-val {
  font-family: var(--font-mono); font-size: 36px; font-weight: 800; color: var(--text-strong, #fff);
  text-align: center; font-variant-numeric: tabular-nums;
}
.cm-activity-list {
  display: flex; flex-direction: column; gap: 8px;
}
.cm-act-row {
  padding: 10px 13px; border-radius: 10px; font-size: 15.5px; font-weight: 600;
  background: var(--panel, #1d2332); border: 1px solid var(--border, #323c54);
}
.cm-act-row.gift { border-color: rgba(245, 185, 66, 0.55); background: rgba(245, 185, 66, 0.12); color: #ffe299; }
.cm-act-row.big-gift {
  border: 2px solid #f5b942; background: rgba(245, 185, 66, 0.22); color: #fff3c4;
  box-shadow: 0 0 18px rgba(245, 185, 66, 0.25);
}
.cm-act-row.follow { border-color: rgba(52, 211, 153, 0.45); background: rgba(52, 211, 153, 0.1); color: #a7f3d0; }
html[data-theme="light"] .cm-act-row.gift { color: #92400e; background: rgba(245, 185, 66, 0.18); }
html[data-theme="light"] .cm-act-row.big-gift { color: #78350f; background: rgba(245, 185, 66, 0.28); }
html[data-theme="light"] .cm-act-row.follow { color: #065f46; background: rgba(52, 211, 153, 0.16); }
html[data-theme="light"] .cm-cue-text { color: #151926; }
.cm-poll-row { font-size: 15px; margin-bottom: 7px; }
.cm-poll-bar { height: 8px; background: var(--bg, #141822); border-radius: 999px; overflow: hidden; margin-top: 3px; }
.cm-poll-fill { height: 100%; background: var(--accent); border-radius: 999px; }
`;
  document.head.appendChild(style);
}

registerTool('monitor', {
  title: 'Creator Monitor',
  group: 'LIVE',
  mount(el) {
    ensureStyles();
    document.body.classList.add('monitor-mode');
    wireCleanup();
    startBridge({ loyalty: false });

    let brand = getBrand();
    let goalTarget = 5000;
    let moderation = { blockedUsers: [], blockedWords: [], blockLinks: false };
    let highlights = { enabled: true, questions: true, keywords: [], bigGiftDiamonds: 100 };
    let timerState = null;
    let startedAt = null;
    let currentMeta = { mode: 'idle', handle: '' };
    let battleState = null;
    const stats = { diamonds: 0, likes: 0, follows: 0, viewers: 0, peakViewers: 0 };
    const giftTotals = new Map();
    let topGifter = { user: '', total: 0 };
    const chatBuffer = []; // keeps raw events so live search filters instantaneously
    let searchQuery = '';
    let autoScroll = true;
    let pinnedOnTop = false;
    let compactMode = localStorage.getItem(COMPACT_KEY) === '1';

    let fontSize = Number(localStorage.getItem(FONT_SIZE_KEY)) || 22;
    fontSize = Math.max(16, Math.min(36, fontSize));

    const shell = document.createElement('div');
    shell.className = 'cm-shell' + (compactMode ? ' compact' : '');
    shell.style.setProperty('--cm-chat-size', fontSize + 'px');

    // -- Top Bar ------------------------------------------------------------
    const topbar = document.createElement('div');
    topbar.className = 'cm-topbar';

    const brandWrap = document.createElement('div');
    brandWrap.className = 'cm-brand-wrap';
    const chanEl = document.createElement('div');
    chanEl.className = 'cm-channel';
    chanEl.textContent = brand.name || 'CREATOR MONITOR';
    const pillEl = document.createElement('span');
    pillEl.className = 'cm-pill';
    pillEl.textContent = 'STANDBY';
    brandWrap.append(chanEl, pillEl);

    const statsWrap = document.createElement('div');
    statsWrap.className = 'cm-stats';
    function makeStat(label, extraClass = '') {
      const box = document.createElement('div');
      box.className = 'cm-stat' + (extraClass ? ' ' + extraClass : '');
      const k = document.createElement('span');
      k.className = 'k';
      k.textContent = label;
      const v = document.createElement('span');
      v.className = 'v';
      v.textContent = '0';
      box.append(k, v);
      statsWrap.appendChild(box);
      return { box, k, v };
    }
    const stViewers = makeStat('Viewers');
    const stDiam = makeStat('Diamonds');
    const goalWrap = document.createElement('div');
    goalWrap.className = 'cm-stat cm-goal-wrap';
    const goalLbl = document.createElement('span');
    goalLbl.className = 'k';
    goalLbl.textContent = 'GOAL 0%';
    const goalBar = document.createElement('div');
    goalBar.className = 'cm-goal-bar';
    const goalFill = document.createElement('div');
    goalFill.className = 'cm-goal-fill';
    goalBar.appendChild(goalFill);
    goalWrap.append(goalLbl, goalBar);
    statsWrap.appendChild(goalWrap);

    const stLikes = makeStat('Likes');
    const stFollows = makeStat('Follows');
    const stTop = makeStat('Top Gifter', 'cm-stat-top');
    stTop.v.textContent = '—';
    stTop.v.style.fontSize = '17px';

    const ctrls = document.createElement('div');
    ctrls.className = 'cm-controls';

    const hasNativeFloat = Boolean(window.__showdeckNative && typeof window.__showdeckNative.setAlwaysOnTop === 'function');
    const pinBtn = document.createElement('button');
    pinBtn.type = 'button';
    pinBtn.className = 'cm-ctrl-btn';
    pinBtn.textContent = '📌 Pin';
    pinBtn.title = hasNativeFloat
      ? 'Keep Creator Monitor floating above other windows (shortcut: P)'
      : 'Pin Always-on-Top works in the native SHOWDECK desktop app';
    function setPinState(next) {
      pinnedOnTop = Boolean(next);
      pinBtn.classList.toggle('active', pinnedOnTop);
      pinBtn.textContent = pinnedOnTop ? '📌 Pinned' : '📌 Pin';
      if (hasNativeFloat) {
        window.__showdeckNative.setAlwaysOnTop(pinnedOnTop);
      }
    }
    pinBtn.addEventListener('click', () => setPinState(!pinnedOnTop));

    const compactBtn = document.createElement('button');
    compactBtn.type = 'button';
    compactBtn.className = 'cm-ctrl-btn' + (compactMode ? ' active' : '');
    compactBtn.textContent = '◧ Compact';
    compactBtn.title = 'Toggle single-column compact mode for floating on one screen (shortcut: C)';
    function setCompactMode(next) {
      compactMode = Boolean(next);
      shell.classList.toggle('compact', compactMode);
      compactBtn.classList.toggle('active', compactMode);
      try { localStorage.setItem(COMPACT_KEY, compactMode ? '1' : '0'); } catch { /* ignore */ }
    }
    compactBtn.addEventListener('click', () => setCompactMode(!compactMode));

    function setFontSize(next) {
      fontSize = Math.max(16, Math.min(36, next));
      shell.style.setProperty('--cm-chat-size', fontSize + 'px');
      try { localStorage.setItem(FONT_SIZE_KEY, String(fontSize)); } catch { /* ignore */ }
    }
    const smBtn = document.createElement('button');
    smBtn.type = 'button';
    smBtn.className = 'cm-ctrl-btn';
    smBtn.textContent = 'A-';
    smBtn.title = 'Smaller chat text (shortcut: -)';
    smBtn.addEventListener('click', () => setFontSize(fontSize - 2));

    const lgBtn = document.createElement('button');
    lgBtn.type = 'button';
    lgBtn.className = 'cm-ctrl-btn';
    lgBtn.textContent = 'A+';
    lgBtn.title = 'Larger chat text (shortcut: +)';
    lgBtn.addEventListener('click', () => setFontSize(fontSize + 2));

    const themeBtn = document.createElement('button');
    themeBtn.type = 'button';
    themeBtn.className = 'cm-ctrl-btn';
    const syncMonTheme = () => {
      const isL = document.documentElement.getAttribute('data-theme') === 'light';
      themeBtn.textContent = isL ? '☾ Slate' : '☀ Light';
    };
    syncMonTheme();
    themeBtn.addEventListener('click', () => {
      const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'slate' : 'light';
      if (next === 'light') document.documentElement.setAttribute('data-theme', 'light');
      else document.documentElement.removeAttribute('data-theme');
      try { localStorage.setItem('showdeck.theme', next); } catch { /* ignore */ }
      syncMonTheme();
    });

    const fsBtn = document.createElement('button');
    fsBtn.type = 'button';
    fsBtn.className = 'cm-ctrl-btn';
    fsBtn.textContent = '⛶';
    fsBtn.title = 'Fullscreen (shortcut: F)';
    fsBtn.addEventListener('click', () => {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
      else document.exitFullscreen?.().catch(() => {});
    });

    const helpBtn = document.createElement('button');
    helpBtn.type = 'button';
    helpBtn.className = 'cm-ctrl-btn';
    helpBtn.textContent = '?';
    helpBtn.title = 'Keyboard shortcuts';

    ctrls.append(pinBtn, compactBtn, themeBtn, smBtn, lgBtn, fsBtn, helpBtn);
    topbar.append(brandWrap, statsWrap, ctrls);

    // -- Shortcuts Hint Strip ----------------------------------------------
    const shortcutsBar = document.createElement('div');
    shortcutsBar.className = 'cm-shortcuts';
    shortcutsBar.innerHTML =
      '<span><kbd>/</kbd> Search chat</span>' +
      '<span><kbd>J</kbd> / <kbd>End</kbd> Jump to latest</span>' +
      '<span><kbd>Esc</kbd> Clear search / spotlight</span>' +
      '<span><kbd>+</kbd> <kbd>-</kbd> Text size</span>' +
      '<span><kbd>P</kbd> Pin on top</span>' +
      '<span><kbd>C</kbd> Compact</span>' +
      '<span><kbd>F</kbd> Fullscreen</span>';
    helpBtn.addEventListener('click', () => {
      const open = shortcutsBar.style.display === 'flex';
      shortcutsBar.style.display = open ? 'none' : 'flex';
      helpBtn.classList.toggle('active', !open);
    });

    // -- PK Battle Bar ------------------------------------------------------
    const battleBar = document.createElement('div');
    battleBar.className = 'cm-battle';
    const battleHead = document.createElement('div');
    battleHead.className = 'cm-battle-head';
    const battleLeft = document.createElement('span');
    const battleMid = document.createElement('span');
    battleMid.className = 'cm-battle-tag';
    battleMid.textContent = '⚔ PK BATTLE';
    const battleRight = document.createElement('span');
    battleHead.append(battleLeft, battleMid, battleRight);
    const battleTrack = document.createElement('div');
    battleTrack.className = 'cm-battle-track';
    const battleFillA = document.createElement('div');
    battleFillA.className = 'cm-battle-fill-a';
    battleFillA.style.width = '50%';
    battleTrack.appendChild(battleFillA);
    battleBar.append(battleHead, battleTrack);

    // -- Private Producer Cue Banner ---------------------------------------
    const cueBar = document.createElement('div');
    cueBar.className = 'cm-cue';
    const cueTag = document.createElement('span');
    cueTag.className = 'cm-cue-tag';
    cueTag.textContent = 'PRODUCER CUE';
    const cueText = document.createElement('span');
    cueText.className = 'cm-cue-text';
    cueBar.append(cueTag, cueText);

    // -- Main Split Body ----------------------------------------------------
    const body = document.createElement('div');
    body.className = 'cm-body';

    const chatCol = document.createElement('div');
    chatCol.className = 'cm-chat-col';

    // Chat search toolbar
    const chatToolbar = document.createElement('div');
    chatToolbar.className = 'cm-chat-toolbar';
    const searchIn = document.createElement('input');
    searchIn.type = 'search';
    searchIn.className = 'cm-search';
    searchIn.placeholder = 'Search chat or viewer… (press /)';
    const searchClearBtn = document.createElement('button');
    searchClearBtn.type = 'button';
    searchClearBtn.className = 'cm-search-clear';
    searchClearBtn.textContent = 'Clear';
    searchClearBtn.addEventListener('click', () => {
      searchIn.value = '';
      searchQuery = '';
      searchClearBtn.style.display = 'none';
      rebuildChatFeed();
    });
    searchIn.addEventListener('input', () => {
      searchQuery = searchIn.value.trim();
      searchClearBtn.style.display = searchQuery ? 'inline-block' : 'none';
      rebuildChatFeed();
    });
    chatToolbar.append(searchIn, searchClearBtn);

    const pinnedCard = document.createElement('div');
    pinnedCard.className = 'cm-pinned';
    const pinnedKicker = document.createElement('div');
    pinnedKicker.className = 'cm-pinned-kicker';
    const pinnedKickerTxt = document.createElement('span');
    pinnedKickerTxt.textContent = '★ SPOTLIGHTED COMMENT';
    const pinnedDismiss = document.createElement('button');
    pinnedDismiss.type = 'button';
    pinnedDismiss.className = 'cm-ctrl-btn';
    pinnedDismiss.textContent = 'Dismiss (Esc)';
    async function dismissPinned() {
      try {
        const res = await fetch('/featured', { method: 'DELETE' });
        if (res.status !== 204 && !res.ok) throw new Error('HTTP ' + res.status);
        renderPinned(null);
      } catch {
        pinnedDismiss.textContent = 'Dismiss failed';
        setTimeout(() => { pinnedDismiss.textContent = 'Dismiss (Esc)'; }, 1800);
      }
    }
    pinnedDismiss.addEventListener('click', dismissPinned);
    pinnedKicker.append(pinnedKickerTxt, pinnedDismiss);
    const pinnedUser = document.createElement('div');
    pinnedUser.className = 'cm-pinned-user';
    const pinnedText = document.createElement('div');
    pinnedText.className = 'cm-pinned-text';
    pinnedCard.append(pinnedKicker, pinnedUser, pinnedText);

    const chatFeed = document.createElement('div');
    chatFeed.className = 'cm-chat-feed';
    const chatEmpty = document.createElement('div');
    chatEmpty.className = 'cm-chat-empty';
    chatEmpty.textContent = 'Waiting for live chat… (likes are counted in the top bar)';
    chatFeed.appendChild(chatEmpty);

    const jumpBtn = document.createElement('button');
    jumpBtn.type = 'button';
    jumpBtn.className = 'cm-jump-btn';
    jumpBtn.textContent = '↓ Jump to latest';
    function jumpToLatest() {
      autoScroll = true;
      chatFeed.scrollTop = chatFeed.scrollHeight;
      jumpBtn.style.display = 'none';
    }
    jumpBtn.addEventListener('click', jumpToLatest);

    chatFeed.addEventListener('scroll', () => {
      const distFromBottom = chatFeed.scrollHeight - chatFeed.scrollTop - chatFeed.clientHeight;
      autoScroll = distFromBottom < 48;
      jumpBtn.style.display = autoScroll ? 'none' : 'block';
    });

    chatCol.append(chatToolbar, pinnedCard, chatFeed, jumpBtn);

    // Right rail
    const rail = document.createElement('div');
    rail.className = 'cm-rail';

    const timerCard = document.createElement('div');
    timerCard.className = 'cm-widget-card';
    const timerKicker = document.createElement('div');
    timerKicker.className = 'cm-rail-sec';
    timerKicker.textContent = 'SUBATHON TIMER';
    const timerVal = document.createElement('div');
    timerVal.className = 'cm-timer-val';
    timerCard.append(timerKicker, timerVal);

    const pollCard = document.createElement('div');
    pollCard.className = 'cm-widget-card';

    const actSec = document.createElement('div');
    actSec.className = 'cm-rail-sec';
    actSec.textContent = 'GIFTS, DROPS & NEW FOLLOWERS';
    const actList = document.createElement('div');
    actList.className = 'cm-activity-list';
    const actEmpty = document.createElement('div');
    actEmpty.style.cssText = 'color:#676e82;font-size:14px';
    actEmpty.textContent = 'Gifts, coin drops, subs & new followers appear here so you never miss a thank-you.';
    actList.appendChild(actEmpty);

    rail.append(timerCard, pollCard, actSec, actList);
    body.append(chatCol, rail);
    shell.append(topbar, shortcutsBar, battleBar, cueBar, body);
    el.appendChild(shell);

    // -- Rendering helpers --------------------------------------------------
    function renderPill() {
      pillEl.classList.remove('live', 'demo');
      const dur = formatStreamDuration(startedAt);
      const clockPart = dur ? ' · ' + dur : '';
      if (currentMeta.mode === 'tiktok' && currentMeta.handle) {
        pillEl.classList.add('live');
        pillEl.textContent = '● LIVE · @' + currentMeta.handle + clockPart;
      } else if (currentMeta.mode === 'mock') {
        pillEl.classList.add('demo');
        pillEl.textContent = '● DEMO MODE' + clockPart;
      } else {
        pillEl.textContent = 'STANDBY';
      }
    }

    function renderStats() {
      stViewers.v.textContent = stats.viewers > 0 ? stats.viewers.toLocaleString() : '—';
      stViewers.k.textContent = stats.peakViewers > 0 ? `VIEWERS (PEAK ${stats.peakViewers.toLocaleString()})` : 'VIEWERS';
      stDiam.v.textContent = stats.diamonds.toLocaleString();
      stLikes.v.textContent = stats.likes.toLocaleString();
      stFollows.v.textContent = stats.follows.toLocaleString();
      stTop.v.textContent = topGifter.user ? `${topGifter.user} (${topGifter.total.toLocaleString()})` : '—';
      const pct = Math.min(100, Math.round((stats.diamonds / Math.max(1, goalTarget)) * 100));
      goalLbl.textContent = `GOAL ${stats.diamonds.toLocaleString()} / ${goalTarget.toLocaleString()} (${pct}%)`;
      goalFill.style.width = pct + '%';
      goalFill.style.background = brand.accent || '#e63946';
    }

    function renderBattle(b) {
      battleState = b && typeof b === 'object' ? b : null;
      if (!battleState || !battleState.active || !Array.isArray(battleState.competitors) || battleState.competitors.length < 2) {
        battleBar.style.display = 'none';
        return;
      }
      const [a, c] = battleState.competitors;
      const sa = Number(a.score) || 0;
      const sb = Number(c.score) || 0;
      const total = sa + sb;
      const pctA = total > 0 ? Math.max(6, Math.min(94, Math.round((sa / total) * 100))) : 50;
      battleLeft.textContent = `${a.name || 'Host 1'} — ${sa.toLocaleString()}`;
      battleRight.textContent = `${sb.toLocaleString()} — ${c.name || 'Host 2'}`;
      battleFillA.style.width = pctA + '%';
      battleBar.style.display = 'flex';
    }

    function renderCue(cue) {
      if (!cue || !cue.text) {
        cueBar.style.display = 'none';
        return;
      }
      cueBar.classList.toggle('urgent', cue.level === 'urgent');
      cueTag.textContent = cue.level === 'urgent' ? 'URGENT CUE' : 'PRODUCER CUE';
      cueText.textContent = cue.text;
      cueBar.style.display = 'flex';
    }

    function renderPinned(item) {
      if (!item || !item.text) {
        pinnedCard.style.display = 'none';
        return;
      }
      pinnedUser.replaceChildren();
      const b = makeBadge(item.platform);
      if (b) pinnedUser.appendChild(b);
      pinnedUser.appendChild(document.createTextNode(item.user || 'Viewer'));
      pinnedText.textContent = item.text;
      pinnedCard.style.borderColor = brand.accent || '#e63946';
      pinnedCard.style.display = 'block';
    }

    function renderPoll(poll) {
      if (!poll || !poll.question || (!poll.active && !(poll.total > 0))) {
        pollCard.style.display = 'none';
        return;
      }
      pollCard.replaceChildren();
      const k = document.createElement('div');
      k.className = 'cm-rail-sec';
      k.textContent = (poll.active ? 'LIVE POLL · ' : 'POLL CLOSED · ') + (poll.total || 0) + ' votes';
      const q = document.createElement('div');
      q.style.cssText = 'font-weight:800;font-size:17px;margin-bottom:10px;color:var(--text-strong,#fff)';
      q.textContent = poll.question;
      pollCard.append(k, q);
      for (const opt of poll.options || []) {
        const r = document.createElement('div');
        r.className = 'cm-poll-row';
        r.textContent = `${opt.label} — ${opt.pct || 0}%`;
        const bar = document.createElement('div');
        bar.className = 'cm-poll-bar';
        const fl = document.createElement('div');
        fl.className = 'cm-poll-fill';
        fl.style.width = (opt.pct || 0) + '%';
        bar.appendChild(fl);
        r.appendChild(bar);
        pollCard.appendChild(r);
      }
      pollCard.style.display = 'block';
    }

    function renderTimer() {
      if (!timerState || !timerState.running) {
        timerCard.style.display = 'none';
        return;
      }
      const rem = timerState.endsAt
        ? Math.max(0, Math.ceil((timerState.endsAt - Date.now()) / 1000))
        : Math.max(0, Math.floor(timerState.remainingSec || 0));
      timerKicker.textContent = timerState.label || 'SUBATHON TIMER';
      timerVal.textContent = formatClock(rem || 0);
      timerCard.style.display = 'block';
    }

    const clockTick = setInterval(() => {
      if (!shell.isConnected) { clearInterval(clockTick); return; }
      renderTimer();
      renderPill();
    }, 1000);

    function buildChatRow(ev) {
      const hl = classifyHighlight(ev, highlights, brand.name || currentMeta.handle || '');
      const row = document.createElement('div');
      row.className = 'cm-chat-row';
      if (hl.reasons.includes('big-gift')) row.classList.add('hl-big-gift');
      else if (hl.reasons.includes('envelope')) row.classList.add('hl-envelope');
      else if (hl.reasons.includes('keyword')) row.classList.add('hl-keyword');
      else if (hl.reasons.includes('question')) row.classList.add('hl-question');

      const b = makeBadge(ev.platform);
      if (b) row.appendChild(b);

      if (hl.reasons.includes('big-gift')) {
        const tag = document.createElement('span');
        tag.className = 'cm-hl-tag gold';
        tag.textContent = '★ BIG GIFT';
        row.appendChild(tag);
      } else if (hl.reasons.includes('envelope')) {
        const tag = document.createElement('span');
        tag.className = 'cm-hl-tag gold';
        tag.textContent = '🪙 COIN DROP';
        row.appendChild(tag);
      } else {
        if (hl.reasons.includes('keyword')) {
          const tag = document.createElement('span');
          tag.className = 'cm-hl-tag kw';
          tag.textContent = 'MENTION';
          row.appendChild(tag);
        }
        if (hl.reasons.includes('question')) {
          const tag = document.createElement('span');
          tag.className = 'cm-hl-tag q';
          tag.textContent = 'QUESTION';
          row.appendChild(tag);
        }
      }

      const u = document.createElement('span');
      u.className = 'cm-chat-user';
      u.style.color = ev.color || brand.accent || '#38bdf8';
      u.textContent = (ev.user || 'viewer') + (ev.type === 'comment' ? ':' : '');
      const t = document.createElement('span');
      if (ev.type === 'gift') {
        t.textContent = ` sent ${ev.gift || 'Gift'} (${(Number(ev.diamonds) || 0).toLocaleString()} 💎)`;
      } else if (ev.type === 'envelope') {
        t.textContent = ` dropped a treasure box (${(Number(ev.coins) || 0).toLocaleString()} coins)`;
      } else {
        t.textContent = String(ev.text || '');
      }
      row.append(u, t);
      return row;
    }

    function rebuildChatFeed() {
      chatFeed.replaceChildren();
      let count = 0;
      for (const ev of chatBuffer) {
        if (!matchesChatSearch(ev, searchQuery)) continue;
        chatFeed.appendChild(buildChatRow(ev));
        count += 1;
      }
      if (count === 0) {
        chatEmpty.textContent = searchQuery
          ? `No chat messages match "${searchQuery}".`
          : 'Waiting for live chat… (likes are counted in the top bar)';
        chatFeed.appendChild(chatEmpty);
      } else if (autoScroll) {
        chatFeed.scrollTop = chatFeed.scrollHeight;
      }
    }

    function pushChatItem(ev) {
      if (ev.type === 'comment' && !checkModeration(ev, moderation).allowed) return;
      chatBuffer.push(ev);
      // The oldest match can expire even when the new event is hidden by search.
      if (chatBuffer.length > MAX_CHAT_ROWS) {
        const expired = chatBuffer.shift();
        if (searchQuery && matchesChatSearch(expired, searchQuery)) chatFeed.firstElementChild?.remove();
      }
      if (!matchesChatSearch(ev, searchQuery)) {
        if (!chatFeed.firstElementChild) rebuildChatFeed();
        return;
      }
      if (chatEmpty.parentNode) chatEmpty.remove();
      chatFeed.appendChild(buildChatRow(ev));
      while (chatFeed.children.length > MAX_CHAT_ROWS) chatFeed.removeChild(chatFeed.firstChild);
      if (autoScroll) {
        chatFeed.scrollTop = chatFeed.scrollHeight;
      } else {
        jumpBtn.style.display = 'block';
      }
    }

    function prependActivity(cls, text, platform) {
      if (actEmpty.parentNode) actEmpty.remove();
      const row = document.createElement('div');
      row.className = 'cm-act-row ' + cls;
      const b = makeBadge(platform);
      if (b) row.appendChild(b);
      row.appendChild(document.createTextNode(text));
      actList.prepend(row);
      while (actList.children.length > MAX_ACTIVITY_ROWS) actList.removeChild(actList.lastChild);
    }

    function applyMeta(meta) {
      if (!meta) return;
      const oldHandle = currentMeta.handle;
      currentMeta = { mode: meta.mode || 'idle', handle: meta.handle || '' };
      if (!brand.name && oldHandle !== currentMeta.handle) rebuildChatFeed();
      if (meta.liveSession && 'startedAt' in meta.liveSession) {
        startedAt = meta.liveSession.startedAt;
      }
      renderPill();
    }

    function applyRemoteState(st) {
      if (!st || typeof st !== 'object') return;
      // Every goal or poll update carries a fresh copy of the highlight settings.
      // Only these values affect how existing chat rows are drawn.
      const previousBrand = brand;
      const previousHighlights = highlights;
      if (st.brand) {
        brand = applyRemoteBrand(st.brand);
        chanEl.textContent = brand.name || 'CREATOR MONITOR';
      }
      if (st.goals && st.goals.diamonds) goalTarget = st.goals.diamonds;
      else if (st.goal && st.goal.target) goalTarget = st.goal.target;
      if (st.moderation) moderation = st.moderation;
      if (st.highlights) highlights = st.highlights;
      if (brand.name !== previousBrand.name || brand.accent !== previousBrand.accent ||
          JSON.stringify(highlights) !== JSON.stringify(previousHighlights)) {
        rebuildChatFeed();
      }
      if ('featured' in st) renderPinned(st.featured);
      if ('producerCue' in st) renderCue(st.producerCue);
      if ('poll' in st) renderPoll(st.poll);
      if ('timer' in st) { timerState = st.timer; renderTimer(); }
      renderStats();
    }

    const replaySigs = new Map();
    let receivedWsHydrate = false;
    let receivedLiveEvent = false;
    function evSig(ev) {
      return `${ev.platform || ''}|${ev.type}|${ev.ts || 0}|${ev.user || ''}|${ev.text || ev.gift || ev.coins || ''}|${ev.diamonds || 0}|${ev.count || 0}`;
    }

    function applyHydration(sess) {
      if (!sess || typeof sess !== 'object') return;
      stats.diamonds = Number(sess.stats && sess.stats.diamonds) || 0;
      stats.likes = Number(sess.stats && sess.stats.likes) || 0;
      stats.follows = Number(sess.stats && sess.stats.follows) || 0;
      stats.viewers = Number(sess.stats && sess.stats.viewers) || 0;
      stats.peakViewers = Number(sess.stats && sess.stats.peakViewers) || 0;
      if ('startedAt' in sess) startedAt = sess.startedAt;
      if ('battle' in sess) renderBattle(sess.battle);
      topGifter = (sess.topGifter && sess.topGifter.user)
        ? { user: sess.topGifter.user, total: Number(sess.topGifter.total) || 0 }
        : { user: '', total: 0 };
      giftTotals.clear();
      const hasAuthoritativeTotals = Boolean(sess.giftTotals && typeof sess.giftTotals === 'object');
      if (hasAuthoritativeTotals) {
        for (const [u, tot] of Object.entries(sess.giftTotals)) {
          const n = Number(tot) || 0;
          if (n > 0) giftTotals.set(u, n);
        }
      }
      replaySigs.clear();
      chatBuffer.length = 0;

      chatFeed.replaceChildren();
      actList.replaceChildren();
      const recent = Array.isArray(sess.recentEvents) ? sess.recentEvents : [];
      for (const ev of recent) {
        if (ev.type !== 'like') {
          const sig = evSig(ev);
          replaySigs.set(sig, (replaySigs.get(sig) || 0) + 1);
        }
        if (ev.type === 'comment') {
          pushChatItem(ev);
        } else if (ev.type === 'gift') {
          const d = Number(ev.diamonds) || 0;
          const u = ev.user || 'viewer';
          if (!hasAuthoritativeTotals) giftTotals.set(u, (giftTotals.get(u) || 0) + d);
          const isBig = classifyHighlight(ev, highlights, brand.name).reasons.includes('big-gift');
          prependActivity(isBig ? 'gift big-gift' : 'gift', `${u} sent ${ev.gift || 'Gift'} (${d.toLocaleString()} 💎)`, ev.platform);
          if (isBig) pushChatItem(ev);
        } else if (ev.type === 'envelope') {
          prependActivity('gift big-gift', `🪙 ${ev.user || 'Someone'} dropped ${Number(ev.coins || 0).toLocaleString()} coins!`, ev.platform);
          pushChatItem(ev);
        } else if (ev.type === 'follow') {
          prependActivity('follow', `${ev.user || 'Someone'} followed!`, ev.platform);
        } else if (ev.type === 'subscribe') {
          prependActivity('gift', `${ev.user || 'Someone'} subscribed!`, ev.platform);
        }
      }
      if (!hasAuthoritativeTotals && topGifter.user && topGifter.total > (giftTotals.get(topGifter.user) || 0)) {
        giftTotals.set(topGifter.user, topGifter.total);
      }
      if (chatFeed.children.length === 0) chatFeed.appendChild(chatEmpty);
      if (actList.children.length === 0) actList.appendChild(actEmpty);
      renderPill();
      renderStats();
    }

    const offEv = onEvent((ev) => {
      if (!shell.isConnected) { offEv(); return; }
      receivedLiveEvent = true;
      if (ev.type === 'viewers') {
        const v = Math.max(0, Math.floor(Number(ev.count) || 0));
        stats.viewers = v;
        if (v > stats.peakViewers) stats.peakViewers = v;
        renderStats();
        return;
      }
      if (ev.type === 'battle') {
        const prevList = (battleState && Array.isArray(battleState.competitors)) ? battleState.competitors : [];
        const incoming = Array.isArray(ev.competitors) ? ev.competitors : [];
        const merged = incoming.length > 0
          ? incoming.map((c, i) => {
              const m = prevList.find((p) => p.id && p.id === c.id) || prevList[i];
              return { id: String(c.id || i), name: c.name || (m && m.name) || `Host ${i + 1}`, score: Number(c.score) || 0 };
            })
          : prevList;
        renderBattle({ active: Boolean(ev.active), competitors: merged });
        return;
      }
      if (ev.type !== 'like') {
        const sig = evSig(ev);
        const pending = replaySigs.get(sig) || 0;
        if (pending > 0) {
          if (pending === 1) replaySigs.delete(sig);
          else replaySigs.set(sig, pending - 1);
          return;
        }
      }
      if (ev.type === 'comment') {
        pushChatItem(ev);
      } else if (ev.type === 'gift') {
        const d = Number(ev.diamonds) || 0;
        stats.diamonds += d;
        const u = ev.user || 'viewer';
        const tot = (giftTotals.get(u) || 0) + d;
        giftTotals.set(u, tot);
        if (tot > topGifter.total) topGifter = { user: u, total: tot };
        const isBig = classifyHighlight(ev, highlights, brand.name).reasons.includes('big-gift');
        prependActivity(isBig ? 'gift big-gift' : 'gift', `${u} sent ${ev.gift || 'Gift'} (${d.toLocaleString()} 💎)`, ev.platform);
        if (isBig) pushChatItem(ev);
        renderStats();
      } else if (ev.type === 'envelope') {
        prependActivity('gift big-gift', `🪙 ${ev.user || 'Someone'} dropped ${Number(ev.coins || 0).toLocaleString()} coins!`, ev.platform);
        pushChatItem(ev);
      } else if (ev.type === 'like') {
        stats.likes += Number(ev.count) || 0;
        renderStats();
      } else if (ev.type === 'follow') {
        stats.follows += 1;
        prependActivity('follow', `${ev.user || 'Someone'} followed!`, ev.platform);
        renderStats();
      } else if (ev.type === 'subscribe') {
        prependActivity('gift', `${ev.user || 'Someone'} subscribed!`, ev.platform);
      }
    });

    // Keyboard shortcuts for Creator Monitor
    function onKeyDown(e) {
      if (!shell.isConnected) {
        window.removeEventListener('keydown', onKeyDown);
        return;
      }
      const inSearch = e.target === searchIn;
      if (e.key === 'Escape') {
        if (searchQuery || inSearch) {
          searchIn.value = '';
          searchQuery = '';
          searchClearBtn.style.display = 'none';
          searchIn.blur();
          rebuildChatFeed();
        } else if (pinnedCard.style.display !== 'none') {
          dismissPinned();
        }
        return;
      }
      if (inSearch || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '/') {
        e.preventDefault();
        searchIn.focus();
      } else if (e.key === 'End' || e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        jumpToLatest();
      } else if (e.key === '+' || e.key === '=') {
        setFontSize(fontSize + 2);
      } else if (e.key === '-') {
        setFontSize(fontSize - 2);
      } else if (e.key === 'p' || e.key === 'P') {
        setPinState(!pinnedOnTop);
      } else if (e.key === 'c' || e.key === 'C') {
        setCompactMode(!compactMode);
      } else if (e.key === 'f' || e.key === 'F') {
        if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
        else document.exitFullscreen?.().catch(() => {});
      }
    }
    window.addEventListener('keydown', onKeyDown);

    // Sync Pin button if toggled from macOS Window menu
    function onFloatChanged(e) {
      if (!shell.isConnected) {
        window.removeEventListener('showdeck-float-changed', onFloatChanged);
        return;
      }
      pinnedOnTop = Boolean(e.detail);
      pinBtn.classList.toggle('active', pinnedOnTop);
      pinBtn.textContent = pinnedOnTop ? '📌 Pinned' : '📌 Pin';
    }
    window.addEventListener('showdeck-float-changed', onFloatChanged);

    const offHydrate = busOn('session-hydrate', (sess) => {
      if (!shell.isConnected) { offHydrate(); return; }
      receivedWsHydrate = true;
      applyHydration(sess);
    });
    const offState = busOn('bridge-state', (st) => {
      if (!shell.isConnected) { offState(); return; }
      applyRemoteState(st);
    });
    const offFeat = busOn('bridge-featured', (item) => {
      if (!shell.isConnected) { offFeat(); return; }
      renderPinned(item);
    });
    const offMeta = busOn('bridge-meta', (meta) => {
      if (!shell.isConnected) { offMeta(); return; }
      applyMeta(meta);
    });

    if (location.protocol === 'http:' || location.protocol === 'https:') {
      fetch('/api/status')
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!d || !shell.isConnected) return;
          applyMeta(d);
          if (d.state) applyRemoteState(d.state);
          if (d.liveSession && !receivedWsHydrate && !receivedLiveEvent) {
            applyHydration(d.liveSession);
          }
        })
        .catch(() => {});
    }

    renderPill();
    renderStats();

    return () => {
      clearInterval(clockTick);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('showdeck-float-changed', onFloatChanged);
      offEv();
      offHydrate();
      offState();
      offFeat();
      offMeta();
    };
  },
});
