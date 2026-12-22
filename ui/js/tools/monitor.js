// SHOWDECK — Dedicated Creator Monitor (route #/monitor).
//
// Designed to be popped out onto a second screen facing the live creator
// while an admin/producer manages the stream from the Live Panel on Screen 1.
//
// Zero clutter, high-contrast glanceable typography, private Producer Cue
// teleprompter banner (never shown on OBS!), spotlighted viewer question,
// huge live chat (filtered against trolls & liked-x1 spam), and recent gifts.

import { registerTool } from '../main.js';
import { get as getBrand, applyRemote as applyRemoteBrand } from '../store/brand.js';
import { on as busOn } from '../core/bus.js';
import { startBridge, onEvent } from '../live/ws.js';
import { checkModeration } from '../core/engage-core.js';

const FONT_SIZE_KEY = 'showdeck.monitor.fontSize';
const MAX_CHAT_ROWS = 40;
const MAX_ACTIVITY_ROWS = 24;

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

function fmtClock(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(r)}`;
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
  display: flex; align-items: center; justify-content: space-between; gap: 16px;
  padding: 14px 22px; background: var(--panel, #1d2332); border-bottom: 1px solid var(--border, #323c54);
  flex-wrap: wrap;
}
.cm-brand-wrap { display: flex; align-items: center; gap: 12px; }
.cm-channel {
  font-family: var(--font-display); font-size: 20px; font-weight: 800;
  letter-spacing: 0.04em; color: var(--text-strong, #fff);
}
.cm-pill {
  font-family: var(--font-mono); font-size: 11px; font-weight: 700; letter-spacing: 0.1em;
  padding: 4px 11px; border-radius: 999px; border: 1px solid var(--border, #323c54);
  color: var(--muted); background: var(--bg, #141822);
}
.cm-pill.live { color: var(--text-strong, #fff); border-color: var(--accent-border); background: var(--accent-dim); }
.cm-pill.demo { color: var(--warn); border-color: rgba(245,185,66,0.55); background: rgba(245,185,66,0.14); }

.cm-stats { display: flex; align-items: center; gap: 22px; flex-wrap: wrap; }
.cm-stat { display: flex; flex-direction: column; }
.cm-stat .k {
  font-family: var(--font-mono); font-size: 10px; letter-spacing: 0.12em;
  text-transform: uppercase; color: var(--muted);
}
.cm-stat .v {
  font-family: var(--font-mono); font-size: 24px; font-weight: 800; color: var(--text-strong, #fff);
  line-height: 1.1; font-variant-numeric: tabular-nums;
}
.cm-goal-wrap { min-width: 190px; }
.cm-goal-bar {
  height: 8px; border-radius: 999px; background: var(--bg, #141822);
  border: 1px solid var(--border, #323c54); overflow: hidden; margin-top: 5px;
}
.cm-goal-fill {
  height: 100%; width: 0%; background: var(--accent); border-radius: 999px;
  transition: width 0.35s ease;
}

.cm-controls { display: flex; align-items: center; gap: 6px; opacity: 0.78; transition: opacity 0.15s ease; }
.cm-topbar:hover .cm-controls { opacity: 1; }
.cm-ctrl-btn {
  background: var(--panel-2, #262e42); border: 1px solid var(--border, #323c54); color: var(--text, #e4e8f4);
  border-radius: 6px; padding: 5px 10px; font-family: var(--font-mono);
  font-size: 12px; font-weight: 700; cursor: pointer;
}
.cm-ctrl-btn:hover { border-color: var(--accent); color: var(--text-strong, #fff); }

/* Private Producer Cue Teleprompter Banner (never shown on OBS!) */
.cm-cue {
  display: none; align-items: center; justify-content: center; gap: 14px;
  padding: 16px 26px; text-align: center;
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
  font-family: var(--font-display); font-size: 28px; font-weight: 800; color: #ffffff;
  line-height: 1.2;
}
@keyframes cm-cue-pop {
  from { opacity: 0; transform: translateY(-8px); }
  to   { opacity: 1; transform: none; }
}

/* Main Split Workspace */
.cm-body {
  flex: 1; min-height: 0; display: grid;
  grid-template-columns: minmax(0, 1.9fr) minmax(300px, 0.9fr);
  gap: 0;
}
@media (max-width: 820px) {
  .cm-body { grid-template-columns: 1fr; }
  .cm-rail { display: none; }
}

.cm-chat-col {
  display: flex; flex-direction: column; min-height: 0;
  padding: 18px 22px; border-right: 1px solid var(--border, #323c54);
}

.cm-pinned {
  display: none; margin-bottom: 14px; padding: 14px 18px; border-radius: 14px;
  background: var(--accent-dim); border: 2px solid var(--accent);
}
.cm-pinned-kicker {
  font-family: var(--font-mono); font-size: 11px; font-weight: 800;
  letter-spacing: 0.14em; color: var(--accent); margin-bottom: 4px;
}
.cm-pinned-user { font-family: var(--font-display); font-size: 19px; font-weight: 800; color: var(--text-strong, #fff); }
.cm-pinned-text { font-size: calc(var(--cm-chat-size) + 4px); font-weight: 700; color: var(--text-strong, #fff); line-height: 1.28; margin-top: 3px; }

.cm-chat-feed {
  flex: 1; min-height: 0; overflow-y: auto;
  display: flex; flex-direction: column; gap: 10px;
  padding-right: 6px;
}
.cm-chat-empty {
  margin: auto; text-align: center; color: var(--muted); font-size: 18px;
}
.cm-chat-row {
  padding: 12px 16px; border-radius: 12px;
  background: var(--panel, #1d2332); border: 1px solid var(--border, #323c54);
  font-size: var(--cm-chat-size); line-height: 1.38;
  word-break: break-word;
}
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
  padding: 18px 20px; background: var(--sidebar-bg, #171c28); overflow-y: auto;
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
  font-family: var(--font-mono); font-size: 38px; font-weight: 800; color: var(--text-strong, #fff);
  text-align: center; font-variant-numeric: tabular-nums;
}
.cm-activity-list {
  display: flex; flex-direction: column; gap: 8px;
}
.cm-act-row {
  padding: 10px 13px; border-radius: 10px; font-size: 16px; font-weight: 600;
  background: var(--panel, #1d2332); border: 1px solid var(--border, #323c54);
}
.cm-act-row.gift { border-color: rgba(245, 185, 66, 0.55); background: rgba(245, 185, 66, 0.12); color: #ffe299; }
.cm-act-row.follow { border-color: rgba(52, 211, 153, 0.45); background: rgba(52, 211, 153, 0.1); color: #a7f3d0; }
html[data-theme="light"] .cm-act-row.gift { color: #92400e; background: rgba(245, 185, 66, 0.18); }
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
    startBridge();

    let brand = getBrand();
    let goalTarget = 5000;
    let moderation = { blockedUsers: [], blockedWords: [], blockLinks: false };
    let timerState = null;
    const stats = { diamonds: 0, likes: 0, follows: 0 };
    const giftTotals = new Map();
    let topGifter = { user: '', total: 0 };
    let fontSize = Number(localStorage.getItem(FONT_SIZE_KEY)) || 22;
    fontSize = Math.max(16, Math.min(36, fontSize));

    const shell = document.createElement('div');
    shell.className = 'cm-shell';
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
    function makeStat(label) {
      const box = document.createElement('div');
      box.className = 'cm-stat';
      const k = document.createElement('span');
      k.className = 'k';
      k.textContent = label;
      const v = document.createElement('span');
      v.className = 'v';
      v.textContent = '0';
      box.append(k, v);
      statsWrap.appendChild(box);
      return { box, v };
    }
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
    const stTop = makeStat('Top Gifter');
    stTop.v.textContent = '—';
    stTop.v.style.fontSize = '18px';

    const ctrls = document.createElement('div');
    ctrls.className = 'cm-controls';
    const smBtn = document.createElement('button');
    smBtn.type = 'button';
    smBtn.className = 'cm-ctrl-btn';
    smBtn.textContent = 'A-';
    smBtn.title = 'Smaller chat text';
    smBtn.addEventListener('click', () => {
      fontSize = Math.max(16, fontSize - 2);
      shell.style.setProperty('--cm-chat-size', fontSize + 'px');
      try { localStorage.setItem(FONT_SIZE_KEY, String(fontSize)); } catch { /* ignore */ }
    });
    const lgBtn = document.createElement('button');
    lgBtn.type = 'button';
    lgBtn.className = 'cm-ctrl-btn';
    lgBtn.textContent = 'A+';
    lgBtn.title = 'Larger chat text';
    lgBtn.addEventListener('click', () => {
      fontSize = Math.min(36, fontSize + 2);
      shell.style.setProperty('--cm-chat-size', fontSize + 'px');
      try { localStorage.setItem(FONT_SIZE_KEY, String(fontSize)); } catch { /* ignore */ }
    });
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
    fsBtn.textContent = '⛶ Fullscreen';
    fsBtn.addEventListener('click', () => {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
      else document.exitFullscreen?.().catch(() => {});
    });
    ctrls.append(themeBtn, smBtn, lgBtn, fsBtn);

    topbar.append(brandWrap, statsWrap, ctrls);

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

    const pinnedCard = document.createElement('div');
    pinnedCard.className = 'cm-pinned';
    const pinnedKicker = document.createElement('div');
    pinnedKicker.className = 'cm-pinned-kicker';
    pinnedKicker.textContent = '★ SPOTLIGHTED COMMENT';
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

    chatCol.append(pinnedCard, chatFeed);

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
    actSec.textContent = 'GIFTS & NEW FOLLOWERS';
    const actList = document.createElement('div');
    actList.className = 'cm-activity-list';
    const actEmpty = document.createElement('div');
    actEmpty.style.cssText = 'color:#676e82;font-size:14px';
    actEmpty.textContent = 'Gifts, subs & new followers appear here so you never miss a thank-you.';
    actList.appendChild(actEmpty);

    rail.append(timerCard, pollCard, actSec, actList);
    body.append(chatCol, rail);
    shell.append(topbar, cueBar, body);
    el.appendChild(shell);

    // -- Rendering helpers --------------------------------------------------
    function renderStats() {
      stDiam.v.textContent = stats.diamonds.toLocaleString();
      stLikes.v.textContent = stats.likes.toLocaleString();
      stFollows.v.textContent = stats.follows.toLocaleString();
      stTop.v.textContent = topGifter.user ? `${topGifter.user} (${topGifter.total.toLocaleString()})` : '—';
      const pct = Math.min(100, Math.round((stats.diamonds / Math.max(1, goalTarget)) * 100));
      goalLbl.textContent = `GOAL ${stats.diamonds.toLocaleString()} / ${goalTarget.toLocaleString()} (${pct}%)`;
      goalFill.style.width = pct + '%';
      goalFill.style.background = brand.accent || '#e63946';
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
      q.style.cssText = 'font-weight:800;font-size:17px;margin-bottom:10px;color:#fff';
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
      timerVal.textContent = fmtClock(rem);
      timerCard.style.display = 'block';
    }

    const timerTick = setInterval(() => {
      if (!shell.isConnected) { clearInterval(timerTick); return; }
      renderTimer();
    }, 500);

    function appendChat(ev) {
      if (!checkModeration(ev, moderation).allowed) return;
      if (chatEmpty.parentNode) chatEmpty.remove();
      const row = document.createElement('div');
      row.className = 'cm-chat-row';
      const b = makeBadge(ev.platform);
      if (b) row.appendChild(b);
      const u = document.createElement('span');
      u.className = 'cm-chat-user';
      u.style.color = ev.color || brand.accent || '#38bdf8';
      u.textContent = (ev.user || 'viewer') + ':';
      const t = document.createElement('span');
      t.textContent = String(ev.text || '');
      row.append(u, t);
      chatFeed.appendChild(row);
      while (chatFeed.children.length > MAX_CHAT_ROWS) chatFeed.removeChild(chatFeed.firstChild);
      chatFeed.scrollTop = chatFeed.scrollHeight;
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
      pillEl.classList.remove('live', 'demo');
      if (meta.mode === 'tiktok' && meta.handle) {
        pillEl.classList.add('live');
        pillEl.textContent = 'LIVE · @' + meta.handle;
      } else if (meta.mode === 'mock') {
        pillEl.classList.add('demo');
        pillEl.textContent = 'DEMO MODE';
      } else {
        pillEl.textContent = 'STANDBY';
      }
    }

    function applyRemoteState(st) {
      if (!st || typeof st !== 'object') return;
      if (st.brand) {
        brand = applyRemoteBrand(st.brand);
        chanEl.textContent = brand.name || 'CREATOR MONITOR';
      }
      if (st.goals && st.goals.diamonds) goalTarget = st.goals.diamonds;
      else if (st.goal && st.goal.target) goalTarget = st.goal.target;
      if (st.moderation) moderation = st.moderation;
      if ('featured' in st) renderPinned(st.featured);
      if ('producerCue' in st) renderCue(st.producerCue);
      if ('poll' in st) renderPoll(st.poll);
      if ('timer' in st) { timerState = st.timer; renderTimer(); }
      renderStats();
    }

    const seenEvents = new Set();
    function evSig(ev) {
      return `${ev.type}|${ev.ts || 0}|${ev.user || ''}|${ev.text || ev.gift || ''}`;
    }

    function applyHydration(sess) {
      if (!sess || typeof sess !== 'object') return;
      stats.diamonds = Number(sess.stats && sess.stats.diamonds) || 0;
      stats.likes = Number(sess.stats && sess.stats.likes) || 0;
      stats.follows = Number(sess.stats && sess.stats.follows) || 0;
      topGifter = (sess.topGifter && sess.topGifter.user)
        ? { user: sess.topGifter.user, total: Number(sess.topGifter.total) || 0 }
        : { user: '', total: 0 };
      giftTotals.clear();
      seenEvents.clear();

      chatFeed.replaceChildren();
      actList.replaceChildren();
      const recent = Array.isArray(sess.recentEvents) ? sess.recentEvents : [];
      for (const ev of recent) {
        seenEvents.add(evSig(ev));
        if (ev.type === 'comment') {
          appendChat(ev);
        } else if (ev.type === 'gift') {
          const d = Number(ev.diamonds) || 0;
          const u = ev.user || 'viewer';
          giftTotals.set(u, (giftTotals.get(u) || 0) + d);
          prependActivity('gift', `${u} sent ${ev.gift || 'Gift'} (${d.toLocaleString()} 💎)`, ev.platform);
        } else if (ev.type === 'follow') {
          prependActivity('follow', `${ev.user || 'Someone'} followed!`, ev.platform);
        } else if (ev.type === 'subscribe') {
          prependActivity('gift', `${ev.user || 'Someone'} subscribed!`, ev.platform);
        }
      }
      if (chatFeed.children.length === 0) chatFeed.appendChild(chatEmpty);
      if (actList.children.length === 0) actList.appendChild(actEmpty);
      renderStats();
    }

    const offEv = onEvent((ev) => {
      if (!shell.isConnected) { offEv(); return; }
      const sig = evSig(ev);
      if (ev.type !== 'like' && seenEvents.has(sig)) return;
      if (ev.type !== 'like') {
        seenEvents.add(sig);
        if (seenEvents.size > 200) seenEvents.delete(seenEvents.values().next().value);
      }
      if (ev.type === 'comment') {
        appendChat(ev);
      } else if (ev.type === 'gift') {
        const d = Number(ev.diamonds) || 0;
        stats.diamonds += d;
        const u = ev.user || 'viewer';
        const tot = (giftTotals.get(u) || 0) + d;
        giftTotals.set(u, tot);
        if (tot > topGifter.total) topGifter = { user: u, total: tot };
        prependActivity('gift', `${u} sent ${ev.gift || 'Gift'} (${d.toLocaleString()} 💎)`, ev.platform);
        renderStats();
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

    const offHydrate = busOn('session-hydrate', (sess) => {
      if (!shell.isConnected) { offHydrate(); return; }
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
          if (d.liveSession) applyHydration(d.liveSession);
        })
        .catch(() => {});
    }

    renderStats();
  },
});
