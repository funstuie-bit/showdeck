// BACKSTAGE — UI kernel: tool registry, hash router & Home Launchpad dashboard.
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

async function render() {
  const panel = document.getElementById('panel');
  if (!panel) return;
  const id = routeId();
  const seq = ++renderSeq;
  setActiveNav(id);

  // Boot the persistent live session on any non-OBS route so the status pill
  // stays live and gift rules never stop firing when switching tabs.
  if (id !== 'overlay-live') {
    initSession();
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

  panel.innerHTML = '';
  if (def && typeof def.mount === 'function') {
    def.mount(panel);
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
  if (!pill) return;
  const txt = pill.querySelector('.on-air-txt');
  const s = getState();
  const mode = s && s.meta ? s.meta.mode : 'idle';
  if (mode === 'tiktok' && s.meta.handle) {
    pill.classList.add('live');
    if (txt) txt.textContent = 'ON AIR · @' + s.meta.handle.slice(0, 12);
  } else if (mode === 'mock') {
    pill.classList.add('live');
    if (txt) txt.textContent = 'ON AIR · MOCK';
  } else {
    pill.classList.remove('live');
    if (txt) txt.textContent = 'STANDBY';
  }
}

applyStudioAccent(brandStore.get().accent);
busOn('brand:changed', (b) => applyStudioAccent(b && b.accent));
busOn('session:updated', updateOnAirBadge);

// Keep footer pill in sync globally
busOn('bridge-status', (st) => {
  if (!st) return;
  const cls = st.state === 'live' ? 'ok' : st.state === 'retrying' ? 'warn' : 'err';
  emitStatus('bridge: ' + st.state + (st.source ? ' (' + st.source + ')' : ''), cls);
  updateOnAirBadge();
});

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
.hm-foot {
  margin-top: 22px; padding-top: 14px; border-top: 1px solid var(--border);
  display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
}
`;
  document.head.appendChild(style);
}

const TOOL_CARDS = [
  ['MAKE', 'Brand Kit', '#/brand', 'Channel name, colors, logo & all 6 social handles synced to OBS.'],
  ['MAKE', 'Overlay', '#/overlay', '20 live-preview presets, snap guides, resize handles & 16:9 / 9:16 PNGs.'],
  ['MAKE', 'Scene', '#/scene', 'Full-frame scenes (Breaking News, Versus, Starting Soon) with templates.'],
  ['MAKE', 'Thumbnail', '#/thumb', 'Chroma-key subject cutouts + bold outlined titles exported at 1280×720.'],
  ['LIVE', 'Live Panel', '#/live', 'Connect TikTok LIVE & OBS, soundboard, gift rules & live OBS preview.'],
  ['LIVE', 'Games', '#/games', 'Like Race & physics Gift Drop mini-games with live OBS preview.'],
  ['POST', 'Clips', '#/clips', 'Auto-score session hype spikes on a visual timeline & build ffmpeg cuts.'],
  ['POST', 'Post', '#/post', 'Check character limits, ad-safety flags & copy formatted handle lines.'],
  ['POST', 'Calendar', '#/calendar', 'Drag-and-drop weekly stream planner with .ics calendar export.'],
  ['PROTECT', 'Safety', '#/safety', 'Verify loopback-only ports on Mac, Linux & Windows with plain-text scripts.'],
];

registerTool('home', {
  title: 'Home',
  group: 'HOME',
  mount(el) {
    ensureHomeStyles();
    refreshStatus();

    const root = document.createElement('div');
    root.className = 'hm-root';

    const hero = document.createElement('div');
    hero.className = 'hm-hero';
    const heroText = document.createElement('div');
    const h = document.createElement('h1');
    h.className = 'panel-title';
    h.textContent = 'BACKSTAGE Launchpad';
    const lede = document.createElement('p');
    lede.className = 'lede';
    lede.textContent =
      'Local-first creator toolkit for live streamers. Everything runs on 127.0.0.1 — no cloud, no account, nothing uploaded.';
    heroText.append(h, lede);

    const heroBtns = document.createElement('div');
    heroBtns.className = 'hm-hero-btns';
    const mockBtn = document.createElement('button');
    mockBtn.type = 'button';
    mockBtn.className = 'hm-btn primary';
    mockBtn.textContent = '▶ Rehearse in Mock Mode';
    mockBtn.addEventListener('click', async () => {
      mockBtn.disabled = true;
      await switchBridgeSource({ mode: 'mock' });
      mockBtn.disabled = false;
      location.hash = '#/live';
    });
    const openLive = document.createElement('a');
    openLive.className = 'hm-btn';
    openLive.href = '#/live';
    openLive.textContent = 'Open Live Panel';
    heroBtns.append(mockBtn, openLive);
    hero.append(heroText, heroBtns);
    root.appendChild(hero);

    // Top status & pre-stream checklist
    const topGrid = document.createElement('div');
    topGrid.className = 'hm-grid-2';

    const checkCard = document.createElement('div');
    checkCard.className = 'hm-card';
    checkCard.innerHTML = '<div class="hm-sec">PRE-STREAM CHECKLIST</div>';
    const checkList = document.createElement('ul');
    checkList.className = 'hm-check-list';
    checkCard.appendChild(checkList);

    const sessCard = document.createElement('div');
    sessCard.className = 'hm-card';
    sessCard.innerHTML = '<div class="hm-sec">RECENT SESSION LOGS</div>';
    const sessBox = document.createElement('div');
    sessBox.className = 'hm-sess-list';
    sessCard.appendChild(sessBox);

    topGrid.append(checkCard, sessCard);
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
    note.className = 'lede';
    note.style.fontSize = '12.5px';

    const stopBtn = document.createElement('button');
    stopBtn.type = 'button';
    stopBtn.className = 'hm-btn danger';
    stopBtn.textContent = 'Stop the BACKSTAGE server';
    stopBtn.addEventListener('click', async () => {
      stopBtn.disabled = true;
      stopBtn.textContent = 'stopping...';
      let ok = false;
      try {
        const r = await fetch('/shutdown', {
          method: 'POST',
          headers: { 'X-Requested-With': 'backstage' },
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
      const bst = getBridgeStatus();

      const brandOk = Boolean(b.name && b.name.trim());
      const srcOk = s.meta.mode === 'tiktok' || s.meta.mode === 'mock';
      const obsOk = s.obs.state === 'connected';
      const rulesOk = s.rules.length > 0;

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

      note.textContent =
        'Bridge: ' + (bst ? bst.state : 'checking...') +
        (s.meta.version ? ' · v' + s.meta.version : '') +
        ' · Loopback only (127.0.0.1)';
    }

    const offS = busOn('session:updated', () => {
      if (!root.isConnected) { offS(); return; }
      renderDashboard();
    });
    const offB = busOn('brand:changed', () => {
      if (!root.isConnected) { offB(); return; }
      renderDashboard();
    });
    renderDashboard();
  },
});

// -- boot -----------------------------------------------------------------

window.addEventListener('hashchange', render);
if (document.readyState === 'complete') {
  render();
} else {
  window.addEventListener('load', render);
}
