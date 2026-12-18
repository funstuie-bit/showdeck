// BACKSTAGE — Live Panel tool (route #/live).
//
// The operator's one screen while live: bridge status, session counters
// (diamonds / likes / follows / shares / comments), the diamond goal bar,
// latest follower + top gifter, the raw event feed and the OBS overlay
// URL to copy into a browser source. All data flows in as bus events
// from live/ws.js; this file only renders. Scoped styles arrive via a
// <style> element from this module — app.css is never touched.

import { registerTool, emitStatus } from '../main.js';
import { get as getBrand } from '../store/brand.js';
import { on as busOn, emit as busEmit } from '../core/bus.js';
import { startBridge, onEvent, sendAction, status as bridgeStatus } from '../live/ws.js';
import { newRule, match, apply, applyRules } from '../live/rules.js';
import { makeSounds, SOUND_IDS } from '../live/sounds.js';
import { makeTts } from '../live/tts.js';

const GOAL_KEY = 'backstage.goal';
const RULES_KEY = 'backstage.rules';
const GOAL_DEFAULT = 5000;
const OVERLAY_URL = 'http://127.0.0.1:7777/#/overlay-live';
const FEED_LIMIT = 60;
const ACTION_LOG_LIMIT = 20;

// WebAudio + speech executors are module-level singletons: repeated mounts
// reuse them (sounds.js itself only attaches its one-time click listener
// once per makeSounds call, so this matters).
let sounds = null;
let tts = null;

// -- helpers ----------------------------------------------------------------

function ensureStyles() {
  if (document.getElementById('live-tool-css')) return;
  const style = document.createElement('style');
  style.id = 'live-tool-css';
  style.textContent = `
.live-panel { max-width: 860px; }

.live-status-line {
  display: flex; align-items: center; gap: 10px;
  margin: -4px 0 18px; font-size: 13px; color: var(--muted);
}

.live-proto-note {
  margin: -10px 0 18px; font-size: 12px; color: var(--muted);
  opacity: .8; line-height: 1.5;
}
.live-status-state { color: var(--text); font-weight: 600; }
.live-badge {
  display: inline-block; padding: 1px 8px; border-radius: 999px;
  font-size: 11px; color: var(--warn);
  border: 1px solid rgba(224, 179, 65, 0.5);
}

.live-stats { display: flex; gap: 12px; flex-wrap: wrap; margin: 0 0 18px; }
.live-stat {
  flex: 1; min-width: 110px; background: var(--panel);
  border: 1px solid var(--border); border-radius: 8px; padding: 10px 14px;
}
.live-stat .k {
  font-size: 10.5px; letter-spacing: 0.09em;
  text-transform: uppercase; color: var(--muted);
}
.live-stat .v {
  font-size: 22px; font-weight: 700; color: var(--text);
  font-variant-numeric: tabular-nums;
}

.live-goal { margin: 0 0 18px; }
.live-goal-head {
  display: flex; align-items: center; gap: 10px;
  margin-bottom: 8px; font-size: 13px; color: var(--muted);
}
.live-goal-head input {
  width: 90px; background: var(--bg); border: 1px solid var(--border);
  color: var(--text); border-radius: 6px; padding: 4px 8px; font: inherit;
}
.live-goal-track {
  height: 16px; background: var(--panel-2);
  border: 1px solid var(--border); border-radius: 999px; overflow: hidden;
}
.live-goal-fill {
  height: 100%; width: 0%; border-radius: 999px;
  transition: width 0.35s ease;
}

.live-highlights {
  display: flex; flex-wrap: wrap; gap: 6px 18px;
  margin: 0 0 18px; font-size: 13px; color: var(--muted);
}
.live-highlights b { color: var(--text); font-weight: 600; }

.live-feed { margin: 0 0 18px; }
.live-feed-title {
  font-size: 10.5px; letter-spacing: 0.1em; text-transform: uppercase;
  color: var(--muted); margin-bottom: 8px;
}
.live-feed-list {
  height: 300px; overflow-y: auto; background: var(--panel);
  border: 1px solid var(--border); border-radius: 8px;
  padding: 6px 10px; font-size: 12.5px; line-height: 1.75;
}
.live-feed-list > div { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.live-feed-list > div.ev-flex { display: flex; align-items: center; gap: 8px; }
.live-feed-list > div.ev-flex > span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.live-feature-btn {
  flex: none; background: var(--panel-2); border: 1px solid var(--border);
  color: var(--muted); border-radius: 5px; padding: 0 7px; cursor: pointer;
  font-size: 12px; line-height: 1.7;
}
.live-feature-btn:hover { color: var(--text); }
.live-feature-btn.live-feature-err { color: var(--warn); border-color: var(--warn); }
.ev-gift    { color: #ffd166; }
.ev-comment { color: #e8e8e8; }
.ev-social  { color: #7dd87d; } /* follow + share + subscribe */
.ev-like    { color: #f497b6; }
.ev-system  { color: #888; }

.live-overlay-row { display: flex; gap: 10px; align-items: center; }
.live-overlay-row input {
  flex: 1; background: var(--bg); border: 1px solid var(--border);
  color: var(--muted); border-radius: 6px; padding: 6px 10px;
  font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 12.5px;
}
.live-copy-btn {
  background: var(--panel-2); border: 1px solid var(--border);
  color: var(--text); border-radius: 6px; padding: 6px 16px;
  font: inherit; cursor: pointer;
}
.live-copy-btn:hover { border-color: var(--accent); color: #fff; }

/* rules section + injector + action log (Phase 3) */
.live-rules { margin: 0 0 18px; }
.live-rules-list { display: flex; flex-direction: column; gap: 6px; margin-bottom: 10px; }
.live-rules-empty { color: var(--muted); font-size: 12.5px; padding: 4px 2px; }
.live-rule-row {
  display: flex; align-items: center; gap: 10px;
  background: var(--panel); border: 1px solid var(--border);
  border-radius: 8px; padding: 6px 10px; font-size: 13px;
}
.live-rule-summary { flex: 1; color: var(--text); overflow: hidden;
  text-overflow: ellipsis; white-space: nowrap; }
.live-alert-banner {
  font-size: 26px; font-weight: 800; letter-spacing: 0.02em;
  text-align: center; padding: 14px 10px; margin-bottom: 10px;
  background: var(--panel); border: 1px solid var(--border); border-radius: 8px;
}
.live-rules-form {
  background: var(--panel); border: 1px solid var(--border);
  border-radius: 8px; padding: 10px 12px; margin-bottom: 4px;
  display: flex; flex-direction: column; gap: 8px; font-size: 13px;
}
.live-rules-form select, .live-rules-form input {
  background: var(--bg); border: 1px solid var(--border);
  color: var(--text); border-radius: 6px; padding: 5px 8px; font: inherit;
}
.live-rules-ctx { display: flex; gap: 8px; flex-wrap: wrap; }
.live-then-btns { display: flex; gap: 8px; flex-wrap: wrap; }
.live-then-list { display: flex; flex-direction: column; gap: 6px; }
.live-then-row { display: flex; align-items: center; gap: 8px; }
.live-then-row input { flex: 1; min-width: 120px; }
.live-then-label {
  font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.09em;
  color: var(--muted); min-width: 46px;
}
.live-then-rm { padding: 4px 10px; }
.live-save-btn { align-self: flex-start; font-weight: 700; }
.live-injector { margin: 0 0 18px; }
.live-injector-controls { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.live-injector-controls select, .live-injector-controls input {
  background: var(--bg); border: 1px solid var(--border);
  color: var(--text); border-radius: 6px; padding: 5px 8px; font: inherit;
  font-size: 12.5px;
}
.live-injector-controls input { width: 130px; }
.live-fire-btn {
  background: var(--panel-2); border: 1px solid var(--warn);
  color: var(--text); border-radius: 6px; padding: 6px 16px;
  font: inherit; cursor: pointer; font-weight: 700;
}
.live-actionlog { margin: 0 0 18px; }
.live-actionlog-list { height: 150px; }
.live-actionlog-list > div { color: var(--text); }
`;
  document.head.appendChild(style);
}

function readGoal() {
  const n = Number(localStorage.getItem(GOAL_KEY));
  return Number.isFinite(n) && n > 0 ? n : GOAL_DEFAULT;
}

function writeGoal(n) {
  try {
    localStorage.setItem(GOAL_KEY, String(n));
  } catch {
    // storage blocked (private mode etc.) — the in-memory target still works
  }
}

// Rules persist as a JSON array under RULES_KEY. Saved rules are
// re-sanitized on load so a hand-edited / stale entry can never break the
// engine (same defensive style as store/brand.js).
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

function readRules() {
  try {
    const raw = JSON.parse(localStorage.getItem(RULES_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter((r) => r && typeof r === 'object').map(sanitizeRule);
  } catch {
    return []; // junk in storage — start clean rather than crash the panel
  }
}

function writeRules(rules) {
  try {
    localStorage.setItem(RULES_KEY, JSON.stringify(rules));
  } catch {
    // storage blocked — rules keep working for this session in memory
  }
}

function statusText(st) {
  if (!st) return 'bridge: checking...';
  return 'bridge: ' + st.state + (st.source ? ' (' + st.source + ')' : '');
}

function statusCls(st) {
  if (!st) return '';
  if (st.state === 'live') return 'ok';
  if (st.state === 'retrying') return 'warn';
  return 'err'; // offline or unknown
}

// 'user did thing' per event type. Gift lines read 'rose x3 (3 diamonds)'
// because the bridge's diamonds field is already the streak total
// (diamondCount * repeatCount — see bridge/src/normalize.js).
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
  card.appendChild(k);
  card.appendChild(v);
  return { card, v };
}

// -- the tool ---------------------------------------------------------------

registerTool('live', {
  title: 'Live Panel',
  group: 'LIVE',
  mount(el) {
    ensureStyles();
    startBridge(); // idempotent — safe on every mount

    const brand = getBrand();
    const accent = brand.accent || '#e63946';

    const root = document.createElement('div');
    root.className = 'live-panel';

    const title = document.createElement('h1');
    title.className = 'panel-title';
    title.textContent = 'Live Panel';
    root.appendChild(title);

    // (a) bridge status line (the footer pill updates via emitStatus too)
    const statusLine = document.createElement('div');
    statusLine.className = 'live-status-line';
    const stateEl = document.createElement('span');
    stateEl.className = 'live-status-state';
    const badge = document.createElement('span');
    badge.className = 'live-badge';
    badge.textContent = 'mock source';
    badge.style.display = 'none';
    statusLine.appendChild(stateEl);
    statusLine.appendChild(badge);
    root.appendChild(statusLine);

    // honest footnote: what a live-mode connect failure actually means
    const protoNote = document.createElement('p');
    protoNote.className = 'live-proto-note';
    protoNote.textContent = 'TikTok LIVE is an unofficial community protocol, not a published API. It breaks sometimes. When it does, bridge/src/tiktok.js is the one file that changes.';
    root.appendChild(protoNote);

    // (b) stat counters
    const stats = document.createElement('div');
    stats.className = 'live-stats';
    const diamonds = statCard('diamonds', 'diamonds');
    const likes = statCard('likes', 'likes');
    const follows = statCard('follows', 'follows');
    const shares = statCard('shares', 'shares');
    const comments = statCard('comments', 'comments');
    for (const c of [diamonds, likes, follows, shares, comments]) stats.appendChild(c.card);
    root.appendChild(stats);

    // (c) goal bar — target persisted in localStorage, fill in brand accent
    let target = readGoal();
    let diamondsSum = 0;
    const goal = document.createElement('div');
    goal.className = 'live-goal';
    const goalHead = document.createElement('div');
    goalHead.className = 'live-goal-head';
    const goalText = document.createElement('span');
    const goalInput = document.createElement('input');
    goalInput.type = 'number';
    goalInput.min = '1';
    goalInput.step = '1';
    goalInput.value = String(target);
    goalInput.setAttribute('aria-label', 'goal target in diamonds');
    goalHead.appendChild(goalText);
    goalHead.appendChild(goalInput);
    const track = document.createElement('div');
    track.className = 'live-goal-track';
    const fill = document.createElement('div');
    fill.className = 'live-goal-fill';
    fill.style.background = accent; // brand accent, inline style
    track.appendChild(fill);
    goal.appendChild(goalHead);
    goal.appendChild(track);
    root.appendChild(goal);

    // (e) header line: latest follower + top gifter (max diamonds by user)
    const highlights = document.createElement('div');
    highlights.className = 'live-highlights';
    const followerLabel = document.createElement('span');
    followerLabel.textContent = 'Latest follower:';
    const followerEl = document.createElement('b');
    followerEl.textContent = '—';
    const topLabel = document.createElement('span');
    topLabel.textContent = 'Top gifter:';
    const topEl = document.createElement('b');
    topEl.textContent = '—';
    highlights.appendChild(followerLabel);
    highlights.appendChild(followerEl);
    highlights.appendChild(topLabel);
    highlights.appendChild(topEl);
    root.appendChild(highlights);

    // (d) live feed — last 60 events, newest on top
    const feed = document.createElement('div');
    feed.className = 'live-feed';
    const feedTitle = document.createElement('div');
    feedTitle.className = 'live-feed-title';
    feedTitle.textContent = 'live feed';
    const feedList = document.createElement('div');
    feedList.className = 'live-feed-list';
    feed.appendChild(feedTitle);
    feed.appendChild(feedList);
    root.appendChild(feed);

    // (g) RULES — gift-trigger event rules (Phase 3). The engine is
    // pure (live/rules.js); this section owns the editor, persistence
    // (localStorage 'backstage.rules') and execution.
    let rules = readRules();
    if (!sounds) sounds = makeSounds(); // module-level singletons, see top
    if (!tts) tts = makeTts();

    const rulesBox = document.createElement('div');
    rulesBox.className = 'live-rules';
    const rulesTitle = document.createElement('div');
    rulesTitle.className = 'live-feed-title';
    rulesTitle.textContent = 'rules';
    const alertBanner = document.createElement('div');
    alertBanner.id = 'live-alert-banner';
    alertBanner.className = 'live-alert-banner';
    alertBanner.style.color = accent; // brand accent, inline style
    alertBanner.style.display = 'none';
    const rulesList = document.createElement('div');
    rulesList.className = 'live-rules-list';
    rulesBox.appendChild(rulesTitle);
    rulesBox.appendChild(alertBanner);
    rulesBox.appendChild(rulesList);

    // -- add-rule form -----------------------------------------------------
    const addForm = document.createElement('div');
    addForm.className = 'live-rules-form';

    const whenSelect = document.createElement('select');
    whenSelect.setAttribute('aria-label', 'when: event type');
    for (const t of ['gift', 'like', 'follow', 'share', 'subscribe', 'comment', 'system']) {
      const option = document.createElement('option');
      option.value = t;
      option.textContent = t;
      whenSelect.appendChild(option);
    }
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.placeholder = 'gift name (e.g. lion)';
    const gteInput = document.createElement('input');
    gteInput.type = 'number';
    gteInput.placeholder = 'min diamonds / likes';
    const commandInput = document.createElement('input');
    commandInput.type = 'text';
    commandInput.placeholder = 'comment starts with (e.g. !spin)';
    const ctxInputs = document.createElement('div');
    ctxInputs.className = 'live-rules-ctx';
    ctxInputs.appendChild(nameInput);
    ctxInputs.appendChild(gteInput);
    ctxInputs.appendChild(commandInput);
    const cooldownInput = document.createElement('input');
    cooldownInput.type = 'number';
    cooldownInput.min = '0';
    cooldownInput.value = '10';
    cooldownInput.setAttribute('aria-label', 'cooldown seconds');

    // then-chain builder: the four action buttons append draft actions;
    // each draft action gets an inline editor row below.
    const thenBtns = document.createElement('div');
    thenBtns.className = 'live-then-btns';
    const thenList = document.createElement('div');
    thenList.className = 'live-then-list';
    const draftThen = [];
    for (const [label, make] of [
      ['+ sound', () => ({ do: 'sound', id: 'chime' })],
      ['+ tts', () => ({ do: 'tts', text: 'thanks {user}!' })],
      ['+ alert', () => ({ do: 'alert', text: '{user} sent {gift}!', seconds: 3 })],
      ['+ obs', () => ({ do: 'obs', scene: 'Wheel Spin' })],
    ]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'live-copy-btn';
      btn.textContent = label;
      btn.addEventListener('click', () => {
        draftThen.push(make());
        renderThenList();
      });
      thenBtns.appendChild(btn);
    }
    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'live-copy-btn live-save-btn';
    saveBtn.textContent = 'save rule';

    addForm.appendChild(whenSelect);
    addForm.appendChild(ctxInputs);
    addForm.appendChild(cooldownInput);
    addForm.appendChild(thenBtns);
    addForm.appendChild(thenList);
    addForm.appendChild(saveBtn);
    rulesBox.appendChild(addForm);
    root.appendChild(rulesBox);

    // (h) DEBUG INJECTOR — fire a synthetic event on the bus exactly like
    // a real one (same topic, same shape) so rules can be tested without a
    // live stream. For gifts the count field doubles as the diamond value.
    const injRow = document.createElement('div');
    injRow.className = 'live-injector';
    const injTitle = document.createElement('div');
    injTitle.className = 'live-feed-title';
    injTitle.textContent = 'debug injector';
    const injControls = document.createElement('div');
    injControls.className = 'live-injector-controls';
    const injType = document.createElement('select');
    injType.setAttribute('aria-label', 'inject: event type');
    for (const t of ['gift', 'like', 'follow', 'share', 'subscribe', 'comment', 'system']) {
      const option = document.createElement('option');
      option.value = t;
      option.textContent = t;
      injType.appendChild(option);
    }
    const injUser = document.createElement('input');
    injUser.type = 'text';
    injUser.value = 'debugger';
    injUser.placeholder = 'user';
    const injGift = document.createElement('input');
    injGift.type = 'text';
    injGift.value = 'lion';
    injGift.placeholder = 'gift name';
    const injCount = document.createElement('input');
    injCount.type = 'number';
    injCount.value = '1';
    injCount.placeholder = 'count / diamonds';
    const injText = document.createElement('input');
    injText.type = 'text';
    injText.placeholder = 'text (comment)';
    const fireBtn = document.createElement('button');
    fireBtn.type = 'button';
    fireBtn.className = 'live-fire-btn';
    fireBtn.textContent = 'FIRE';
    injControls.appendChild(injType);
    injControls.appendChild(injUser);
    injControls.appendChild(injGift);
    injControls.appendChild(injCount);
    injControls.appendChild(injText);
    injControls.appendChild(fireBtn);
    injRow.appendChild(injTitle);
    injRow.appendChild(injControls);
    root.appendChild(injRow);

    // (i) ACTION LOG — the last 20 fired actions with timestamps, so rule
    // verification never depends on audio actually being audible.
    const logBox = document.createElement('div');
    logBox.className = 'live-actionlog';
    const logTitle = document.createElement('div');
    logTitle.className = 'live-feed-title';
    logTitle.textContent = 'action log (last ' + ACTION_LOG_LIMIT + ')';
    const logList = document.createElement('div');
    logList.className = 'live-feed-list live-actionlog-list';
    logList.id = 'live-action-log';
    logBox.appendChild(logTitle);
    logBox.appendChild(logList);
    root.appendChild(logBox);

    // -- rules: rendering + execution --------------------------------------

    function actionSummary(a) {
      switch (a.do) {
        case 'sound': return 'sound:' + (a.id || '?');
        case 'tts':   return 'tts:' + (a.text || '');
        case 'alert': return 'alert:' + (a.text || '');
        case 'obs':   return 'obs:' + (a.scene || '?');
        case 'goal':  return 'goal';
        case 'keys':  return 'keys (disabled)';
        default:      return a.do || '?';
      }
    }

    function ruleSummary(rule) {
      const w = rule.when || {};
      let when = w.type;
      if (w.name) when += ' ' + w.name;
      if (w.gte !== undefined && w.gte !== null && w.gte !== '') when += ' ≥' + w.gte;
      if (w.command) when += ' "' + w.command + '"';
      const then = (rule.then || []).map(actionSummary).join(' + ') || 'nothing';
      return when + ' → ' + then + ' (cd ' + (rule.cooldown ?? 0) + 's)';
    }

    function logAction(text) {
      const t = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const line = document.createElement('div');
      line.textContent =
        pad(t.getHours()) + ':' + pad(t.getMinutes()) + ':' + pad(t.getSeconds()) + ' · ' + text;
      logList.insertBefore(line, logList.firstChild);
      while (logList.childElementCount > ACTION_LOG_LIMIT) {
        logList.removeChild(logList.lastChild);
      }
    }

    let alertTimer = null;
    function showAlert(text, seconds) {
      alertBanner.textContent = text;
      alertBanner.style.display = '';
      clearTimeout(alertTimer);
      alertTimer = setTimeout(() => {
        alertBanner.style.display = 'none';
      }, Math.max(1, seconds) * 1000);
    }

    // Execute one action from a fired rule. `ev` is the triggering event
    // (substitution already happened in the engine); every branch logs so
    // the ACTION LOG stays the source of truth.
    function runAction(a, ev) {
      const via = ' — via ' + ((ev && ev.user) || '?');
      switch (a.do) {
        case 'sound': {
          const ok = sounds.play(a.id, typeof a.gain === 'number' ? a.gain : 1, { mode: a.playback });
          logAction(
            'sound ' + (a.id || '?') + (a.playback ? ' [' + a.playback + ']' : '') +
            (ok ? '' : ' (audio not played — see console)') + via
          );
          break;
        }
        case 'tts': {
          const r = tts.speak(a.text, { rate: a.rate, voiceName: a.voiceName });
          logAction('tts "' + (a.text || '') + '"' + (r === 'no-voices' ? ' (no-voices)' : '') + via);
          break;
        }
        case 'alert': {
          showAlert(a.text || '', Number(a.seconds) || 3);
          logAction('alert ' + (a.text || '') + via);
          break;
        }
        case 'obs': {
          sendAction({ do: 'obs', scene: a.scene });
          logAction('obs → ' + (a.scene || '?') + via);
          break;
        }
        case 'goal':
          logAction('goal (log only for now)' + via);
          break;
        case 'keys':
          logAction('keys disabled in this build: ' + (a.text || '') + via);
          break;
        default:
          logAction('unknown action ' + JSON.stringify(a) + via);
      }
    }

    function renderRules() {
      rulesList.textContent = '';
      if (rules.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'live-rules-empty';
        empty.textContent = 'no rules yet — add one below';
        rulesList.appendChild(empty);
        return;
      }
      for (const rule of rules) {
        const row = document.createElement('div');
        row.className = 'live-rule-row';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = rule.enabled !== false;
        cb.setAttribute('aria-label', 'rule enabled');
        cb.addEventListener('change', () => {
          rule.enabled = cb.checked;
          writeRules(rules);
        });
        const sum = document.createElement('span');
        sum.className = 'live-rule-summary';
        sum.textContent = ruleSummary(rule);
        const testBtn = document.createElement('button');
        testBtn.type = 'button';
        testBtn.className = 'live-copy-btn';
        testBtn.textContent = 'test';
        testBtn.addEventListener('click', () => {
          // Manual test bypasses the cooldown (lastFired saved/restored)
          // and feeds a synthetic event in for {user}/{gift} substitution.
          const fake = {
            type: rule.when.type,
            user: 'test',
            gift: rule.when.name || 'test',
            count: 10,
            diamonds: 10,
            text: rule.when.command || 'test',
            ts: Date.now(),
          };
          const saved = rule.lastFired;
          rule.lastFired = 0;
          const res = apply(rule, fake, Date.now());
          rule.lastFired = saved;
          logAction('test fire → ' + ruleSummary(rule));
          for (const a of res.actions || []) runAction(a, fake);
        });
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'live-copy-btn';
        delBtn.textContent = 'delete';
        delBtn.addEventListener('click', () => {
          const i = rules.indexOf(rule);
          if (i !== -1) rules.splice(i, 1);
          writeRules(rules);
          renderRules();
        });
        row.appendChild(cb);
        row.appendChild(sum);
        row.appendChild(testBtn);
        row.appendChild(delBtn);
        rulesList.appendChild(row);
      }
    }

    function renderCtxInputs() {
      const t = whenSelect.value;
      nameInput.style.display = t === 'gift' ? '' : 'none';
      gteInput.style.display = t === 'gift' || t === 'like' ? '' : 'none';
      commandInput.style.display = t === 'comment' ? '' : 'none';
    }

    function renderThenList() {
      thenList.textContent = '';
      draftThen.forEach((a, idx) => {
        const row = document.createElement('div');
        row.className = 'live-then-row';
        const label = document.createElement('span');
        label.className = 'live-then-label';
        label.textContent = a.do;
        row.appendChild(label);
        if (a.do === 'sound') {
          const sel = document.createElement('select');
          for (const id of SOUND_IDS) {
            const option = document.createElement('option');
            option.value = id;
            option.textContent = id;
            sel.appendChild(option);
          }
          sel.value = a.id;
          sel.addEventListener('change', () => {
            draftThen[idx].id = sel.value;
          });
          row.appendChild(sel);
          // playback mode: overlap (immediate, the default), queue or
          // interrupt — see sounds.js. Absent/'' keeps rule JSON clean.
          const pb = document.createElement('select');
          for (const [val, txt] of [['', 'overlap (now)'], ['queue', 'queue'], ['interrupt', 'interrupt']]) {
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
          text.type = 'text';
          text.value = a.text;
          text.placeholder = 'text ({user} / {gift} tokens ok)';
          text.addEventListener('input', () => {
            draftThen[idx].text = text.value;
          });
          row.appendChild(text);
          if (a.do === 'alert') {
            const secs = document.createElement('input');
            secs.type = 'number';
            secs.min = '1';
            secs.value = String(a.seconds ?? 3);
            secs.setAttribute('aria-label', 'alert seconds');
            secs.addEventListener('input', () => {
              draftThen[idx].seconds = Number(secs.value) || 3;
            });
            row.appendChild(secs);
          }
        }
        if (a.do === 'obs') {
          const scene = document.createElement('input');
          scene.type = 'text';
          scene.value = a.scene;
          scene.placeholder = 'obs scene name';
          scene.addEventListener('input', () => {
            draftThen[idx].scene = scene.value;
          });
          row.appendChild(scene);
        }
        const rm = document.createElement('button');
        rm.type = 'button';
        rm.className = 'live-copy-btn live-then-rm';
        rm.textContent = '×';
        rm.setAttribute('aria-label', 'remove action');
        rm.addEventListener('click', () => {
          draftThen.splice(idx, 1);
          renderThenList();
        });
        row.appendChild(rm);
        thenList.appendChild(row);
      });
    }

    whenSelect.addEventListener('change', renderCtxInputs);
    renderCtxInputs();
    renderThenList();

    saveBtn.addEventListener('click', () => {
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
      rules.push(rule);
      writeRules(rules);
      renderRules();
      logAction('rule saved: ' + ruleSummary(rule));
      // reset the form for the next rule
      draftThen.length = 0;
      renderThenList();
      nameInput.value = '';
      gteInput.value = '';
      commandInput.value = '';
    });

    fireBtn.addEventListener('click', () => {
      const t = injType.value;
      const ev = {
        type: t,
        user: injUser.value.trim() || 'debugger',
        ts: Date.now(),
      };
      if (t === 'gift') {
        ev.gift = injGift.value.trim() || 'gift';
        const n = Number(injCount.value) || 1;
        ev.count = n;
        ev.diamonds = n; // injector shortcut: count doubles as diamonds
      } else if (t === 'like') {
        ev.count = Number(injCount.value) || 1;
      } else if (t === 'comment' || t === 'system') {
        ev.text = injText.value;
      }
      busEmit('event', ev); // the exact path live/ws.js takes for real events
    });

    renderRules();

    // (f) OBS overlay URL row (copy into an OBS browser source)
    const overlayRow = document.createElement('div');
    overlayRow.className = 'live-overlay-row';
    const overlayInput = document.createElement('input');
    overlayInput.type = 'text';
    overlayInput.readOnly = true;
    overlayInput.value = OVERLAY_URL;
    overlayInput.setAttribute('aria-label', 'OBS overlay URL');
    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'live-copy-btn';
    copyBtn.textContent = 'copy';
    overlayRow.appendChild(overlayInput);
    overlayRow.appendChild(copyBtn);
    root.appendChild(overlayRow);

    el.appendChild(root);

    // -- rendering ----------------------------------------------------------

    let likesSum = 0;
    let followsCount = 0;
    let sharesCount = 0;
    let commentsCount = 0;
    let latestFollower = null;
    let topGifter = { user: null, total: 0 };
    const giftTotals = new Map(); // user -> diamonds this session

    function renderGoal() {
      const pct = Math.min(100, (diamondsSum / target) * 100);
      fill.style.width = pct + '%';
      goalText.textContent =
        'GOAL ' + diamondsSum + ' / ' + target + ' diamonds (' + Math.floor(pct) + '%)';
    }

    function renderHighlights() {
      followerEl.textContent = latestFollower || '—';
      topEl.textContent = topGifter.user
        ? topGifter.user + ' (' + topGifter.total + ' diamonds)'
        : '—';
    }

    // Feature a comment onto the OBS overlay: POSTs to the bridge's
    // in-memory /featured relay. The widget polls GET /featured because
    // OBS's embedded browser cannot see this page's localStorage.
    async function featureComment(ev, btn) {
      btn.disabled = true;
      try {
        const res = await fetch('/featured', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ user: ev.user || '', text: ev.text || '' }),
        });
        if (res.status !== 204 && !res.ok) throw new Error('HTTP ' + res.status);
        logAction('featured "' + (ev.text || '') + '" by ' + (ev.user || '?'));
      } catch (err) {
        console.warn('[live] feature failed:', err);
        logAction('feature FAILED (bridge down or pre-update build)');
        btn.classList.add('live-feature-err');
        setTimeout(() => btn.classList.remove('live-feature-err'), 900);
      } finally {
        btn.disabled = false;
      }
    }

    function addFeedLine(ev) {
      const line = document.createElement('div');
      line.className = feedClass(ev.type);
      line.textContent = feedLine(ev);
      if (ev.type === 'comment') {
        line.classList.add('ev-flex');
        const span = document.createElement('span');
        span.textContent = line.textContent;
        line.textContent = '';
        line.appendChild(span);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'live-feature-btn';
        btn.title = 'feature this comment on the overlay';
        btn.textContent = '\u2605';
        btn.addEventListener('click', () => featureComment(ev, btn));
        line.appendChild(btn);
      }
      feedList.insertBefore(line, feedList.firstChild);
      while (feedList.childElementCount > FEED_LIMIT) {
        feedList.removeChild(feedList.lastChild);
      }
    }

    function applyEvent(ev) {
      switch (ev.type) {
        case 'gift': {
          const d = Number(ev.diamonds) || 0;
          diamondsSum += d;
          diamonds.v.textContent = String(diamondsSum);
          const user = ev.user || 'unknown';
          const total = (giftTotals.get(user) || 0) + d;
          giftTotals.set(user, total);
          if (total > topGifter.total) topGifter = { user, total };
          renderHighlights();
          renderGoal();
          break;
        }
        case 'like':
          likesSum += Number(ev.count) || 0;
          likes.v.textContent = String(likesSum);
          break;
        case 'follow':
          followsCount += 1;
          follows.v.textContent = String(followsCount);
          latestFollower = ev.user || 'unknown';
          renderHighlights();
          break;
        case 'share':
          sharesCount += 1;
          shares.v.textContent = String(sharesCount);
          break;
        case 'comment':
          commentsCount += 1;
          comments.v.textContent = String(commentsCount);
          break;
        default:
          break; // system + future types still land in the feed below
      }
      addFeedLine(ev);
    }

    function applyStatus(st) {
      const text = statusText(st);
      stateEl.textContent = text;
      badge.style.display = st && st.source === 'mock' ? '' : 'none';
      emitStatus(text, statusCls(st)); // footer pill, via main.js
    }

    // goal target editing: persist, keep the bar honest
    goalInput.addEventListener('change', () => {
      const n = Number(goalInput.value);
      if (Number.isFinite(n) && n > 0) {
        target = Math.floor(n);
        writeGoal(target);
      } else {
        goalInput.value = String(target); // ignore junk input
      }
      renderGoal();
    });

    copyBtn.addEventListener('click', async () => {
      let copied = false;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(OVERLAY_URL);
          copied = true;
        }
      } catch {
        copied = false;
      }
      if (!copied) {
        // clipboard blocked (permissions): select the field so the
        // keyboard shortcut finishes the job
        overlayInput.focus();
        overlayInput.select();
      }
      copyBtn.textContent = copied ? 'copied!' : 'selected — copy now';
      setTimeout(() => { copyBtn.textContent = 'copy'; }, 1500);
    });

    renderGoal();
    renderHighlights();
    applyStatus(bridgeStatus()); // seed with whatever happened before mount

    // The router has no unmount hook, so each handler checks its own root
    // and detaches itself once this panel is swapped out.
    const offStatus = busOn('bridge-status', (st) => {
      if (!root.isConnected) { offStatus(); return; }
      applyStatus(st);
    });
    const offEvents = onEvent((ev) => {
      if (!root.isConnected) { offEvents(); return; }
      applyEvent(ev);
    });

    // Rules executor: every bus event (real or injected) runs the pure
    // engine. Fired actions execute + log; a matching rule stopped by its
    // cooldown gets a 'blocked' log line so the operator sees WHY nothing
    // happened.
    const offRuleEvents = onEvent((ev) => {
      if (!root.isConnected) { offRuleEvents(); return; }
      const now = Date.now();
      const fired = applyRules(rules, ev, now);
      for (const f of fired) {
        for (const a of f.actions) runAction(a, ev);
      }
      for (const rule of rules) {
        if (fired.some((f) => f.rule === rule)) continue; // this one just fired
        if (!rule.enabled || !match(rule, ev)) continue;
        if (now - (rule.lastFired || 0) < (Number(rule.cooldown) || 0) * 1000) {
          logAction('blocked: cooldown — ' + ruleSummary(rule) + ' — via ' + (ev.user || '?'));
        }
      }
    });
  },
});
