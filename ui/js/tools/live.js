// BACKSTAGE — Live Panel tool (route #/live).
//
// Powered by live/session.js so counters, feed history, and rules keep running
// even when you flip over to Overlay, Games, or Brand mid-stream.

import { registerTool, emitStatus } from '../main.js';
import { get as getBrand } from '../store/brand.js';
import { on as busOn } from '../core/bus.js';
import { buildWidgetUrl } from '../core/widget-url.js';
import { newRule } from '../live/rules.js';
import {
  initSession,
  getState,
  getSounds,
  getBridgeStatus,
  setGoalTarget,
  addRule,
  toggleRule,
  deleteRule,
  testRule,
  injectEvent,
  featureComment,
  clearFeatured,
  stopAllAudio,
  resetCounters,
  switchBridgeSource,
  controlObs,
  switchObsScene,
  ruleSummary,
} from '../live/session.js';

function ensureStyles() {
  if (document.getElementById('live-tool-css')) return;
  const style = document.createElement('style');
  style.id = 'live-tool-css';
  style.textContent = `
.live-panel { max-width: 1040px; }
.live-head-row {
  display: flex; align-items: center; justify-content: space-between;
  gap: 12px; flex-wrap: wrap; margin-bottom: 10px;
}
.live-head-row .panel-title { margin: 0; }
.live-head-actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }

.live-panic-btn {
  background: rgba(230, 57, 70, 0.16); border: 1px solid rgba(230, 57, 70, 0.65);
  color: #ff949c; border-radius: 7px; padding: 6px 14px; font: inherit;
  font-size: 12.5px; font-weight: 700; cursor: pointer;
}
.live-panic-btn:hover { background: var(--accent); color: #fff; }

.live-status-line {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  margin: 0 0 14px; font-size: 13px; color: var(--muted);
}
.live-status-state { color: var(--text); font-weight: 600; }
.live-badge {
  display: inline-block; padding: 1px 8px; border-radius: 999px;
  font-size: 11px; color: var(--warn);
  border: 1px solid rgba(224, 179, 65, 0.5);
}
.live-badge.ok { color: var(--ok); border-color: rgba(88, 194, 106, 0.5); }

.live-card {
  background: var(--panel); border: 1px solid var(--border);
  border-radius: 12px; padding: 15px 17px; margin: 0 0 16px;
  box-shadow: var(--card-shadow);
}
.live-section-title {
  font-family: var(--font-mono); font-size: 10px; font-weight: 700; letter-spacing: 0.13em;
  text-transform: uppercase; color: var(--muted); margin: 0 0 10px;
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
}
.live-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.live-input, .live-select {
  background: var(--bg); border: 1px solid var(--border);
  color: var(--text); border-radius: 6px; padding: 6px 9px;
  font: inherit; font-size: 12.5px;
}
.live-input:focus, .live-select:focus { outline: none; border-color: var(--accent); }
.live-btn {
  background: var(--panel-2); border: 1px solid var(--border);
  color: var(--text); border-radius: 6px; padding: 6px 13px;
  font: inherit; font-size: 12.5px; cursor: pointer; white-space: nowrap;
}
.live-btn:hover { border-color: var(--accent); color: #fff; background: var(--accent-dim); }
.live-btn.primary { border-color: var(--accent); background: var(--accent-dim); color: #fff; font-weight: 600; }
.live-btn.warn { border-color: var(--warn); color: var(--warn); font-weight: 700; }
.live-btn.active { border-color: var(--ok); color: var(--ok); background: rgba(88, 194, 106, 0.12); font-weight: 600; }
.live-err { color: #ff8a93; font-size: 12px; margin-top: 8px; line-height: 1.45; }
.live-muted { color: var(--muted); font-size: 12px; }

.live-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 10px; margin: 0 0 16px; }
.live-stat {
  background: var(--panel); border: 1px solid var(--border);
  border-radius: 12px; padding: 12px 15px; box-shadow: var(--card-shadow);
  position: relative; overflow: hidden;
}
.live-stat::before {
  content: ''; position: absolute; left: 0; top: 0; right: 0; height: 2px;
  background: linear-gradient(90deg, var(--accent), transparent 85%); opacity: 0.65;
}
.live-stat .k { font-family: var(--font-mono); font-size: 10px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--muted); }
.live-stat .v { font-family: var(--font-mono); font-size: 24px; font-weight: 700; color: #ffffff; font-variant-numeric: tabular-nums; margin-top: 2px; }

.live-goal-head { display: flex; align-items: center; gap: 10px; margin-bottom: 8px; font-size: 13px; color: var(--muted); flex-wrap: wrap; }
.live-goal-head input { width: 96px; font-family: var(--font-mono); }
.live-goal-track {
  height: 18px; background: var(--bg); border: 1px solid var(--border);
  border-radius: 999px; overflow: hidden;
}
.live-goal-fill {
  height: 100%; width: 0%; border-radius: 999px; position: relative;
  transition: width 0.38s cubic-bezier(0.22, 1, 0.36, 1);
  background-image: linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.22) 50%, rgba(255,255,255,0) 100%);
  background-size: 220% 100%;
  animation: live-sheen 2.8s linear infinite;
}
@keyframes live-sheen {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}

.live-highlights {
  display: flex; flex-wrap: wrap; gap: 8px 20px; align-items: center;
  margin-top: 10px; font-size: 13px; color: var(--muted);
}
.live-highlights b { color: var(--text); font-weight: 600; }

.live-featured-bar {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  margin-top: 10px; padding: 8px 10px; border-radius: 8px;
  background: rgba(230, 57, 70, 0.1); border: 1px solid rgba(230, 57, 70, 0.35);
  font-size: 12.5px;
}
.live-featured-bar .text { flex: 1; min-width: 180px; color: var(--text); }

.live-2col { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); gap: 16px; align-items: start; }
@media (max-width: 960px) { .live-2col { grid-template-columns: 1fr; } }

.live-feed-list {
  height: 290px; overflow-y: auto; background: var(--bg);
  border: 1px solid var(--border); border-radius: 8px;
  padding: 6px 10px; font-size: 12.5px; line-height: 1.75;
}
.live-feed-list > div { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.live-feed-list > div.ev-flex { display: flex; align-items: center; gap: 8px; }
.live-feed-list > div.ev-flex > span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.live-feature-btn {
  flex: none; background: var(--panel-2); border: 1px solid var(--border);
  color: var(--muted); border-radius: 5px; padding: 0 7px; cursor: pointer;
  font-size: 12px; line-height: 1.65;
}
.live-feature-btn:hover { color: #ffd166; border-color: #ffd166; }
.ev-gift    { color: #ffd166; }
.ev-comment { color: #e8e8e8; }
.ev-social  { color: #7dd87d; }
.ev-like    { color: #f497b6; }
.ev-system  { color: #888; }

.live-soundboard-grid {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(116px, 1fr)); gap: 9px;
}
.live-pad {
  position: relative; display: flex; flex-direction: column; align-items: flex-start;
  justify-content: space-between; min-height: 68px; overflow: hidden;
  background: linear-gradient(180deg, #1f2330, #161923);
  border: 1px solid var(--border); border-top: 3px solid var(--pad-color, var(--accent));
  border-radius: 10px; padding: 10px 11px 9px; color: #ffffff;
  cursor: pointer; font: inherit; text-align: left;
  box-shadow: inset 0 1px 0 rgba(255,255,255,0.06), 0 4px 12px rgba(0,0,0,0.28);
  transition: transform 0.08s ease, box-shadow 0.14s ease, border-color 0.14s ease;
}
.live-pad:hover {
  border-color: var(--pad-color, var(--accent));
  box-shadow: 0 0 18px rgba(230, 57, 70, 0.22), 0 4px 12px rgba(0,0,0,0.35);
}
.live-pad:active, .live-pad.fired {
  transform: scale(0.95);
  box-shadow: 0 0 0 2px var(--pad-color, var(--accent)), inset 0 0 18px rgba(255,255,255,0.14);
}
.live-pad-name { font-family: var(--font-display); font-size: 13px; font-weight: 700; width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.live-pad-key {
  font-family: var(--font-mono); font-size: 9.5px; color: var(--muted);
  background: rgba(0,0,0,0.35); border: 1px solid var(--border); border-radius: 4px;
  padding: 1px 5px;
}
.live-pad-del {
  position: absolute; top: 4px; right: 4px; background: none; border: none;
  color: var(--muted); font-size: 11px; cursor: pointer; padding: 1px 4px; border-radius: 4px;
}
.live-pad-del:hover { color: var(--accent); background: var(--bg); }
.live-dropzone {
  margin-top: 10px; border: 1px dashed var(--border); border-radius: 8px;
  padding: 10px 12px; font-size: 12px; color: var(--muted);
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
}
.live-dropzone.over { border-color: var(--accent); background: var(--accent-dim); color: #fff; }

.live-obs-scenes { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }

.live-alert-banner {
  font-size: 22px; font-weight: 800; letter-spacing: 0.02em;
  text-align: center; padding: 12px 10px; margin-bottom: 10px;
  background: var(--bg); border: 1px solid var(--accent); border-radius: 8px;
}
.live-rules-list { display: flex; flex-direction: column; gap: 6px; margin-bottom: 10px; }
.live-rule-row {
  display: flex; align-items: center; gap: 8px;
  background: var(--bg); border: 1px solid var(--border);
  border-radius: 7px; padding: 6px 10px; font-size: 12.5px;
}
.live-rule-summary { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.live-rules-form {
  background: var(--bg); border: 1px solid var(--border);
  border-radius: 8px; padding: 10px 12px; display: flex; flex-direction: column; gap: 8px;
}
.live-then-list { display: flex; flex-direction: column; gap: 6px; }
.live-then-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.live-then-label { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.09em; color: var(--muted); min-width: 46px; }

.live-widget-checks { display: flex; flex-wrap: wrap; gap: 10px 14px; margin-bottom: 10px; font-size: 12.5px; }
.live-widget-checks label { display: inline-flex; align-items: center; gap: 5px; cursor: pointer; }
.live-widget-url {
  flex: 1; min-width: 220px; font-family: ui-monospace, Menlo, Consolas, monospace;
  font-size: 12px; color: var(--muted);
}
.live-preview-shell {
  margin-top: 10px; border: 1px solid var(--border); border-radius: 8px;
  overflow: hidden; background: radial-gradient(circle at 30% 30%, #262936, #101116);
  position: relative; width: 100%; aspect-ratio: 16 / 9; max-height: 360px;
}
.live-preview-shell.vertical {
  aspect-ratio: 9 / 16; max-width: 240px; max-height: 426px; margin-left: auto; margin-right: auto;
}
.live-preview-shell iframe {
  width: 100%; height: 100%; border: 0; display: block; background: transparent;
}
.live-actionlog-list { height: 140px; }
`;
  document.head.appendChild(style);
}

function feedLine(ev) {
  switch (ev.type) {
    case 'gift':      return ev.user + ' sent ' + ev.gift + ' x' + ev.count + ' (' + ev.diamonds + ' diamonds)';
    case 'like':      return ev.user + ' liked x' + ev.count;
    case 'follow':    return ev.user + ' followed';
    case 'share':     return ev.user + ' shared the stream';
    case 'subscribe': return ev.user + ' subscribed';
    case 'comment':   return ev.user + ': ' + ev.text;
    case 'system':    return String(ev.text || 'system');
    default:          return (ev.user || '?') + ' ' + ev.type;
  }
}

function feedClass(type) {
  if (type === 'gift') return 'ev-gift';
  if (type === 'comment') return 'ev-comment';
  if (type === 'like') return 'ev-like';
  if (type === 'follow' || type === 'share' || type === 'subscribe') return 'ev-social';
  if (type === 'system') return 'ev-system';
  return '';
}

function statusText(st) {
  if (!st) return 'bridge: checking...';
  return 'bridge: ' + st.state + (st.source ? ' (' + st.source + ')' : '');
}

function statusCls(st) {
  if (!st) return '';
  if (st.state === 'live') return 'ok';
  if (st.state === 'retrying') return 'warn';
  return 'err';
}

function statCard(key, label) {
  const card = document.createElement('div');
  card.className = 'live-stat';
  const k = document.createElement('div');
  k.className = 'k';
  k.textContent = label;
  const v = document.createElement('div');
  v.className = 'v';
  v.id = 'live-stat-' + key;
  v.textContent = '0';
  card.append(k, v);
  return { card, v };
}

async function copyText(text, inputEl, btnEl) {
  let copied = false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      copied = true;
    }
  } catch {
    copied = false;
  }
  if (!copied && inputEl) {
    inputEl.focus();
    inputEl.select();
  }
  const orig = btnEl.textContent;
  btnEl.textContent = copied ? 'copied!' : 'selected — copy now';
  setTimeout(() => { btnEl.textContent = orig; }, 1500);
}

registerTool('live', {
  title: 'Live Panel',
  group: 'LIVE',
  mount(el) {
    ensureStyles();
    initSession();

    const s = getState();
    const sounds = getSounds();

    const root = document.createElement('div');
    root.className = 'live-panel';

    // -- Header + Panic Mute + Reset Counters ------------------------------
    const headRow = document.createElement('div');
    headRow.className = 'live-head-row';
    const title = document.createElement('h1');
    title.className = 'panel-title';
    title.textContent = 'Live Panel';
    const headActions = document.createElement('div');
    headActions.className = 'live-head-actions';

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'live-btn';
    resetBtn.textContent = 'Reset counters';
    resetBtn.addEventListener('click', () => resetCounters());

    const panicBtn = document.createElement('button');
    panicBtn.type = 'button';
    panicBtn.className = 'live-panic-btn';
    panicBtn.textContent = '■ STOP ALL AUDIO';
    panicBtn.title = 'Stop all playing & queued sounds + TTS immediately';
    panicBtn.addEventListener('click', () => {
      stopAllAudio();
      emitStatus('all audio stopped', 'warn');
    });

    headActions.append(resetBtn, panicBtn);
    headRow.append(title, headActions);
    root.appendChild(headRow);

    // -- Status line -------------------------------------------------------
    const statusLine = document.createElement('div');
    statusLine.className = 'live-status-line';
    const stateEl = document.createElement('span');
    stateEl.className = 'live-status-state';
    const badge = document.createElement('span');
    badge.className = 'live-badge';
    const obsBadge = document.createElement('span');
    obsBadge.className = 'live-badge';
    statusLine.append(stateEl, badge, obsBadge);
    root.appendChild(statusLine);

    // -- Stream & OBS Connection Bar ---------------------------------------
    const connCard = document.createElement('div');
    connCard.className = 'live-card';
    const connTitle = document.createElement('div');
    connTitle.className = 'live-section-title';
    connTitle.textContent = 'STREAM SOURCE & OBS CONNECTION';
    connCard.appendChild(connTitle);

    const srcRow = document.createElement('div');
    srcRow.className = 'live-row';
    const handleIn = document.createElement('input');
    handleIn.className = 'live-input';
    handleIn.placeholder = '@tiktok_handle';
    handleIn.value = s.meta.handle || '';
    handleIn.style.width = '160px';
    const keyIn = document.createElement('input');
    keyIn.className = 'live-input';
    keyIn.type = 'password';
    keyIn.placeholder = s.meta.hasKey ? 'EulerStream key (saved)' : 'EulerStream key (optional)';
    keyIn.style.width = '200px';
    const saveConfLbl = document.createElement('label');
    saveConfLbl.className = 'live-muted';
    saveConfLbl.style.cssText = 'display:inline-flex;align-items:center;gap:4px;cursor:pointer';
    const saveConfCb = document.createElement('input');
    saveConfCb.type = 'checkbox';
    saveConfCb.checked = true;
    saveConfLbl.append(saveConfCb, document.createTextNode('remember'));

    const goLiveBtn = document.createElement('button');
    goLiveBtn.type = 'button';
    goLiveBtn.className = 'live-btn primary';
    goLiveBtn.textContent = 'Connect TikTok LIVE';

    const mockBtn = document.createElement('button');
    mockBtn.type = 'button';
    mockBtn.className = 'live-btn';
    mockBtn.textContent = 'Mock Mode';

    const idleBtn = document.createElement('button');
    idleBtn.type = 'button';
    idleBtn.className = 'live-btn';
    idleBtn.textContent = 'Stop source';

    srcRow.append(handleIn, keyIn, goLiveBtn, mockBtn, idleBtn, saveConfLbl);
    connCard.appendChild(srcRow);

    const connErr = document.createElement('div');
    connErr.className = 'live-err';
    connErr.style.display = 'none';
    connCard.appendChild(connErr);

    // OBS row
    const obsRow = document.createElement('div');
    obsRow.className = 'live-row';
    obsRow.style.marginTop = '10px';
    const obsAddrIn = document.createElement('input');
    obsAddrIn.className = 'live-input';
    obsAddrIn.placeholder = '127.0.0.1:4455';
    obsAddrIn.value = (s.obs.host || '127.0.0.1') + ':' + (s.obs.port || 4455);
    obsAddrIn.style.width = '155px';
    const obsPassIn = document.createElement('input');
    obsPassIn.className = 'live-input';
    obsPassIn.type = 'password';
    obsPassIn.placeholder = 'OBS WebSocket password';
    obsPassIn.style.width = '185px';
    const obsConnBtn = document.createElement('button');
    obsConnBtn.type = 'button';
    obsConnBtn.className = 'live-btn';
    obsConnBtn.textContent = 'Connect OBS';
    const obsRefreshBtn = document.createElement('button');
    obsRefreshBtn.type = 'button';
    obsRefreshBtn.className = 'live-btn';
    obsRefreshBtn.textContent = 'Refresh scenes';
    const obsDiscBtn = document.createElement('button');
    obsDiscBtn.type = 'button';
    obsDiscBtn.className = 'live-btn';
    obsDiscBtn.textContent = 'Disconnect OBS';
    obsRow.append(obsAddrIn, obsPassIn, obsConnBtn, obsRefreshBtn, obsDiscBtn);
    connCard.appendChild(obsRow);

    const obsScenesBox = document.createElement('div');
    obsScenesBox.className = 'live-obs-scenes';
    connCard.appendChild(obsScenesBox);

    root.appendChild(connCard);

    goLiveBtn.addEventListener('click', async () => {
      goLiveBtn.disabled = true;
      goLiveBtn.textContent = 'Connecting...';
      const res = await switchBridgeSource({
        mode: 'tiktok',
        handle: handleIn.value,
        key: keyIn.value || undefined,
        saveConf: saveConfCb.checked,
      });
      goLiveBtn.disabled = false;
      goLiveBtn.textContent = 'Connect TikTok LIVE';
      if (!res.ok) {
        connErr.textContent = res.error || 'Could not connect';
        connErr.style.display = '';
      } else {
        connErr.style.display = 'none';
        emitStatus('connected to @' + handleIn.value.replace(/^@/, ''), 'ok');
      }
    });

    mockBtn.addEventListener('click', async () => {
      connErr.style.display = 'none';
      await switchBridgeSource({ mode: 'mock', saveConf: saveConfCb.checked });
      emitStatus('mock mode running', 'ok');
    });

    idleBtn.addEventListener('click', async () => {
      connErr.style.display = 'none';
      await switchBridgeSource({ mode: 'idle', saveConf: saveConfCb.checked });
      emitStatus('event source stopped', 'warn');
    });

    obsConnBtn.addEventListener('click', async () => {
      const raw = obsAddrIn.value.trim() || '127.0.0.1:4455';
      const idx = raw.lastIndexOf(':');
      const host = idx === -1 ? '127.0.0.1' : raw.slice(0, idx) || '127.0.0.1';
      const port = Number(idx === -1 ? raw : raw.slice(idx + 1)) || 4455;
      obsConnBtn.disabled = true;
      obsConnBtn.textContent = 'Connecting...';
      await controlObs({ action: 'connect', host, port, password: obsPassIn.value, saveConf: saveConfCb.checked });
      obsConnBtn.disabled = false;
      obsConnBtn.textContent = 'Connect OBS';
    });

    obsRefreshBtn.addEventListener('click', () => controlObs({ action: 'refresh' }));
    obsDiscBtn.addEventListener('click', () => controlObs({ action: 'disconnect' }));

    // -- Stat Counters -----------------------------------------------------
    const statsGrid = document.createElement('div');
    statsGrid.className = 'live-stats';
    const diamonds = statCard('diamonds', 'diamonds');
    const likes = statCard('likes', 'likes');
    const follows = statCard('follows', 'follows');
    const shares = statCard('shares', 'shares');
    const comments = statCard('comments', 'comments');
    for (const c of [diamonds, likes, follows, shares, comments]) statsGrid.appendChild(c.card);
    root.appendChild(statsGrid);

    // -- Goal Bar + Highlights + Featured Banner ---------------------------
    const goalCard = document.createElement('div');
    goalCard.className = 'live-card';
    const goalHead = document.createElement('div');
    goalHead.className = 'live-goal-head';
    const goalText = document.createElement('span');
    const goalInput = document.createElement('input');
    goalInput.className = 'live-input';
    goalInput.type = 'number';
    goalInput.min = '1';
    goalInput.step = '1';
    goalInput.value = String(s.goalTarget);
    goalInput.setAttribute('aria-label', 'goal target in diamonds');
    goalHead.append(goalText, goalInput);

    const track = document.createElement('div');
    track.className = 'live-goal-track';
    const fill = document.createElement('div');
    fill.className = 'live-goal-fill';
    track.appendChild(fill);

    const highlights = document.createElement('div');
    highlights.className = 'live-highlights';
    const followerEl = document.createElement('b');
    const topEl = document.createElement('b');
    highlights.append(
      document.createTextNode('Latest follower: '), followerEl,
      document.createTextNode('Top gifter: '), topEl,
    );

    const featuredBar = document.createElement('div');
    featuredBar.className = 'live-featured-bar';
    featuredBar.style.display = 'none';
    const featuredTxt = document.createElement('span');
    featuredTxt.className = 'text';
    const clearFeatBtn = document.createElement('button');
    clearFeatBtn.type = 'button';
    clearFeatBtn.className = 'live-btn';
    clearFeatBtn.textContent = 'Hide from overlay';
    clearFeatBtn.addEventListener('click', () => clearFeatured().catch(() => {}));
    featuredBar.append(featuredTxt, clearFeatBtn);

    goalCard.append(goalHead, track, highlights, featuredBar);
    root.appendChild(goalCard);

    goalInput.addEventListener('change', () => {
      const target = setGoalTarget(goalInput.value);
      goalInput.value = String(target);
    });

    // -- Two-column middle: Live Feed (left) + Soundboard (right) ----------
    const mid = document.createElement('div');
    mid.className = 'live-2col';

    // Feed card
    const feedCard = document.createElement('div');
    feedCard.className = 'live-card';
    const feedTitle = document.createElement('div');
    feedTitle.className = 'live-section-title';
    feedTitle.textContent = 'LIVE FEED (STAR ANY COMMENT TO SPOTLIGHT ON STREAM)';
    const feedList = document.createElement('div');
    feedList.className = 'live-feed-list';
    feedCard.append(feedTitle, feedList);

    // Soundboard card
    const sbCard = document.createElement('div');
    sbCard.className = 'live-card';
    const sbTitle = document.createElement('div');
    sbTitle.className = 'live-section-title';
    sbTitle.innerHTML = '<span>SOUNDBOARD (KEYS 1–9)</span>';
    const sbGrid = document.createElement('div');
    sbGrid.className = 'live-soundboard-grid';

    const dropzone = document.createElement('div');
    dropzone.className = 'live-dropzone';
    const dropLabel = document.createElement('span');
    dropLabel.textContent = 'Drop .mp3 / .wav / .ogg files here';
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'audio/*,.mp3,.wav,.ogg,.m4a,.webm';
    fileInput.multiple = true;
    fileInput.style.display = 'none';
    const uploadBtn = document.createElement('button');
    uploadBtn.type = 'button';
    uploadBtn.className = 'live-btn';
    uploadBtn.textContent = '+ Upload sound';
    uploadBtn.addEventListener('click', () => fileInput.click());
    dropzone.append(dropLabel, uploadBtn, fileInput);

    async function handleSoundFiles(files) {
      for (const f of files || []) {
        try {
          const added = await sounds.upload(f);
          emitStatus('uploaded sound: ' + (added ? added.id : f.name), 'ok');
        } catch (err) {
          emitStatus('sound upload failed: ' + (err && err.message ? err.message : err), 'err');
        }
      }
      renderSoundboard();
      renderThenList();
    }
    fileInput.addEventListener('change', () => {
      handleSoundFiles(fileInput.files);
      fileInput.value = '';
    });
    dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('over'); });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('over'));
    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('over');
      handleSoundFiles(e.dataTransfer && e.dataTransfer.files);
    });

    sbCard.append(sbTitle, sbGrid, dropzone);
    mid.append(feedCard, sbCard);
    root.appendChild(mid);

    // -- Rules Engine Card -------------------------------------------------
    const rulesCard = document.createElement('div');
    rulesCard.className = 'live-card';
    const rulesTitle = document.createElement('div');
    rulesTitle.className = 'live-section-title';
    rulesTitle.textContent = 'GIFT & EVENT RULES (RUNS CONTINUOUSLY ACROSS TABS)';
    const alertBanner = document.createElement('div');
    alertBanner.id = 'live-alert-banner';
    alertBanner.className = 'live-alert-banner';
    alertBanner.style.display = 'none';
    const rulesList = document.createElement('div');
    rulesList.className = 'live-rules-list';

    const addForm = document.createElement('div');
    addForm.className = 'live-rules-form';

    const formTop = document.createElement('div');
    formTop.className = 'live-row';
    const whenSelect = document.createElement('select');
    whenSelect.className = 'live-select';
    whenSelect.setAttribute('aria-label', 'when: event type');
    for (const t of ['gift', 'like', 'follow', 'share', 'subscribe', 'comment', 'system']) {
      const o = document.createElement('option');
      o.value = t;
      o.textContent = 'when: ' + t;
      whenSelect.appendChild(o);
    }
    const nameInput = document.createElement('input');
    nameInput.className = 'live-input';
    nameInput.placeholder = 'gift name (e.g. lion)';
    const gteInput = document.createElement('input');
    gteInput.className = 'live-input';
    gteInput.type = 'number';
    gteInput.placeholder = 'min diamonds / likes';
    gteInput.style.width = '150px';
    const commandInput = document.createElement('input');
    commandInput.className = 'live-input';
    commandInput.placeholder = 'starts with (e.g. !spin)';
    const cooldownInput = document.createElement('input');
    cooldownInput.className = 'live-input';
    cooldownInput.type = 'number';
    cooldownInput.min = '0';
    cooldownInput.value = '10';
    cooldownInput.style.width = '90px';
    cooldownInput.title = 'Cooldown in seconds';
    const cdLbl = document.createElement('span');
    cdLbl.className = 'live-muted';
    cdLbl.textContent = 'sec cd';

    formTop.append(whenSelect, nameInput, gteInput, commandInput, cooldownInput, cdLbl);

    const thenBtns = document.createElement('div');
    thenBtns.className = 'live-row';
    const thenList = document.createElement('div');
    thenList.className = 'live-then-list';
    const draftThen = [];
    for (const [label, make] of [
      ['+ sound', () => ({ do: 'sound', id: 'chime' })],
      ['+ tts', () => ({ do: 'tts', text: 'thanks {user}!' })],
      ['+ alert (OBS)', () => ({ do: 'alert', text: '{user} sent {gift}!', seconds: 4, confetti: true })],
      ['+ obs scene', () => ({ do: 'obs', scene: (s.obs.scenes && s.obs.scenes[0]) || 'Main' })],
      ['+ goal bump', () => ({ do: 'goal', amount: 100 })],
    ]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'live-btn';
      b.textContent = label;
      b.addEventListener('click', () => {
        draftThen.push(make());
        renderThenList();
      });
      thenBtns.appendChild(b);
    }

    const saveRow = document.createElement('div');
    saveRow.className = 'live-row';
    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'live-btn primary';
    saveBtn.textContent = 'Save rule';
    const ruleErr = document.createElement('span');
    ruleErr.className = 'live-err';
    ruleErr.style.marginTop = '0';
    saveRow.append(saveBtn, ruleErr);

    addForm.append(formTop, thenBtns, thenList, saveRow);
    rulesCard.append(rulesTitle, alertBanner, rulesList, addForm);
    root.appendChild(rulesCard);

    // -- Visual OBS Widget Builder + Live Preview --------------------------
    const wbCard = document.createElement('div');
    wbCard.className = 'live-card';
    const wbTitle = document.createElement('div');
    wbTitle.className = 'live-section-title';
    wbTitle.textContent = 'OBS OVERLAY WIDGET BUILDER & LIVE PREVIEW';
    wbCard.appendChild(wbTitle);

    const widgetState = {
      widgets: ['likes', 'follow', 'gift', 'goal', 'featured'],
      theme: 'dark',
      layout: 'horizontal',
      safezone: false,
    };

    const checksRow = document.createElement('div');
    checksRow.className = 'live-widget-checks';
    const WIDGET_LABELS = [
      ['likes', 'Likes'],
      ['follow', 'Latest Follower'],
      ['gift', 'Gift Ticker'],
      ['goal', 'Diamond Goal'],
      ['featured', 'Featured Comment'],
    ];
    for (const [id, lbl] of WIDGET_LABELS) {
      const l = document.createElement('label');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = true;
      cb.addEventListener('change', () => {
        if (cb.checked) {
          if (!widgetState.widgets.includes(id)) widgetState.widgets.push(id);
        } else {
          widgetState.widgets = widgetState.widgets.filter((x) => x !== id);
        }
        updateWidgetUrl();
      });
      l.append(cb, document.createTextNode(lbl));
      checksRow.appendChild(l);
    }

    const themeSel = document.createElement('select');
    themeSel.className = 'live-select';
    themeSel.innerHTML = '<option value="dark">Dark stream</option><option value="light">Light stream</option>';
    themeSel.addEventListener('change', () => { widgetState.theme = themeSel.value; updateWidgetUrl(); });

    const layoutSel = document.createElement('select');
    layoutSel.className = 'live-select';
    layoutSel.innerHTML =
      '<option value="horizontal">16:9 Horizontal (1920×1080)</option>' +
      '<option value="vertical">9:16 Vertical / TikTok (1080×1920)</option>';
    layoutSel.addEventListener('change', () => {
      widgetState.layout = layoutSel.value;
      szWrap.style.display = widgetState.layout === 'vertical' ? 'inline-flex' : 'none';
      if (widgetState.layout !== 'vertical') {
        widgetState.safezone = false;
        szCb.checked = false;
      }
      updateWidgetUrl();
    });

    const szWrap = document.createElement('label');
    szWrap.style.cssText = 'display:none;align-items:center;gap:5px;cursor:pointer;font-size:12.5px';
    const szCb = document.createElement('input');
    szCb.type = 'checkbox';
    szCb.addEventListener('change', () => { widgetState.safezone = szCb.checked; updateWidgetUrl(); });
    szWrap.append(szCb, document.createTextNode('TikTok safe-zone guide'));

    const optsRow = document.createElement('div');
    optsRow.className = 'live-row';
    optsRow.style.marginBottom = '10px';
    optsRow.append(themeSel, layoutSel, szWrap);

    const urlRow = document.createElement('div');
    urlRow.className = 'live-row';
    const overlayInput = document.createElement('input');
    overlayInput.className = 'live-input live-widget-url';
    overlayInput.readOnly = true;
    overlayInput.setAttribute('aria-label', 'OBS overlay URL');
    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'live-btn primary';
    copyBtn.textContent = 'Copy OBS URL';
    copyBtn.addEventListener('click', () => copyText(overlayInput.value, overlayInput, copyBtn));
    const togglePrevBtn = document.createElement('button');
    togglePrevBtn.type = 'button';
    togglePrevBtn.className = 'live-btn';
    togglePrevBtn.textContent = 'Show live preview';
    urlRow.append(overlayInput, copyBtn, togglePrevBtn);

    const previewShell = document.createElement('div');
    previewShell.className = 'live-preview-shell';
    previewShell.style.display = 'none';
    let previewOpen = false;
    togglePrevBtn.addEventListener('click', () => {
      previewOpen = !previewOpen;
      previewShell.style.display = previewOpen ? '' : 'none';
      togglePrevBtn.textContent = previewOpen ? 'Hide live preview' : 'Show live preview';
      if (previewOpen) updatePreviewIframe();
      else previewShell.replaceChildren();
    });

    wbCard.append(checksRow, optsRow, urlRow, previewShell);
    root.appendChild(wbCard);

    function currentOverlayUrl() {
      const origin = (location.protocol === 'http:' || location.protocol === 'https:')
        ? location.origin
        : 'http://127.0.0.1:7777';
      const allSelected = widgetState.widgets.length === WIDGET_LABELS.length || widgetState.widgets.length === 0;
      return buildWidgetUrl(origin + '/#/overlay-live', {
        widgets: allSelected ? null : widgetState.widgets,
        theme: widgetState.theme,
        layout: widgetState.layout,
        safezone: widgetState.safezone,
      });
    }

    function updatePreviewIframe() {
      if (!previewOpen) return;
      previewShell.classList.toggle('vertical', widgetState.layout === 'vertical');
      previewShell.replaceChildren();
      const iframe = document.createElement('iframe');
      iframe.src = currentOverlayUrl();
      iframe.title = 'OBS overlay live preview';
      previewShell.appendChild(iframe);
    }

    function updateWidgetUrl() {
      overlayInput.value = currentOverlayUrl();
      if (previewOpen) updatePreviewIframe();
    }
    updateWidgetUrl();

    // -- Debug Injector + Action Log ---------------------------------------
    const dbgCard = document.createElement('div');
    dbgCard.className = 'live-card';
    const dbgTitle = document.createElement('div');
    dbgTitle.className = 'live-section-title';
    dbgTitle.textContent = 'TEST EVENT INJECTOR (FIRES IN APP + OBS)';
    const injControls = document.createElement('div');
    injControls.className = 'live-row';
    const injType = document.createElement('select');
    injType.className = 'live-select';
    for (const t of ['gift', 'like', 'follow', 'share', 'subscribe', 'comment', 'system']) {
      const o = document.createElement('option');
      o.value = t;
      o.textContent = t;
      injType.appendChild(o);
    }
    const injUser = document.createElement('input');
    injUser.className = 'live-input';
    injUser.value = 'superfan';
    injUser.placeholder = 'user';
    injUser.style.width = '110px';
    const injGift = document.createElement('input');
    injGift.className = 'live-input';
    injGift.value = 'lion';
    injGift.placeholder = 'gift';
    injGift.style.width = '100px';
    const injCount = document.createElement('input');
    injCount.className = 'live-input';
    injCount.type = 'number';
    injCount.value = '500';
    injCount.placeholder = 'diamonds/count';
    injCount.style.width = '105px';
    const injText = document.createElement('input');
    injText.className = 'live-input';
    injText.placeholder = 'comment text';
    injText.style.width = '150px';
    const fireBtn = document.createElement('button');
    fireBtn.type = 'button';
    fireBtn.className = 'live-btn warn';
    fireBtn.textContent = 'FIRE EVENT';
    fireBtn.addEventListener('click', () => {
      const t = injType.value;
      const ev = { type: t, user: injUser.value.trim() || 'superfan' };
      if (t === 'gift') {
        ev.gift = injGift.value.trim() || 'lion';
        const n = Number(injCount.value) || 1;
        ev.count = 1;
        ev.diamonds = n;
      } else if (t === 'like') {
        ev.count = Number(injCount.value) || 25;
      } else if (t === 'comment' || t === 'system') {
        ev.text = injText.value || 'lets gooo!';
      }
      injectEvent(ev);
    });
    injControls.append(injType, injUser, injGift, injCount, injText, fireBtn);

    const logTitle = document.createElement('div');
    logTitle.className = 'live-section-title';
    logTitle.style.marginTop = '14px';
    logTitle.textContent = 'ACTION LOG';
    const logList = document.createElement('div');
    logList.className = 'live-feed-list live-actionlog-list';
    logList.id = 'live-action-log';

    dbgCard.append(dbgTitle, injControls, logTitle, logList);
    root.appendChild(dbgCard);

    el.appendChild(root);

    // -- Rendering functions -----------------------------------------------

    function renderCtxInputs() {
      const t = whenSelect.value;
      nameInput.style.display = t === 'gift' ? '' : 'none';
      gteInput.style.display = t === 'gift' || t === 'like' ? '' : 'none';
      commandInput.style.display = t === 'comment' ? '' : 'none';
    }
    whenSelect.addEventListener('change', renderCtxInputs);
    renderCtxInputs();

    function renderThenList() {
      thenList.replaceChildren();
      const soundIds = sounds.listIds();
      const obsScenes = s.obs.scenes || [];
      draftThen.forEach((a, idx) => {
        const row = document.createElement('div');
        row.className = 'live-then-row';
        const label = document.createElement('span');
        label.className = 'live-then-label';
        label.textContent = a.do;
        row.appendChild(label);

        if (a.do === 'sound') {
          const sel = document.createElement('select');
          sel.className = 'live-select';
          for (const id of soundIds) {
            const o = document.createElement('option');
            o.value = id;
            o.textContent = id;
            sel.appendChild(o);
          }
          if (!soundIds.includes(a.id)) a.id = soundIds[0] || 'chime';
          sel.value = a.id;
          sel.addEventListener('change', () => { draftThen[idx].id = sel.value; });
          row.appendChild(sel);

          const pb = document.createElement('select');
          pb.className = 'live-select';
          for (const [val, txt] of [['', 'overlap'], ['queue', 'queue'], ['interrupt', 'interrupt']]) {
            const o = document.createElement('option');
            o.value = val;
            o.textContent = txt;
            pb.appendChild(o);
          }
          pb.value = a.playback || '';
          pb.addEventListener('change', () => {
            if (pb.value) draftThen[idx].playback = pb.value;
            else delete draftThen[idx].playback;
          });
          row.appendChild(pb);
        }

        if (a.do === 'tts' || a.do === 'alert') {
          const text = document.createElement('input');
          text.className = 'live-input';
          text.style.flex = '1';
          text.value = a.text || '';
          text.placeholder = '{user} / {gift} tokens ok';
          text.addEventListener('input', () => { draftThen[idx].text = text.value; });
          row.appendChild(text);
          if (a.do === 'alert') {
            const secs = document.createElement('input');
            secs.className = 'live-input';
            secs.type = 'number';
            secs.min = '1';
            secs.style.width = '64px';
            secs.value = String(a.seconds ?? 4);
            secs.addEventListener('input', () => { draftThen[idx].seconds = Number(secs.value) || 4; });
            const confLbl = document.createElement('label');
            confLbl.className = 'live-muted';
            confLbl.style.cssText = 'display:inline-flex;align-items:center;gap:4px;cursor:pointer';
            const confCb = document.createElement('input');
            confCb.type = 'checkbox';
            confCb.checked = Boolean(a.confetti);
            confCb.addEventListener('change', () => { draftThen[idx].confetti = confCb.checked; });
            confLbl.append(confCb, document.createTextNode('confetti'));
            row.append(secs, confLbl);
          }
        }

        if (a.do === 'obs') {
          if (obsScenes.length > 0) {
            const sel = document.createElement('select');
            sel.className = 'live-select';
            for (const sc of obsScenes) {
              const o = document.createElement('option');
              o.value = sc;
              o.textContent = sc;
              sel.appendChild(o);
            }
            if (!obsScenes.includes(a.scene)) {
              const custom = document.createElement('option');
              custom.value = a.scene || '';
              custom.textContent = (a.scene || 'custom') + ' (not in OBS)';
              sel.appendChild(custom);
            }
            sel.value = a.scene || obsScenes[0];
            draftThen[idx].scene = sel.value;
            sel.addEventListener('change', () => { draftThen[idx].scene = sel.value; });
            row.appendChild(sel);
          } else {
            const scene = document.createElement('input');
            scene.className = 'live-input';
            scene.style.flex = '1';
            scene.value = a.scene || '';
            scene.placeholder = 'OBS scene name (connect OBS for dropdown)';
            scene.addEventListener('input', () => { draftThen[idx].scene = scene.value; });
            row.appendChild(scene);
          }
        }

        if (a.do === 'goal') {
          const amt = document.createElement('input');
          amt.className = 'live-input';
          amt.type = 'number';
          amt.style.width = '90px';
          amt.value = String(a.amount ?? 100);
          amt.addEventListener('input', () => { draftThen[idx].amount = Number(amt.value) || 100; });
          const u = document.createElement('span');
          u.className = 'live-muted';
          u.textContent = 'diamonds';
          row.append(amt, u);
        }

        const rm = document.createElement('button');
        rm.type = 'button';
        rm.className = 'live-btn';
        rm.textContent = '×';
        rm.addEventListener('click', () => { draftThen.splice(idx, 1); renderThenList(); });
        row.appendChild(rm);
        thenList.appendChild(row);
      });
    }

    saveBtn.addEventListener('click', () => {
      if (draftThen.length === 0) {
        ruleErr.textContent = 'Add at least one action (+ sound, + alert, + tts, + obs) first.';
        return;
      }
      ruleErr.textContent = '';
      const rule = newRule();
      const t = whenSelect.value;
      rule.when = { type: t };
      if (t === 'gift' && nameInput.value.trim()) rule.when.name = nameInput.value.trim();
      if ((t === 'gift' || t === 'like') && gteInput.value.trim()) {
        const n = Number(gteInput.value);
        if (Number.isFinite(n)) rule.when.gte = n;
      }
      if (t === 'comment' && commandInput.value.trim()) rule.when.command = commandInput.value.trim();
      const cd = Number(cooldownInput.value);
      rule.cooldown = Number.isFinite(cd) && cd >= 0 ? cd : 10;
      rule.then = draftThen.map((a) => ({ ...a }));
      addRule(rule);
      draftThen.length = 0;
      renderThenList();
      nameInput.value = '';
      gteInput.value = '';
      commandInput.value = '';
    });

    function renderSoundboard() {
      sbGrid.replaceChildren();
      const PAD_COLORS = ['#e63946', '#f5b942', '#3dd68c', '#38bdf8', '#a855f7', '#ec4899', '#fb923c', '#2dd4bf', '#60a5fa'];
      const ids = sounds.listIds();
      const customMap = new Map(sounds.getCustom().map((c) => [c.id, c]));
      ids.forEach((id, idx) => {
        const pad = document.createElement('button');
        pad.type = 'button';
        pad.className = 'live-pad';
        pad.style.setProperty('--pad-color', PAD_COLORS[idx % PAD_COLORS.length]);
        const nm = document.createElement('span');
        nm.className = 'live-pad-name';
        nm.textContent = id;
        const hk = document.createElement('span');
        hk.className = 'live-pad-key';
        hk.textContent = idx < 9 ? 'KEY ' + (idx + 1) : 'PLAY';
        pad.append(nm, hk);
        pad.addEventListener('click', () => {
          sounds.unlock();
          sounds.play(id, 1);
          pad.classList.add('fired');
          setTimeout(() => pad.classList.remove('fired'), 180);
        });
        const custom = customMap.get(id);
        if (custom) {
          const del = document.createElement('button');
          del.type = 'button';
          del.className = 'live-pad-del';
          del.textContent = '×';
          del.title = 'delete custom sound';
          del.addEventListener('click', (e) => {
            e.stopPropagation();
            sounds.remove(custom.filename).then(() => {
              renderSoundboard();
              renderThenList();
            });
          });
          pad.appendChild(del);
        }
        sbGrid.appendChild(pad);
      });
    }

    function renderRules() {
      rulesList.replaceChildren();
      if (s.rules.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'live-muted';
        empty.textContent = 'No rules yet — create your first gift/comment trigger below.';
        rulesList.appendChild(empty);
        return;
      }
      for (const rule of s.rules) {
        const row = document.createElement('div');
        row.className = 'live-rule-row';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = rule.enabled !== false;
        cb.addEventListener('change', () => toggleRule(rule, cb.checked));
        const sum = document.createElement('span');
        sum.className = 'live-rule-summary';
        sum.textContent = ruleSummary(rule);
        const testBtn = document.createElement('button');
        testBtn.type = 'button';
        testBtn.className = 'live-btn';
        testBtn.textContent = 'Test';
        testBtn.addEventListener('click', () => testRule(rule));
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'live-btn';
        delBtn.textContent = 'Delete';
        delBtn.addEventListener('click', () => deleteRule(rule));
        row.append(cb, sum, testBtn, delBtn);
        rulesList.appendChild(row);
      }
    }

    function renderFeed() {
      feedList.replaceChildren();
      if (s.feed.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'live-muted';
        empty.textContent = 'Waiting for events — click "Mock Mode" or "FIRE EVENT" to test.';
        feedList.appendChild(empty);
        return;
      }
      for (const ev of s.feed) {
        const line = document.createElement('div');
        line.className = feedClass(ev.type);
        if (ev.type === 'comment') {
          line.classList.add('ev-flex');
          const span = document.createElement('span');
          span.textContent = feedLine(ev);
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'live-feature-btn';
          btn.title = 'Spotlight this comment on the OBS overlay';
          btn.textContent = '★';
          btn.addEventListener('click', () => featureComment(ev.user, ev.text).catch(() => {}));
          line.append(span, btn);
        } else {
          line.textContent = feedLine(ev);
        }
        feedList.appendChild(line);
      }
    }

    function renderActionLog() {
      logList.replaceChildren();
      for (const item of s.actionLog) {
        const d = document.createElement('div');
        d.textContent = item.ts + ' · ' + item.text;
        logList.appendChild(d);
      }
    }

    function renderObsDeck() {
      obsScenesBox.replaceChildren();
      const obs = s.obs;
      obsBadge.textContent = 'OBS: ' + obs.state;
      obsBadge.className = 'live-badge' + (obs.state === 'connected' ? ' ok' : '');
      if (obs.scenes && obs.scenes.length > 0) {
        const lbl = document.createElement('span');
        lbl.className = 'live-muted';
        lbl.style.alignSelf = 'center';
        lbl.textContent = 'Scene deck:';
        obsScenesBox.appendChild(lbl);
        for (const sc of obs.scenes) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'live-btn' + (sc === obs.currentScene ? ' active' : '');
          b.textContent = sc;
          b.addEventListener('click', () => switchObsScene(sc));
          obsScenesBox.appendChild(b);
        }
      } else if (obs.lastError && obs.state !== 'disconnected') {
        const err = document.createElement('span');
        err.className = 'live-muted';
        err.textContent = obs.lastError;
        obsScenesBox.appendChild(err);
      }
    }

    function renderAll() {
      const accent = getBrand().accent || '#e63946';
      fill.style.backgroundColor = accent;
      alertBanner.style.color = accent;

      const st = getBridgeStatus();
      const txt = statusText(st);
      stateEl.textContent = txt;
      emitStatus(txt, statusCls(st));

      badge.textContent = 'source: ' + (s.meta.mode === 'mock' ? 'mock' : (s.meta.source || 'idle'));
      badge.className = 'live-badge' + (s.meta.mode === 'tiktok' ? ' ok' : '');

      if (s.meta.lastError) {
        connErr.textContent = s.meta.lastError;
        connErr.style.display = '';
      }

      diamonds.v.textContent = s.stats.diamonds.toLocaleString();
      likes.v.textContent = s.stats.likes.toLocaleString();
      follows.v.textContent = s.stats.follows.toLocaleString();
      shares.v.textContent = s.stats.shares.toLocaleString();
      comments.v.textContent = s.stats.comments.toLocaleString();

      const pct = Math.min(100, (s.stats.diamonds / Math.max(1, s.goalTarget)) * 100);
      fill.style.width = pct + '%';
      goalText.textContent = 'GOAL ' + s.stats.diamonds.toLocaleString() + ' / ' + s.goalTarget.toLocaleString() + ' diamonds (' + Math.floor(pct) + '%)';
      if (document.activeElement !== goalInput) goalInput.value = String(s.goalTarget);

      followerEl.textContent = s.latestFollower || '—';
      topEl.textContent = s.topGifter.user
        ? s.topGifter.user + ' (' + s.topGifter.total.toLocaleString() + ' diamonds)'
        : '—';

      if (s.featured && s.featured.text) {
        featuredTxt.textContent = '★ Featured on stream — ' + (s.featured.user || 'viewer') + ': "' + s.featured.text + '"';
        featuredBar.style.display = '';
      } else {
        featuredBar.style.display = 'none';
      }

      if (s.activeAlert && s.activeAlert.text) {
        alertBanner.textContent = (s.activeAlert.confetti ? '🎉 ' : '') + s.activeAlert.text;
        alertBanner.style.display = '';
      } else {
        alertBanner.style.display = 'none';
      }

      renderObsDeck();
      renderFeed();
      renderRules();
      renderActionLog();
      renderSoundboard();
    }

    // Soundboard hotkeys 1..9 (when not typing in an input)
    function onKeyDown(e) {
      if (!root.isConnected) {
        window.removeEventListener('keydown', onKeyDown);
        return;
      }
      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key >= '1' && e.key <= '9') {
        const idx = Number(e.key) - 1;
        const ids = sounds.listIds();
        if (ids[idx]) {
          sounds.unlock();
          sounds.play(ids[idx], 1);
        }
      }
    }
    window.addEventListener('keydown', onKeyDown);

    const offStatus = busOn('bridge-status', () => {
      if (!root.isConnected) { offStatus(); return; }
      renderAll();
    });
    const offSession = busOn('session:updated', ({ kind } = {}) => {
      if (!root.isConnected) { offSession(); return; }
      renderAll();
      if (kind === 'obs' || kind === 'sounds') renderThenList();
    });
    const offBrand = busOn('brand:changed', () => {
      if (!root.isConnected) { offBrand(); return; }
      renderAll();
    });

    renderAll();
    renderThenList();
  },
});
