// SHOWDECK — UI kernel: tool registry, hash router & Home Launchpad dashboard.
// Plain ES modules, no build step, no network.

import { on as busOn } from './core/bus.js';
import * as brandStore from './store/brand.js';
import { initSession, getState, getBridgeStatus, switchBridgeSource, refreshStatus } from './live/session.js';

const registry = {};

// -- public API -----------------------------------------------------------

export function registerTool(id, def) {
  registry[id] = def;
}

export function emitStatus(text, cls = '') {
  const el = document.getElementById('bridge-status');
  if (!el) return;
  el.textContent = text;
  el.className = 'pill' + (cls ? ' ' + cls : '');
}

// -- router ---------------------------------------------------------------

function routeId() {
  const raw = location.hash.replace(/^#\/?/, '').split('?')[0].trim();
  return raw || 'home';
}

function setActiveNav(id) {
  for (const link of document.querySelectorAll('.nav-item')) {
    link.classList.toggle('active', link.getAttribute('href') === '#/' + id);
  }
}

function renderTodo(el) {
  const div = document.createElement('div');
  div.className = 'todo';
  div.textContent = 'coming in a later phase';
  el.appendChild(div);
}

let renderSeq = 0;
let unmount;

async function render() {
  const panel = document.getElementById('panel');
  if (!panel) return;
  const id = routeId();
  const seq = ++renderSeq;
  setActiveNav(id);

  // Boot the persistent live session on any non-OBS route so the status pill
  // stays live and gift rules never stop firing when switching tabs.
  if (id !== 'overlay-live' && id !== 'monitor') {
    // Initialisation already fetches status. Refresh logs on later visits.
    const started = initSession();
    if (!started && id === 'home') refreshStatus();
  }

  let def = registry[id];
  if (!def && /^[a-z0-9-]+$/i.test(id)) {
    try {
      await import('./tools/' + id + '.js');
    } catch {
      // missing module degrades to placeholder
    }
    if (seq !== renderSeq) return;
    def = registry[id];
  }

  // A mount may return a cleanup callback. Only the winning navigation
  // releases the previous view, leaving the shared live session running.
  if (typeof unmount === 'function') unmount();
  unmount = undefined;
  panel.innerHTML = '';
  if (def && typeof def.mount === 'function') {
    unmount = def.mount(panel);
  } else {
    renderTodo(panel);
  }
}

// -- Dynamic Studio Theme & ON AIR badge ----------------------------------

function hexToRgb(hex) {
  const m = String(hex || '').match(/^#?([0-9a-f]{6})$/i);
  if (!m) return [230, 57, 70];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function applyStudioAccent(hex) {
  const accent = /^#[0-9a-f]{6}$/i.test(String(hex || '')) ? hex : '#e63946';
  const [r, g, b] = hexToRgb(accent);
  const root = document.documentElement.style;
  root.setProperty('--accent', accent);
  root.setProperty('--accent-dim', `rgba(${r}, ${g}, ${b}, 0.14)`);
  root.setProperty('--accent-glow', `rgba(${r}, ${g}, ${b}, 0.16)`);
  root.setProperty('--accent-border', `rgba(${r}, ${g}, ${b}, 0.48)`);
}

function updateOnAirBadge() {
  const pill = document.getElementById('on-air-badge');
  const stopBtn = document.getElementById('sidebar-stop-btn');
  if (!pill) return;
  const txt = pill.querySelector('.on-air-txt');
  const s = getState();
  const mode = s && s.meta ? s.meta.mode : 'idle';
  pill.classList.remove('live', 'demo');
  if (mode === 'tiktok' && s.meta.handle) {
    pill.classList.add('live');
    if (txt) txt.textContent = 'LIVE · @' + s.meta.handle.slice(0, 12);
    if (stopBtn) {
      stopBtn.style.display = 'block';
      stopBtn.className = 'sidebar-stop-btn';
      stopBtn.textContent = '■ Disconnect @' + s.meta.handle.slice(0, 12);
    }
  } else if (mode === 'mock') {
    pill.classList.add('demo');
    if (txt) txt.textContent = 'DEMO MODE';
    if (stopBtn) {
      stopBtn.style.display = 'block';
      stopBtn.className = 'sidebar-stop-btn demo';
      stopBtn.textContent = '■ Stop Demo Mode';
    }
  } else {
    if (txt) txt.textContent = 'STANDBY';
    if (stopBtn) stopBtn.style.display = 'none';
  }
}

function applyTheme(mode) {
  const clean = mode === 'light' ? 'light' : 'slate';
  if (clean === 'light') document.documentElement.setAttribute('data-theme', 'light');
  else document.documentElement.removeAttribute('data-theme');
  const btn = document.getElementById('theme-toggle-btn');
  if (btn) btn.textContent = clean === 'light' ? '☾ Slate' : '☀ Light';
}

function wireGlobalShellControls() {
  try { applyTheme(localStorage.getItem('showdeck.theme') || 'slate'); } catch { /* ignore */ }
  const themeBtn = document.getElementById('theme-toggle-btn');
  if (themeBtn && !themeBtn.dataset.wired) {
    themeBtn.dataset.wired = '1';
    themeBtn.addEventListener('click', () => {
      const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'slate' : 'light';
      try { localStorage.setItem('showdeck.theme', next); } catch { /* ignore */ }
      applyTheme(next);
    });
  }
  window.addEventListener('storage', (e) => {
    if (e.key === 'showdeck.theme') applyTheme(e.newValue || 'slate');
  });

  const stopBtn = document.getElementById('sidebar-stop-btn');
  if (stopBtn && !stopBtn.dataset.wired) {
    stopBtn.dataset.wired = '1';
    stopBtn.addEventListener('click', async () => {
      stopBtn.disabled = true;
      try {
        const res = await switchBridgeSource({ mode: 'idle', saveConf: true });
        if (res && res.ok) emitStatus('stream disconnected — standby', 'warn');
        else emitStatus((res && res.error) || 'could not disconnect stream', 'err');
      } finally {
        stopBtn.disabled = false;
      }
    });
  }

  const quitBtn = document.getElementById('quit-app-btn');
  if (quitBtn && !quitBtn.dataset.wired) {
    quitBtn.dataset.wired = '1';
    let armed = false;
    let disarmTimer = null;
    quitBtn.addEventListener('click', async () => {
      if (!armed) {
        armed = true;
        quitBtn.classList.add('confirm');
        quitBtn.textContent = 'Click again to Quit';
        clearTimeout(disarmTimer);
        disarmTimer = setTimeout(() => {
          armed = false;
          quitBtn.classList.remove('confirm');
          quitBtn.textContent = '⏻ Quit SHOWDECK';
        }, 4000);
        return;
      }
      clearTimeout(disarmTimer);
      quitBtn.disabled = true;
      quitBtn.textContent = 'Stopping...';
      try {
        await fetch('/shutdown', { method: 'POST', headers: { 'X-Requested-With': 'showdeck' } });
      } catch { /* server may exit before reply finishes */ }
      const overlay = document.createElement('div');
      overlay.className = 'shutdown-overlay';
      overlay.innerHTML =
        '<div class="shutdown-card">' +
        '<h2>SHOWDECK has stopped</h2>' +
        '<p>The local server is shut down cleanly. You can close this browser tab now — or reopen SHOWDECK from Applications anytime.</p>' +
        '</div>';
      document.body.appendChild(overlay);
    });
  }
}

applyStudioAccent(brandStore.get().accent);
busOn('brand:changed', (b) => applyStudioAccent(b && b.accent));
busOn('session:updated', ({ kind }) => {
  if (kind === 'meta' || kind === 'status') updateOnAirBadge();
});

// Keep footer pill in sync globally
busOn('bridge-status', (st) => {
  if (!st) return;
  const cls = st.state === 'live' ? 'ok' : st.state === 'retrying' ? 'warn' : 'err';
  emitStatus('bridge: ' + st.state + (st.source ? ' (' + st.source + ')' : ''), cls);
  updateOnAirBadge();
  const note = document.getElementById('home-bridge-note');
  if (note) updateHomeNote(note);
});

function updateHomeNote(note) {
  const bst = getBridgeStatus();
  const version = getState().meta.version;
  note.textContent =
    'Bridge: ' + (bst ? bst.state : 'checking...') +
    (version ? ' · v' + version : '') +
    ' · Loopback only (127.0.0.1)';
}

// -- Home Launchpad Dashboard ---------------------------------------------

function ensureHomeStyles() {
  if (document.getElementById('home-launchpad-css')) return;
  const style = document.createElement('style');
  style.id = 'home-launchpad-css';
  style.textContent = `
.hm-root { max-width: 1020px; }
.hm-hero {
  display: flex; align-items: flex-end; justify-content: space-between;
  gap: 16px; flex-wrap: wrap; margin-bottom: 18px;
}
.hm-hero .panel-title { margin: 0 0 6px; font-size: 26px; }
.hm-hero .lede { margin: 0; }
.hm-hero-btns { display: flex; gap: 8px; flex-wrap: wrap; }
.hm-btn {
  background: var(--panel-2); border: 1px solid var(--border); color: var(--text);
  border-radius: 8px; padding: 8px 15px; font: inherit; font-size: 13px;
  font-weight: 600; cursor: pointer; text-decoration: none; display: inline-flex;
  align-items: center; gap: 6px;
}
.hm-btn:hover { border-color: var(--accent); color: #fff; background: var(--accent-dim); }
.hm-btn.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
.hm-btn.primary:hover { filter: brightness(1.1); }
.hm-btn.danger {
  border-color: rgba(230,57,70,.5); background: rgba(230,57,70,.12); color: #ff8a93;
}
.hm-grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(290px, 1fr)); gap: 14px; margin-bottom: 20px; }
.hm-card {
  background: var(--panel); border: 1px solid var(--border);
  border-radius: 12px; padding: 16px 18px; box-shadow: var(--card-shadow);
}
.hm-sec {
  font-family: var(--font-mono); font-size: 10px; font-weight: 700; letter-spacing: 0.14em;
  text-transform: uppercase; color: var(--muted); margin: 0 0 11px;
}
.hm-check-list { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 8px; }
.hm-check-item {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  font-size: 13px; padding: 6px 8px; border-radius: 7px; background: var(--bg);
  border: 1px solid var(--border);
}
.hm-check-item a { color: var(--accent); font-size: 12px; text-decoration: none; font-weight: 600; }
.hm-check-item a:hover { text-decoration: underline; }
.hm-dot { display: inline-block; width: 8px; height: 8px; border-radius: 999px; margin-right: 8px; background: var(--muted); }
.hm-dot.ok { background: var(--ok); }
.hm-dot.warn { background: var(--warn); }

.hm-tools-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(215px, 1fr)); gap: 10px; margin-bottom: 20px; }
.hm-tool {
  display: flex; flex-direction: column; gap: 5px; text-decoration: none;
  background: var(--panel); border: 1px solid var(--border); border-radius: 12px;
  padding: 15px 16px; box-shadow: var(--card-shadow);
  transition: transform 0.14s ease, border-color 0.14s ease, background 0.14s ease, box-shadow 0.14s ease;
}
.hm-tool:hover {
  transform: translateY(-2px);
  border-color: var(--accent-border);
  background: linear-gradient(180deg, var(--accent-dim), var(--panel));
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.36);
}
.hm-tool-grp { font-family: var(--font-mono); font-size: 9.5px; font-weight: 700; letter-spacing: 0.14em; color: var(--accent); opacity: 0.9; }
.hm-tool-name { font-family: var(--font-display); font-size: 15.5px; font-weight: 700; color: #ffffff; }
.hm-tool-desc { font-size: 12.2px; color: var(--muted); line-height: 1.45; }

.hm-sess-list { display: flex; flex-direction: column; gap: 6px; }
.hm-sess-row {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  font-size: 12.5px; padding: 6px 10px; border-radius: 7px;
  background: var(--bg); border: 1px solid var(--border);
}
.hm-sess-name { font-family: ui-monospace, Menlo, Consolas, monospace; color: var(--text); }
.hm-sess-meta { color: var(--muted); font-size: 11.5px; }
.hm-active-banner {
  display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
  padding: 12px 16px; border-radius: 12px; margin-bottom: 16px;
  border: 1px solid rgba(61, 214, 140, 0.45); background: rgba(61, 214, 140, 0.1);
}
.hm-active-banner.demo {
  border-color: rgba(245, 185, 66, 0.55); background: rgba(245, 185, 66, 0.12);
}
.hm-active-banner strong { color: #fff; font-size: 13.5px; }
.hm-active-banner span { color: var(--muted); font-size: 12.5px; display: block; margin-top: 2px; }
.hm-steps { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 7px; font-size: 12.5px; color: var(--muted); }
.hm-steps li { display: flex; gap: 8px; align-items: flex-start; }
.hm-step-num {
  flex: none; width: 20px; height: 20px; border-radius: 999px; display: inline-flex;
  align-items: center; justify-content: center; font-family: var(--font-mono); font-size: 10.5px;
  font-weight: 700; background: var(--accent-dim); border: 1px solid var(--accent-border); color: #fff;
}
.hm-steps b { color: var(--text); }
.hm-foot {
  margin-top: 22px; padding-top: 14px; border-top: 1px solid var(--border);
  display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
}
`;
  document.head.appendChild(style);
}

const TOOL_CARDS = [
  ['MAKE', 'Brand Kit', '#/brand', 'Channel name, colours, logo & all 6 social handles synced to OBS.'],
  ['MAKE', 'Overlay', '#/overlay', '20 live-preview presets, snap guides, resize handles & 16:9 / 9:16 PNGs.'],
  ['MAKE', 'Scene', '#/scene', 'Full-frame scenes (Breaking News, Versus, Starting Soon) with templates.'],
  ['MAKE', 'Thumbnail', '#/thumb', 'Chroma-key subject cutouts + bold outlined titles exported at 1280×720.'],
  ['LIVE', 'Live Panel', '#/live', 'Producer desk: manage chat, send private creator cues, soundboard, polls & rules.'],
  ['LIVE', 'Creator Monitor', '#/monitor', 'Clean 2nd-screen teleprompter view for the creator — big chat, stats, gifts & private cues.'],
  ['LIVE', 'Games', '#/games', 'Spin Wheel, Subathon Timer, Like Race & 2D-physics Gift Drop for OBS.'],
  ['POST', 'Clips', '#/clips', 'Auto-score session hype spikes on a visual timeline & build ffmpeg cuts.'],
  ['POST', 'Analytics', '#/analytics', 'Multi-session stream charts, platform mix & persistent Viewer Loyalty ranks.'],
  ['POST', 'Post', '#/post', 'Check character limits, ad-safety flags & copy formatted handle lines.'],
  ['POST', 'Calendar', '#/calendar', 'Drag-and-drop weekly stream planner with .ics calendar export.'],
  ['PROTECT', 'Safety', '#/safety', 'Verify loopback-only ports on Mac, Linux & Windows with plain-text scripts.'],
];

registerTool('home', {
  title: 'Home',
  group: 'HOME',
  mount(el) {
    ensureHomeStyles();

    const root = document.createElement('div');
    root.className = 'hm-root';

    const hero = document.createElement('div');
    hero.className = 'hm-hero';
    const heroText = document.createElement('div');
    const h = document.createElement('h1');
    h.className = 'panel-title';
    h.textContent = 'SHOWDECK Launchpad';
    const lede = document.createElement('p');
    lede.className = 'lede';
    lede.textContent =
      'Local-first creator studio for live streamers. Runs 100% on your computer (127.0.0.1) — quit anytime from the bottom-right button or your Mac menu bar.';
    heroText.append(h, lede);

    const heroBtns = document.createElement('div');
    heroBtns.className = 'hm-hero-btns';
    const primaryBtn = document.createElement('button');
    primaryBtn.type = 'button';
    primaryBtn.className = 'hm-btn primary';
    primaryBtn.textContent = '▶ Try Demo Mode';
    const openLive = document.createElement('a');
    openLive.className = 'hm-btn';
    openLive.href = '#/live';
    openLive.textContent = 'Open Live Panel →';
    heroBtns.append(primaryBtn, openLive);
    hero.append(heroText, heroBtns);
    root.appendChild(hero);

    // Clear Active Stream / Demo Mode Banner (hidden when Standby)
    const activeBanner = document.createElement('div');
    activeBanner.className = 'hm-active-banner';
    activeBanner.style.display = 'none';
    const activeInfo = document.createElement('div');
    const activeStopBtn = document.createElement('button');
    activeStopBtn.type = 'button';
    activeStopBtn.className = 'hm-btn danger';
    activeStopBtn.addEventListener('click', async () => {
      activeStopBtn.disabled = true;
      try {
        const res = await switchBridgeSource({ mode: 'idle', saveConf: true });
        if (!res || !res.ok) emitStatus((res && res.error) || 'could not stop stream', 'err');
      } finally {
        activeStopBtn.disabled = false;
      }
    });
    activeBanner.append(activeInfo, activeStopBtn);
    root.appendChild(activeBanner);

    primaryBtn.addEventListener('click', async () => {
      const s = getState();
      primaryBtn.disabled = true;
      try {
        if (s.meta.mode === 'mock' || s.meta.mode === 'tiktok') {
          const res = await switchBridgeSource({ mode: 'idle', saveConf: true });
          if (!res || !res.ok) emitStatus((res && res.error) || 'could not stop stream', 'err');
        } else {
          const res = await switchBridgeSource({ mode: 'mock', saveConf: false });
          if (res && res.ok) location.hash = '#/live';
          else emitStatus((res && res.error) || 'could not start demo mode', 'err');
        }
      } finally {
        primaryBtn.disabled = false;
      }
    });

    // Top 2-col: Quick Setup Guide + Pre-Stream Checklist
    const topGrid = document.createElement('div');
    topGrid.className = 'hm-grid-2';

    const guideCard = document.createElement('div');
    guideCard.className = 'hm-card';
    guideCard.innerHTML =
      '<div class="hm-sec">START HERE — 5-MINUTE TEST WALKTHROUGH</div>' +
      '<ol class="hm-steps">' +
      '<li><span class="hm-step-num">1</span><div><b>Set your channel look:</b> Open <a href="#/brand" style="color:var(--accent)">Brand Kit</a>, enter your name &amp; pick an accent colour.</div></li>' +
      '<li><span class="hm-step-num">2</span><div><b>Test offline first:</b> Click <b>Try Demo Mode</b> above to see fake chat, gifts &amp; soundboard pads in <a href="#/live" style="color:var(--accent)">Live Panel</a>. Stop it anytime with <b>■ Stop Demo Mode</b> in the sidebar.</div></li>' +
      '<li><span class="hm-step-num">3</span><div><b>Connect a real stream:</b> In <a href="#/live" style="color:var(--accent)">Live Panel</a>, type any live TikTok <code>@handle</code> and click <b>Connect TikTok LIVE</b>. Click <b>■ Disconnect</b> anytime to leave.</div></li>' +
      '<li><span class="hm-step-num">4</span><div><b>Try OBS overlays &amp; games:</b> Open <a href="#/games" style="color:var(--accent)">Games</a> to spin the wheel or copy an OBS Browser Source link.</div></li>' +
      '<li><span class="hm-step-num">5</span><div><b>Quit cleanly:</b> Click <b>⏻ Quit SHOWDECK</b> in the bottom-right bar (or <b>Quit SHOWDECK</b> from the Mac Dock / menu bar).</div></li>' +
      '</ol>';

    const checkCard = document.createElement('div');
    checkCard.className = 'hm-card';
    checkCard.innerHTML = '<div class="hm-sec">PRE-STREAM CHECKLIST</div>';
    const checkList = document.createElement('ul');
    checkList.className = 'hm-check-list';
    checkCard.appendChild(checkList);

    const sessSec = document.createElement('div');
    sessSec.className = 'hm-sec';
    sessSec.style.marginTop = '14px';
    sessSec.textContent = 'RECENT SESSION LOGS';
    const sessBox = document.createElement('div');
    sessBox.className = 'hm-sess-list';
    checkCard.append(sessSec, sessBox);

    topGrid.append(guideCard, checkCard);
    root.appendChild(topGrid);

    // Tool cards grid
    const toolsSec = document.createElement('div');
    toolsSec.className = 'hm-sec';
    toolsSec.textContent = 'ALL TOOLS';
    const toolsGrid = document.createElement('div');
    toolsGrid.className = 'hm-tools-grid';
    for (const [grp, name, href, desc] of TOOL_CARDS) {
      const card = document.createElement('a');
      card.className = 'hm-tool';
      card.href = href;
      const g = document.createElement('span');
      g.className = 'hm-tool-grp';
      g.textContent = grp;
      const n = document.createElement('span');
      n.className = 'hm-tool-name';
      n.textContent = name;
      const d = document.createElement('span');
      d.className = 'hm-tool-desc';
      d.textContent = desc;
      card.append(g, n, d);
      toolsGrid.appendChild(card);
    }
    root.append(toolsSec, toolsGrid);

    // Footer with bridge note + newbie exit button
    const foot = document.createElement('div');
    foot.className = 'hm-foot';
    const note = document.createElement('span');
    note.id = 'home-bridge-note';
    note.className = 'lede';
    note.style.fontSize = '12.5px';

    const stopBtn = document.createElement('button');
    stopBtn.type = 'button';
    stopBtn.className = 'hm-btn danger';
    stopBtn.textContent = 'Stop the SHOWDECK server';
    stopBtn.addEventListener('click', async () => {
      stopBtn.disabled = true;
      stopBtn.textContent = 'stopping...';
      let ok = false;
      try {
        const r = await fetch('/shutdown', {
          method: 'POST',
          headers: { 'X-Requested-With': 'showdeck' },
        });
        ok = r.ok;
      } catch {
        ok = false;
      }
      note.textContent = ok
        ? 'Server stopped. You can close this tab now.'
        : 'Could not stop the bridge from here (it may already be gone).';
      stopBtn.textContent = ok ? 'stopped' : 'stop failed';
    });

    foot.append(note, stopBtn);
    root.appendChild(foot);
    el.appendChild(root);

    function renderDashboard() {
      const s = getState();
      const b = brandStore.get();

      const brandOk = Boolean(b.name && b.name.trim());
      const srcOk = s.meta.mode === 'tiktok' || s.meta.mode === 'mock';
      const obsOk = s.obs.state === 'connected';
      const rulesOk = s.rules.length > 0;

      // Update state-aware banner & hero button
      if (s.meta.mode === 'mock') {
        activeBanner.style.display = 'flex';
        activeBanner.className = 'hm-active-banner demo';
        activeInfo.innerHTML =
          '<strong>● Demo Mode is running</strong>' +
          '<span>Playing simulated fake chat &amp; gifts so you can test safely offline.</span>';
        activeStopBtn.textContent = '■ Stop Demo Mode';
        primaryBtn.className = 'hm-btn danger';
        primaryBtn.textContent = '■ Stop Demo Mode';
      } else if (s.meta.mode === 'tiktok' && s.meta.handle) {
        activeBanner.style.display = 'flex';
        activeBanner.className = 'hm-active-banner';
        activeInfo.innerHTML =
          `<strong>● Connected to @${s.meta.handle} (TikTok LIVE)</strong>` +
          '<span>Receiving live chat, likes &amp; gifts. Disconnect anytime to switch streams.</span>';
        activeStopBtn.textContent = '■ Disconnect @' + s.meta.handle;
        primaryBtn.className = 'hm-btn danger';
        primaryBtn.textContent = '■ Disconnect @' + s.meta.handle;
      } else {
        activeBanner.style.display = 'none';
        primaryBtn.className = 'hm-btn primary';
        primaryBtn.textContent = '▶ Try Demo Mode';
      }

      const items = [
        [brandOk, brandOk ? 'Brand set: ' + b.name : 'Set up your Brand Kit (name, accent & handles)', '#/brand', brandOk ? 'Edit' : 'Setup'],
        [srcOk, srcOk ? 'Event source active (' + s.meta.source + ')' : 'Connect TikTok LIVE or start Mock Mode', '#/live', srcOk ? 'Live Panel' : 'Connect'],
        [obsOk, obsOk ? 'OBS connected (' + s.obs.scenes.length + ' scenes)' : 'Connect OBS WebSocket (optional)', '#/live', obsOk ? 'Deck' : 'Connect'],
        [rulesOk, rulesOk ? s.rules.length + ' gift/event rule(s) armed' : 'Add a gift sound or on-stream alert rule', '#/live', 'Rules'],
      ];

      checkList.replaceChildren();
      for (const [ok, text, href, cta] of items) {
        const li = document.createElement('li');
        li.className = 'hm-check-item';
        const left = document.createElement('span');
        const dot = document.createElement('span');
        dot.className = 'hm-dot ' + (ok ? 'ok' : 'warn');
        left.append(dot, document.createTextNode(text));
        const a = document.createElement('a');
        a.href = href;
        a.textContent = cta + ' →';
        li.append(left, a);
        checkList.appendChild(li);
      }

      sessBox.replaceChildren();
      if (!s.sessions || s.sessions.length === 0) {
        const empty = document.createElement('div');
        empty.style.cssText = 'color:var(--muted);font-size:12.5px;padding:6px 0';
        empty.textContent = 'No session logs recorded yet — go live or run Mock Mode to capture a timeline.';
        sessBox.appendChild(empty);
      } else {
        for (const sess of s.sessions.slice(0, 5)) {
          const row = document.createElement('div');
          row.className = 'hm-sess-row';
          const nm = document.createElement('span');
          nm.className = 'hm-sess-name';
          nm.textContent = sess.name;
          const right = document.createElement('span');
          right.className = 'hm-sess-meta';
          const kb = Math.max(1, Math.round((sess.size || 0) / 1024));
          const link = document.createElement('a');
          link.href = '#/clips?session=' + encodeURIComponent(sess.name);
          link.style.cssText = 'color:var(--accent);text-decoration:none;margin-left:10px;font-weight:600';
          link.textContent = 'Score spikes →';
          right.append(document.createTextNode(kb + ' KB'), link);
          row.append(nm, right);
          sessBox.appendChild(row);
        }
      }

      updateHomeNote(note);
    }

    // Settings imports can replace rules. Chat and loyalty do not change this dashboard.
    const offS = busOn('session:updated', ({ kind }) => {
      if (!root.isConnected) { offS(); return; }
      if (['status', 'meta', 'obs', 'rules', 'state'].includes(kind)) renderDashboard();
    });
    const offB = busOn('brand:changed', () => {
      if (!root.isConnected) { offB(); return; }
      renderDashboard();
    });
    renderDashboard();
    return () => { offS(); offB(); };
  },
});

// -- boot -----------------------------------------------------------------

window.addEventListener('hashchange', render);
if (document.readyState === 'complete') {
  wireGlobalShellControls();
  render();
} else {
  window.addEventListener('load', () => {
    wireGlobalShellControls();
    render();
  });
}
