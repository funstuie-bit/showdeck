// SHOWDECK — Live Panel tool (route #/live).
//
// Powered by live/session.js so counters, feed history, and rules keep running
// even when you flip over to Overlay, Games, or Brand mid-stream.

import { registerTool, emitStatus } from '../main.js';
import { get as getBrand } from '../store/brand.js';
import { on as busOn } from '../core/bus.js';
import { buildWidgetUrl } from '../core/widget-url.js';
import { classifyHighlight, matchesChatSearch, formatStreamDuration } from '../core/highlights-core.js';
import { newRule } from '../live/rules.js';
import {
  initSession,
  getState,
  getSounds,
  getTts,
  getBridgeStatus,
  setGoalTarget,
  setGoals,
  addRule,
  toggleRule,
  deleteRule,
  testRule,
  injectEvent,
  featureComment,
  clearFeatured,
  sendProducerCue,
  clearProducerCue,
  openCreatorMonitor,
  stopAllAudio,
  resetCounters,
  switchBridgeSource,
  connectPlatform,
  uploadMedia,
  deleteMedia,
  setModeration,
  setHighlights,
  blockUser,
  unblockUser,
  setTtsConfig,
  testTts,
  startPoll,
  stopPoll,
  clearPoll,
  startGiveaway,
  pickGiveawayWinner,
  stopGiveaway,
  clearGiveaway,
  controlObs,
  switchObsScene,
  ruleSummary,
  exportSettingsBackup,
  importSettingsBackup,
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
.plat-badge {
  display: inline-block; padding: 0 5px; border-radius: 4px; margin-right: 6px;
  font-family: var(--font-mono); font-size: 9.5px; font-weight: 800; letter-spacing: 0.05em;
  vertical-align: middle; line-height: 1.5;
}
.plat-tiktok  { background: #fe2c55; color: #fff; }
.plat-twitch  { background: #9146ff; color: #fff; }
.plat-kick    { background: #53fc18; color: #0a0f0a; }
.plat-youtube { background: #ff0000; color: #fff; }
.plat-instagram { background: #e1306c; color: #fff; }
.plat-facebook  { background: #1877f2; color: #fff; }
.plat-rumble    { background: #85c742; color: #0a1205; }
.plat-custom  { background: #38bdf8; color: #08121a; }
.ev-blocked   { opacity: 0.42; text-decoration: line-through; }
.live-tabs { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 12px; }
.live-tab {
  background: var(--bg); border: 1px solid var(--border); color: var(--muted);
  border-radius: 7px; padding: 5px 12px; font-size: 12px; font-weight: 600; cursor: pointer;
}
.live-tab.active { border-color: var(--accent); color: #fff; background: var(--accent-dim); }
.live-media-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(126px, 1fr)); gap: 8px; margin-bottom: 10px; }
.live-media-item {
  position: relative; background: var(--bg); border: 1px solid var(--border); border-radius: 8px;
  padding: 6px; display: flex; flex-direction: column; gap: 4px; align-items: center;
}
.live-media-item img, .live-media-item video { width: 100%; height: 68px; object-fit: cover; border-radius: 5px; background: #000; }
.live-media-name { font-size: 11px; color: var(--muted); width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: center; }
.live-poll-bars { display: flex; flex-direction: column; gap: 6px; margin-top: 10px; }
.live-poll-bar-row { font-size: 12.5px; }
.live-poll-bar-track { height: 10px; background: var(--bg); border: 1px solid var(--border); border-radius: 999px; overflow: hidden; margin-top: 3px; }
.live-poll-bar-fill { height: 100%; background: var(--accent); border-radius: 999px; transition: width 0.3s ease; }
.live-chip {
  display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px; border-radius: 999px;
  background: var(--bg); border: 1px solid var(--border); font-size: 11.5px; color: var(--text);
}
.live-chip button { background: none; border: none; color: var(--muted); cursor: pointer; padding: 0; font-size: 12px; }
.live-chip button:hover { color: var(--accent); }
.live-state-banner {
  display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
  padding: 11px 14px; border-radius: 10px; margin-bottom: 12px;
  border: 1px solid rgba(61, 214, 140, 0.5); background: rgba(61, 214, 140, 0.1);
}
.live-state-banner.demo {
  border-color: rgba(245, 185, 66, 0.55); background: rgba(245, 185, 66, 0.12);
}
.live-state-banner strong { color: #fff; font-size: 13.5px; display: block; }
.live-state-banner span { color: var(--muted); font-size: 12px; }
.live-btn.danger {
  border-color: rgba(230, 57, 70, 0.65); background: rgba(230, 57, 70, 0.16);
  color: #ffb0b6; font-weight: 700;
}
.live-btn.danger:hover { background: var(--accent); border-color: var(--accent); color: #fff; }
.live-more-box {
  margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--border);
}
.live-more-box summary {
  cursor: pointer; font-family: var(--font-mono); font-size: 10.5px; font-weight: 700;
  letter-spacing: 0.09em; text-transform: uppercase; color: var(--muted);
  user-select: none; list-style: none; display: flex; align-items: center; gap: 6px;
}
.live-more-box summary::-webkit-details-marker { display: none; }
.live-more-box summary::before { content: '▸'; font-size: 12px; color: var(--accent); transition: transform 0.15s ease; }
.live-more-box[open] summary::before { content: '▾'; }
.live-more-box summary:hover { color: #fff; }
.live-filter-pills { display: inline-flex; gap: 4px; }
.live-fpill {
  background: var(--bg); border: 1px solid var(--border); color: var(--muted);
  border-radius: 5px; padding: 2px 8px; font-size: 10.5px; font-weight: 600; cursor: pointer;
}
.live-fpill.active { border-color: var(--accent); color: #fff; background: var(--accent-dim); }
.live-workspace-tabs {
  display: flex; gap: 6px; flex-wrap: wrap; margin: 0 0 16px;
  padding-bottom: 12px; border-bottom: 1px solid var(--border);
}
.live-wtab {
  background: var(--panel); border: 1px solid var(--border); color: var(--muted);
  border-radius: 8px; padding: 7px 15px; font-size: 12.5px; font-weight: 700;
  cursor: pointer; transition: all 0.14s ease;
}
.live-wtab:hover { color: #fff; border-color: var(--accent-border); }
.live-wtab.active {
  background: var(--accent-dim); border-color: var(--accent); color: #fff;
  box-shadow: inset 0 1px 0 rgba(255,255,255,0.08);
}
.live-desk-grid { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr); gap: 14px; align-items: start; }
@media (max-width: 960px) { .live-desk-grid { grid-template-columns: 1fr; } }
.live-desk-right { display: flex; flex-direction: column; gap: 14px; }
.live-desk-grid .live-feed-list { height: 440px; }
.live-compact-stats {
  display: grid; grid-template-columns: minmax(105px, 0.9fr) minmax(175px, 1.35fr) repeat(4, minmax(90px, 1fr));
  gap: 10px; margin: 0 0 14px;
}
@media (max-width: 900px) { .live-compact-stats { grid-template-columns: repeat(3, 1fr); } }
@media (max-width: 600px) { .live-compact-stats { grid-template-columns: repeat(2, 1fr); } }
.live-battle-bar {
  display: none; flex-direction: column; gap: 6px;
  padding: 10px 14px; border-radius: 10px; margin: 0 0 14px;
  background: linear-gradient(90deg, rgba(230,57,70,0.14), rgba(56,189,248,0.14));
  border: 1px solid var(--border);
}
.live-battle-head {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  font-size: 13px; font-weight: 700; color: var(--text-strong, #fff);
}
.live-battle-track {
  height: 8px; border-radius: 999px; overflow: hidden; background: #38bdf8;
  border: 1px solid var(--border); display: flex;
}
.live-battle-fill-a { height: 100%; background: #fe2c55; transition: width 0.35s ease; }
.live-feed-search {
  width: 100%; margin-bottom: 8px; box-sizing: border-box;
}
.ev-hl-q { background: rgba(56, 189, 248, 0.11); border-left: 3px solid #38bdf8; padding-left: 6px; border-radius: 4px; }
.ev-hl-kw { background: rgba(168, 85, 247, 0.14); border-left: 3px solid #a855f7; padding-left: 6px; border-radius: 4px; }
.ev-hl-gold { background: rgba(245, 185, 66, 0.16); border-left: 3px solid #f5b942; padding-left: 6px; border-radius: 4px; font-weight: 700; }
.hl-pill {
  display: inline-block; padding: 0 5px; border-radius: 4px; margin-right: 5px;
  font-family: var(--font-mono); font-size: 9px; font-weight: 800; vertical-align: middle;
}
.hl-pill.q { background: rgba(56, 189, 248, 0.24); color: #7dd3fc; }
.hl-pill.kw { background: rgba(168, 85, 247, 0.28); color: #e9d5ff; }
.hl-pill.gold { background: rgba(245, 185, 66, 0.28); color: #fde68a; }
.live-sub-divider {
  margin: 12px 0 10px; padding-top: 10px; border-top: 1px solid var(--border);
}
.live-mini-goal {
  height: 6px; border-radius: 999px; background: var(--bg); border: 1px solid var(--border);
  overflow: hidden; margin-top: 6px;
}
.live-mini-goal-fill { height: 100%; width: 0%; background: var(--accent); border-radius: 999px; transition: width 0.35s ease; }
.live-conn-compact { padding: 11px 14px; margin-bottom: 14px; }
.live-conn-compact .live-state-banner { margin-bottom: 0; }
.live-cue-active {
  margin-top: 8px; padding: 8px 10px; border-radius: 8px; font-size: 12.5px;
  background: rgba(245, 185, 66, 0.12); border: 1px solid rgba(245, 185, 66, 0.5);
  color: #ffe399; display: none; align-items: center; justify-content: space-between; gap: 8px;
}
.live-cue-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.live-cue-chip {
  background: var(--bg); border: 1px solid var(--border); color: var(--muted);
  border-radius: 999px; padding: 3px 10px; font-size: 11.5px; cursor: pointer;
}
.live-cue-chip:hover { border-color: var(--warn); color: #fff; }
.live-monitor-btn {
  background: rgba(56, 189, 248, 0.14); border: 1px solid rgba(56, 189, 248, 0.55);
  color: #7dd3fc; border-radius: 7px; padding: 6px 14px; font: inherit;
  font-size: 12.5px; font-weight: 700; cursor: pointer; white-space: nowrap;
}
.live-monitor-btn:hover { background: #0284c7; border-color: #38bdf8; color: #fff; }
`;
  document.head.appendChild(style);
}

function feedLine(ev) {
  switch (ev.type) {
    case 'gift':      return ev.user + ' sent ' + ev.gift + ' x' + ev.count + ' (' + ev.diamonds + ' diamonds)';
    case 'envelope':  return '🪙 ' + (ev.user || 'Someone') + ' dropped a treasure box (' + (ev.coins || 0) + ' coins)';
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
  if (type === 'gift' || type === 'envelope') return 'ev-gift';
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

    const monitorBtn = document.createElement('button');
    monitorBtn.type = 'button';
    monitorBtn.className = 'live-monitor-btn';
    monitorBtn.textContent = '🖥 Open Creator Monitor';
    monitorBtn.title = 'Pop out a clean second-screen monitor for the creator (chat, stats, gifts & private cues)';
    monitorBtn.addEventListener('click', () => openCreatorMonitor());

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

    headActions.append(monitorBtn, resetBtn, panicBtn);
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

    // -- 4-Tab Producer Workspace Switcher (keeps Desk clean & uncluttered) -
    const wTabs = document.createElement('div');
    wTabs.className = 'live-workspace-tabs';
    let activeWorkspace = 'desk';
    const workspaces = {};
    for (const [id, lbl] of [
      ['desk', 'Producer Desk'],
      ['engage', 'Engage & Moderation'],
      ['rules', 'Rules & OBS Overlay'],
      ['connections', 'Connections & OBS'],
    ]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'live-wtab' + (id === activeWorkspace ? ' active' : '');
      btn.dataset.ws = id;
      btn.textContent = lbl;
      btn.addEventListener('click', () => {
        activeWorkspace = id;
        for (const ch of wTabs.children) ch.classList.toggle('active', ch.dataset.ws === id);
        for (const [wid, pane] of Object.entries(workspaces)) pane.style.display = wid === id ? '' : 'none';
      });
      wTabs.appendChild(btn);
      const pane = document.createElement('div');
      pane.style.display = id === activeWorkspace ? '' : 'none';
      workspaces[id] = pane;
    }
    root.append(wTabs, workspaces.desk, workspaces.engage, workspaces.rules, workspaces.connections);

    // -- Stream Connection Bar (collapses cleanly to 1 sleek bar when active!) --
    const connCard = document.createElement('div');
    connCard.className = 'live-card live-conn-compact';
    const connTitle = document.createElement('div');
    connTitle.className = 'live-section-title';
    connTitle.textContent = 'CONNECT A LIVE STREAM OR TRY DEMO MODE';
    connCard.appendChild(connTitle);

    let showSwitchForm = false;
    const activeBanner = document.createElement('div');
    activeBanner.className = 'live-state-banner';
    activeBanner.style.display = 'none';
    const activeBannerText = document.createElement('div');
    const activeBannerBtns = document.createElement('div');
    activeBannerBtns.className = 'live-row';
    const activeSwitchBtn = document.createElement('button');
    activeSwitchBtn.type = 'button';
    activeSwitchBtn.className = 'live-btn';
    activeSwitchBtn.textContent = 'Switch Stream';
    activeSwitchBtn.addEventListener('click', () => {
      showSwitchForm = !showSwitchForm;
      renderAll();
    });
    const activeBannerStop = document.createElement('button');
    activeBannerStop.type = 'button';
    activeBannerStop.className = 'live-btn danger';
    activeBannerStop.textContent = '■ Disconnect';
    activeBannerStop.addEventListener('click', async () => {
      connErr.style.display = 'none';
      showSwitchForm = false;
      activeBannerStop.disabled = true;
      await switchBridgeSource({ mode: 'idle', saveConf: true });
      activeBannerStop.disabled = false;
      emitStatus('disconnected — standby', 'warn');
    });
    activeBannerBtns.append(activeSwitchBtn, activeBannerStop);
    activeBanner.append(activeBannerText, activeBannerBtns);
    connCard.appendChild(activeBanner);

    const srcRow = document.createElement('div');
    srcRow.className = 'live-row';
    const handleIn = document.createElement('input');
    handleIn.className = 'live-input';
    handleIn.placeholder = '@tiktok_handle';
    handleIn.value = s.meta.handle || '';
    handleIn.style.width = '165px';
    const keyIn = document.createElement('input');
    keyIn.className = 'live-input';
    keyIn.type = 'password';
    keyIn.placeholder = s.meta.hasKey ? 'EulerStream key (saved)' : 'EulerStream key (optional)';
    keyIn.style.width = '195px';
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
    mockBtn.textContent = '▶ Try Demo Mode';
    mockBtn.title = 'Simulate fake chat, likes & gifts so you can test offline';

    const idleBtn = document.createElement('button');
    idleBtn.type = 'button';
    idleBtn.className = 'live-btn danger';
    idleBtn.textContent = '■ Disconnect';
    idleBtn.style.display = 'none';

    srcRow.append(handleIn, keyIn, goLiveBtn, mockBtn, idleBtn, saveConfLbl);
    connCard.appendChild(srcRow);

    const connErr = document.createElement('div');
    connErr.className = 'live-err';
    connErr.style.display = 'none';
    connCard.appendChild(connErr);

    // Multi-platform & OBS card lives cleanly inside the Connections tab
    const extraConnCard = document.createElement('div');
    extraConnCard.className = 'live-card';
    extraConnCard.innerHTML = '<div class="live-section-title">MORE PLATFORMS (TWITCH · KICK · YOUTUBE · EXTENSION) &amp; OBS STUDIO</div>';

    // Multi-platform chat connectors (Twitch + Kick — zero API keys!)
    const multiRow = document.createElement('div');
    multiRow.className = 'live-row';
    multiRow.style.marginTop = '4px';
    const twIn = document.createElement('input');
    twIn.className = 'live-input';
    twIn.placeholder = 'Twitch channel (read-only)';
    twIn.value = (s.meta.platforms && s.meta.platforms.twitch && s.meta.platforms.twitch.channel) || '';
    twIn.style.width = '180px';
    const twBtn = document.createElement('button');
    twBtn.type = 'button';
    twBtn.className = 'live-btn';
    twBtn.textContent = 'Join Twitch';
    const twBadge = document.createElement('span');
    twBadge.className = 'live-badge';
    twBadge.textContent = 'TW: off';

    const kkIn = document.createElement('input');
    kkIn.className = 'live-input';
    kkIn.placeholder = 'Kick channel';
    kkIn.value = (s.meta.platforms && s.meta.platforms.kick && s.meta.platforms.kick.channel) || '';
    kkIn.style.width = '150px';
    const kkBtn = document.createElement('button');
    kkBtn.type = 'button';
    kkBtn.className = 'live-btn';
    kkBtn.textContent = 'Join Kick';
    const kkBadge = document.createElement('span');
    kkBadge.className = 'live-badge';
    kkBadge.textContent = 'KK: off';

    const ytIn = document.createElement('input');
    ytIn.className = 'live-input';
    ytIn.placeholder = 'YouTube @handle or Live URL';
    ytIn.value = (s.meta.platforms && s.meta.platforms.youtube && s.meta.platforms.youtube.channel) || '';
    ytIn.style.width = '195px';
    const ytBtn = document.createElement('button');
    ytBtn.type = 'button';
    ytBtn.className = 'live-btn';
    ytBtn.textContent = 'Join YouTube';
    const ytBadge = document.createElement('span');
    ytBadge.className = 'live-badge';
    ytBadge.textContent = 'YT: off';

    twBtn.addEventListener('click', async () => {
      const st = s.meta.platforms && s.meta.platforms.twitch;
      const disconnect = st && st.state !== 'disconnected' && (!twIn.value.trim() || twIn.value.trim().toLowerCase() === st.channel);
      const res = await connectPlatform({
        platform: 'twitch',
        channel: twIn.value,
        action: disconnect ? 'disconnect' : 'connect',
        saveConf: saveConfCb.checked,
      });
      if (!res.ok && res.error) { connErr.textContent = res.error; connErr.style.display = ''; }
      else connErr.style.display = 'none';
    });

    kkBtn.addEventListener('click', async () => {
      const st = s.meta.platforms && s.meta.platforms.kick;
      const disconnect = st && st.state !== 'disconnected' && (!kkIn.value.trim() || kkIn.value.trim().toLowerCase() === st.channel);
      kkBtn.disabled = true;
      const res = await connectPlatform({
        platform: 'kick',
        channel: kkIn.value,
        action: disconnect ? 'disconnect' : 'connect',
        saveConf: saveConfCb.checked,
      });
      kkBtn.disabled = false;
      if (!res.ok && res.error) { connErr.textContent = res.error; connErr.style.display = ''; }
      else connErr.style.display = 'none';
    });

    ytBtn.addEventListener('click', async () => {
      const st = s.meta.platforms && s.meta.platforms.youtube;
      const disconnect = st && st.state !== 'disconnected' && (!ytIn.value.trim() || ytIn.value.trim() === st.channel);
      ytBtn.disabled = true;
      const res = await connectPlatform({
        platform: 'youtube',
        channel: ytIn.value,
        action: disconnect ? 'disconnect' : 'connect',
        saveConf: saveConfCb.checked,
      });
      ytBtn.disabled = false;
      if (!res.ok && res.error) { connErr.textContent = res.error; connErr.style.display = ''; }
      else connErr.style.display = 'none';
    });

    multiRow.append(twIn, twBtn, twBadge, kkIn, kkBtn, kkBadge);
    extraConnCard.appendChild(multiRow);

    const ytRow = document.createElement('div');
    ytRow.className = 'live-row';
    ytRow.style.marginTop = '10px';
    const extNote = document.createElement('span');
    extNote.className = 'live-muted';
    extNote.textContent = 'Instagram / Facebook / Rumble: load extension/ in Chrome or Brave.';
    ytRow.append(ytIn, ytBtn, ytBadge, extNote);
    extraConnCard.appendChild(ytRow);

    // OBS row
    const obsRow = document.createElement('div');
    obsRow.className = 'live-row';
    obsRow.style.marginTop = '14px';
    obsRow.style.paddingTop = '12px';
    obsRow.style.borderTop = '1px solid var(--border)';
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
    extraConnCard.appendChild(obsRow);

    const obsScenesBox = document.createElement('div');
    obsScenesBox.className = 'live-obs-scenes';
    extraConnCard.appendChild(obsScenesBox);

    workspaces.desk.appendChild(connCard);
    workspaces.connections.appendChild(extraConnCard);

    // -- 1-Click Settings Backup & Restore Card (inside Connections tab) --
    const backupCard = document.createElement('div');
    backupCard.className = 'live-card';
    const backupTitle = document.createElement('div');
    backupTitle.className = 'live-section-title';
    backupTitle.textContent = 'SETTINGS BACKUP & RESTORE (1-CLICK PORTABLE JSON)';
    const backupNote = document.createElement('div');
    backupNote.className = 'live-muted';
    backupNote.style.marginBottom = '10px';
    backupNote.textContent = 'Export or restore your Brand Kit, goals, gift rules, moderation lists, chat highlights, spin wheel slices, subathon timer, TTS, loyalty config & theme in one file.';
    const backupRow = document.createElement('div');
    backupRow.className = 'live-row';
    const exportBkBtn = document.createElement('button');
    exportBkBtn.type = 'button';
    exportBkBtn.className = 'live-btn primary';
    exportBkBtn.textContent = '⬇ Export Backup (.json)';
    exportBkBtn.addEventListener('click', async () => {
      exportBkBtn.disabled = true;
      try {
        const res = await exportSettingsBackup();
        if (res && res.ok) {
          backupStatus.textContent = `Saved ${res.filename}`;
          backupStatus.style.color = 'var(--ok)';
          emitStatus('exported backup: ' + res.filename, 'ok');
        } else if (res && res.cancelled) {
          backupStatus.textContent = 'Backup cancelled.';
          backupStatus.style.color = 'var(--muted)';
        } else {
          backupStatus.textContent = (res && res.error) || 'Could not save backup file.';
          backupStatus.style.color = '#ff8a93';
          emitStatus('backup export failed', 'err');
        }
      } catch (err) {
        backupStatus.textContent = 'Export failed: ' + (err && err.message ? err.message : err);
        backupStatus.style.color = '#ff8a93';
        emitStatus('backup export failed', 'err');
      } finally {
        exportBkBtn.disabled = false;
      }
    });
    const importBkInput = document.createElement('input');
    importBkInput.type = 'file';
    importBkInput.accept = '.json,application/json';
    importBkInput.style.display = 'none';
    const importBkBtn = document.createElement('button');
    importBkBtn.type = 'button';
    importBkBtn.className = 'live-btn';
    importBkBtn.textContent = '⬆ Import Backup (.json)';
    importBkBtn.addEventListener('click', () => importBkInput.click());
    const backupStatus = document.createElement('span');
    backupStatus.className = 'live-muted';

    importBkInput.addEventListener('change', async () => {
      const file = importBkInput.files && importBkInput.files[0];
      importBkInput.value = '';
      if (!file) return;
      try {
        const text = await file.text();
        const res = await importSettingsBackup(text);
        if (!res.ok) {
          backupStatus.textContent = res.error || 'Could not restore backup';
          backupStatus.style.color = '#ff8a93';
          emitStatus('backup restore failed', 'err');
          return;
        }
        const parts = [];
        if (res.summary.hasBrand) parts.push('Brand');
        if (res.summary.hasGoals) parts.push('Goals');
        if (res.summary.rulesCount) parts.push(`${res.summary.rulesCount} rules`);
        if (res.summary.hasModeration) parts.push('Moderation');
        if (res.summary.hasHighlights) parts.push('Highlights');
        if (res.summary.hasWheel) parts.push('Wheel');
        if (res.summary.hasLoyalty) parts.push('Loyalty');
        backupStatus.textContent = `Restored (${parts.join(', ') || 'settings'}) — synced live!`;
        backupStatus.style.color = 'var(--ok)';
        emitStatus('settings backup restored', 'ok');
        renderAll();
      } catch (err) {
        backupStatus.textContent = 'Failed to read file: ' + (err && err.message ? err.message : err);
        backupStatus.style.color = '#ff8a93';
      }
    });

    backupRow.append(exportBkBtn, importBkBtn, importBkInput, backupStatus);
    backupCard.append(backupTitle, backupNote, backupRow);
    workspaces.connections.appendChild(backupCard);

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
        showSwitchForm = false;
        emitStatus('connected to @' + handleIn.value.replace(/^@/, ''), 'ok');
      }
    });

    mockBtn.addEventListener('click', async () => {
      connErr.style.display = 'none';
      await switchBridgeSource({ mode: 'mock', saveConf: false });
      emitStatus('demo mode running', 'warn');
    });

    idleBtn.addEventListener('click', async () => {
      connErr.style.display = 'none';
      await switchBridgeSource({ mode: 'idle', saveConf: true });
      emitStatus('disconnected — standby', 'warn');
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

    // -- Compact Single-Row Telemetry Strip (Viewers, Diamonds+Goal, Likes, Follows, Comments, Top) --
    const statsGrid = document.createElement('div');
    statsGrid.className = 'live-compact-stats';
    const viewersCard = statCard('viewers', 'viewers');
    viewersCard.v.textContent = '—';
    const diamonds = statCard('diamonds', 'diamonds');
    const miniGoalBar = document.createElement('div');
    miniGoalBar.className = 'live-mini-goal';
    const miniGoalFill = document.createElement('div');
    miniGoalFill.className = 'live-mini-goal-fill';
    miniGoalBar.appendChild(miniGoalFill);
    diamonds.card.appendChild(miniGoalBar);
    const likes = statCard('likes', 'likes');
    const follows = statCard('follows', 'follows');
    const shares = statCard('shares', 'shares');
    shares.card.style.display = 'none'; // kept for state binding
    const comments = statCard('comments', 'comments');
    const topCard = statCard('top', 'top gifter');
    topCard.v.style.fontSize = '15px';
    topCard.v.textContent = '—';
    for (const c of [viewersCard, diamonds, likes, follows, comments, topCard, shares]) statsGrid.appendChild(c.card);
    workspaces.desk.appendChild(statsGrid);

    // -- Active PK Battle Bar (auto-appears during TikTok PK Battles) --
    const battleBar = document.createElement('div');
    battleBar.className = 'live-battle-bar';
    const battleHead = document.createElement('div');
    battleHead.className = 'live-battle-head';
    const battleLeft = document.createElement('span');
    const battleMid = document.createElement('span');
    battleMid.className = 'live-badge ok';
    battleMid.textContent = '⚔ PK BATTLE';
    const battleRight = document.createElement('span');
    battleHead.append(battleLeft, battleMid, battleRight);
    const battleTrack = document.createElement('div');
    battleTrack.className = 'live-battle-track';
    const battleFillA = document.createElement('div');
    battleFillA.className = 'live-battle-fill-a';
    battleFillA.style.width = '50%';
    battleTrack.appendChild(battleFillA);
    battleBar.append(battleHead, battleTrack);
    workspaces.desk.appendChild(battleBar);

    // -- Editable Stream Goals Card (lives cleanly in Engage & Moderation tab) --
    const goalCard = document.createElement('div');
    goalCard.className = 'live-card';
    const goalSecTitle = document.createElement('div');
    goalSecTitle.className = 'live-section-title';
    goalSecTitle.textContent = 'STREAM GOALS (SYNCED LIVE TO OBS & CREATOR MONITOR)';
    goalCard.appendChild(goalSecTitle);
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
    const folGoalLbl = document.createElement('span');
    folGoalLbl.className = 'live-muted';
    folGoalLbl.textContent = 'Followers goal:';
    const folGoalIn = document.createElement('input');
    folGoalIn.className = 'live-input';
    folGoalIn.type = 'number';
    folGoalIn.min = '1';
    folGoalIn.style.width = '74px';
    folGoalIn.value = String((s.goals && s.goals.followers) || 50);
    const likeGoalLbl = document.createElement('span');
    likeGoalLbl.className = 'live-muted';
    likeGoalLbl.textContent = 'Likes goal:';
    const likeGoalIn = document.createElement('input');
    likeGoalIn.className = 'live-input';
    likeGoalIn.type = 'number';
    likeGoalIn.min = '1';
    likeGoalIn.style.width = '90px';
    likeGoalIn.value = String((s.goals && s.goals.likes) || 10000);
    goalHead.append(goalText, goalInput, folGoalLbl, folGoalIn, likeGoalLbl, likeGoalIn);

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

    goalCard.append(goalHead, track, highlights);
    workspaces.engage.appendChild(goalCard);
    workspaces.desk.appendChild(featuredBar);

    goalInput.addEventListener('change', () => {
      const target = setGoalTarget(goalInput.value);
      goalInput.value = String(target);
    });
    folGoalIn.addEventListener('change', () => {
      const g = setGoals({ followers: folGoalIn.value });
      folGoalIn.value = String(g.followers);
    });
    likeGoalIn.addEventListener('change', () => {
      const g = setGoals({ likes: likeGoalIn.value });
      likeGoalIn.value = String(g.likes);
    });

    // -- Two-column Producer Desk: Live Feed (left) + Cue & Soundboard (right) --
    const mid = document.createElement('div');
    mid.className = 'live-desk-grid';
    const rightCol = document.createElement('div');
    rightCol.className = 'live-desk-right';

    // Feed card with filter pills + live search (hides repetitive liked x1 spam by default!)
    let feedFilter = 'main'; // 'main' (Chat + Gifts + Follows) | 'chat' | 'all'
    let feedQuery = '';
    const feedCard = document.createElement('div');
    feedCard.className = 'live-card';
    const feedTitle = document.createElement('div');
    feedTitle.className = 'live-section-title';
    const feedTitleLbl = document.createElement('span');
    feedTitleLbl.textContent = 'LIVE FEED (★ SPOTLIGHT · 🚫 BLOCK)';
    const filterPills = document.createElement('div');
    filterPills.className = 'live-filter-pills';
    for (const [id, lbl] of [['main', 'Chat & Gifts'], ['chat', 'Chat Only'], ['all', 'All (incl. likes)']]) {
      const p = document.createElement('button');
      p.type = 'button';
      p.className = 'live-fpill' + (id === feedFilter ? ' active' : '');
      p.dataset.filter = id;
      p.textContent = lbl;
      p.addEventListener('click', () => {
        feedFilter = id;
        for (const ch of filterPills.children) ch.classList.toggle('active', ch.dataset.filter === id);
        renderFeed();
      });
      filterPills.appendChild(p);
    }
    feedTitle.append(feedTitleLbl, filterPills);
    const feedSearchIn = document.createElement('input');
    feedSearchIn.type = 'search';
    feedSearchIn.className = 'live-input live-feed-search';
    feedSearchIn.placeholder = 'Filter live feed by viewer, word, or gift…';
    feedSearchIn.addEventListener('input', () => {
      feedQuery = feedSearchIn.value.trim();
      renderFeed();
    });
    const feedList = document.createElement('div');
    feedList.className = 'live-feed-list';
    feedCard.append(feedTitle, feedSearchIn, feedList);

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

    // Producer -> Creator Private Cue Card (shows ONLY on Creator Monitor, never on OBS!)
    const cueCard = document.createElement('div');
    cueCard.className = 'live-card';
    cueCard.style.marginBottom = '0';
    const cueTitle = document.createElement('div');
    cueTitle.className = 'live-section-title';
    cueTitle.innerHTML = '<span>PRODUCER → CREATOR CUE (PRIVATE · NOT ON OBS)</span>';
    const cueRow = document.createElement('div');
    cueRow.className = 'live-row';
    const cueIn = document.createElement('input');
    cueIn.className = 'live-input';
    cueIn.style.flex = '1';
    cueIn.placeholder = 'Flash a private note to the Creator Monitor…';
    const cueSendBtn = document.createElement('button');
    cueSendBtn.type = 'button';
    cueSendBtn.className = 'live-btn primary';
    cueSendBtn.textContent = 'Send Cue';
    const cueUrgentBtn = document.createElement('button');
    cueUrgentBtn.type = 'button';
    cueUrgentBtn.className = 'live-btn danger';
    cueUrgentBtn.textContent = 'Urgent';
    cueSendBtn.addEventListener('click', () => {
      if (!cueIn.value.trim()) return;
      sendProducerCue(cueIn.value, 'info');
      cueIn.value = '';
    });
    cueUrgentBtn.addEventListener('click', () => {
      if (!cueIn.value.trim()) return;
      sendProducerCue(cueIn.value, 'urgent');
      cueIn.value = '';
    });
    cueIn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && cueIn.value.trim()) {
        sendProducerCue(cueIn.value, 'info');
        cueIn.value = '';
      }
    });
    cueRow.append(cueIn, cueSendBtn, cueUrgentBtn);

    const cueChips = document.createElement('div');
    cueChips.className = 'live-cue-chips';
    for (const preset of ['Wrap up in 5 mins', 'Shoutout top gifter', 'Check mic / audio', 'Hydrate break']) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'live-cue-chip';
      b.textContent = preset;
      b.addEventListener('click', () => sendProducerCue(preset, 'info'));
      cueChips.appendChild(b);
    }

    const cueActiveBar = document.createElement('div');
    cueActiveBar.className = 'live-cue-active';
    const cueActiveTxt = document.createElement('span');
    const cueClearBtn = document.createElement('button');
    cueClearBtn.type = 'button';
    cueClearBtn.className = 'live-btn';
    cueClearBtn.textContent = 'Clear';
    cueClearBtn.addEventListener('click', () => clearProducerCue());
    cueActiveBar.append(cueActiveTxt, cueClearBtn);

    cueCard.append(cueTitle, cueRow, cueChips, cueActiveBar);

    sbCard.style.marginBottom = '0';
    feedCard.style.marginBottom = '0';
    rightCol.append(cueCard, sbCard);
    mid.append(feedCard, rightCol);
    workspaces.desk.appendChild(mid);

    // -- Engagement, Media Library, Moderation & TTS Deck ------------------
    const engCard = document.createElement('div');
    engCard.className = 'live-card';
    const engTitle = document.createElement('div');
    engTitle.className = 'live-section-title';
    engTitle.textContent = 'ENGAGEMENT, MEDIA ALERTS, MODERATION & TTS';
    const engTabs = document.createElement('div');
    engTabs.className = 'live-tabs';
    let activeEngTab = 'poll';
    const engPanels = {};

    for (const [id, lbl] of [
      ['poll', '📊 Live Polls'],
      ['giveaway', '🎟 Giveaway / Raffle'],
      ['loyalty', '🏆 Loyalty & Rewards'],
      ['media', '🎬 GIF / Video Alerts'],
      ['modtts', '🛡 Moderation & TTS'],
    ]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'live-tab' + (id === activeEngTab ? ' active' : '');
      b.dataset.tab = id;
      b.textContent = lbl;
      b.addEventListener('click', () => {
        activeEngTab = id;
        for (const child of engTabs.children) child.classList.toggle('active', child.dataset.tab === id);
        for (const [pid, pEl] of Object.entries(engPanels)) pEl.style.display = pid === id ? '' : 'none';
      });
      engTabs.appendChild(b);
      const pane = document.createElement('div');
      pane.style.display = id === activeEngTab ? '' : 'none';
      engPanels[id] = pane;
    }

    // 1. Live Poll Pane
    const pollQIn = document.createElement('input');
    pollQIn.className = 'live-input';
    pollQIn.placeholder = 'Poll question (e.g. Next game?)';
    pollQIn.style.flex = '1';
    pollQIn.style.minWidth = '200px';
    const pollOptsIn = document.createElement('input');
    pollOptsIn.className = 'live-input';
    pollOptsIn.placeholder = 'Options comma-separated (e.g. Minecraft, Valorant, Chatting)';
    pollOptsIn.style.flex = '1.3';
    pollOptsIn.style.minWidth = '240px';
    const pollStartBtn = document.createElement('button');
    pollStartBtn.type = 'button';
    pollStartBtn.className = 'live-btn primary';
    pollStartBtn.textContent = 'Start Poll';
    pollStartBtn.addEventListener('click', () => {
      const opts = pollOptsIn.value.split(',').map((x) => x.trim()).filter(Boolean);
      if (opts.length < 2) { emitStatus('enter at least 2 comma-separated options', 'warn'); return; }
      startPoll({ question: pollQIn.value.trim() || 'Live Poll', options: opts });
    });
    const pollStopBtn = document.createElement('button');
    pollStopBtn.type = 'button';
    pollStopBtn.className = 'live-btn';
    pollStopBtn.textContent = 'Close';
    pollStopBtn.addEventListener('click', () => stopPoll());
    const pollClearBtn = document.createElement('button');
    pollClearBtn.type = 'button';
    pollClearBtn.className = 'live-btn';
    pollClearBtn.textContent = 'Hide from OBS';
    pollClearBtn.addEventListener('click', () => clearPoll());
    const pollRow = document.createElement('div');
    pollRow.className = 'live-row';
    pollRow.append(pollQIn, pollOptsIn, pollStartBtn, pollStopBtn, pollClearBtn);
    const pollLiveView = document.createElement('div');
    pollLiveView.className = 'live-poll-bars';
    engPanels.poll.append(pollRow, pollLiveView);

    // 2. Giveaway Pane
    const gwKwIn = document.createElement('input');
    gwKwIn.className = 'live-input';
    gwKwIn.value = s.giveaway.keyword || '!enter';
    gwKwIn.placeholder = 'Entry keyword (!enter)';
    gwKwIn.style.width = '140px';
    const gwWeightIn = document.createElement('input');
    gwWeightIn.className = 'live-input';
    gwWeightIn.type = 'number';
    gwWeightIn.min = '1';
    gwWeightIn.max = '10';
    gwWeightIn.value = String(s.giveaway.gifterWeight || 2);
    gwWeightIn.style.width = '72px';
    gwWeightIn.title = 'Gifter luck multiplier';
    const gwOpenBtn = document.createElement('button');
    gwOpenBtn.type = 'button';
    gwOpenBtn.className = 'live-btn primary';
    gwOpenBtn.textContent = 'Open Giveaway';
    gwOpenBtn.addEventListener('click', () => startGiveaway({ keyword: gwKwIn.value, gifterWeight: Number(gwWeightIn.value) || 2 }));
    const gwPickBtn = document.createElement('button');
    gwPickBtn.type = 'button';
    gwPickBtn.className = 'live-btn warn';
    gwPickBtn.textContent = '🎉 Pick Winner';
    gwPickBtn.addEventListener('click', () => {
      const w = pickGiveawayWinner();
      if (!w) emitStatus('no entrants yet — viewers type ' + (s.giveaway.keyword || '!enter'), 'warn');
    });
    const gwStopBtn = document.createElement('button');
    gwStopBtn.type = 'button';
    gwStopBtn.className = 'live-btn';
    gwStopBtn.textContent = 'Close';
    gwStopBtn.addEventListener('click', () => stopGiveaway());
    const gwClearBtn = document.createElement('button');
    gwClearBtn.type = 'button';
    gwClearBtn.className = 'live-btn';
    gwClearBtn.textContent = 'Clear';
    gwClearBtn.addEventListener('click', () => clearGiveaway());
    const gwRow = document.createElement('div');
    gwRow.className = 'live-row';
    const gwWeightLbl = document.createElement('span');
    gwWeightLbl.className = 'live-muted';
    gwWeightLbl.textContent = 'gifter weight ×';
    gwRow.append(gwKwIn, gwWeightLbl, gwWeightIn, gwOpenBtn, gwPickBtn, gwStopBtn, gwClearBtn);
    const gwStatus = document.createElement('div');
    gwStatus.className = 'live-muted';
    gwStatus.style.marginTop = '10px';
    engPanels.giveaway.append(gwRow, gwStatus);

    // 2b. Loyalty Quick Pane
    const loySummary = document.createElement('div');
    loySummary.className = 'live-muted';
    loySummary.style.marginBottom = '8px';
    const loyList = document.createElement('div');
    loyList.className = 'live-row';
    loyList.style.marginBottom = '8px';
    const loyLink = document.createElement('a');
    loyLink.href = '#/analytics';
    loyLink.className = 'live-btn primary';
    loyLink.style.textDecoration = 'none';
    loyLink.textContent = 'Manage Ranks, Rewards & Analytics →';
    engPanels.loyalty.append(loySummary, loyList, loyLink);

    // 3. Media Library Pane (GIF / PNG / WebP / WebM / MP4 alerts)
    const mediaGrid = document.createElement('div');
    mediaGrid.className = 'live-media-grid';
    const mediaDz = document.createElement('div');
    mediaDz.className = 'live-dropzone';
    mediaDz.style.marginTop = '0';
    const mediaDzLbl = document.createElement('span');
    mediaDzLbl.textContent = 'Drop .gif, .png, .webp, .webm, or .mp4 meme alerts here (attach to any OBS Alert rule below)';
    const mediaFileIn = document.createElement('input');
    mediaFileIn.type = 'file';
    mediaFileIn.accept = '.gif,.png,.webp,.jpg,.jpeg,.webm,.mp4,image/*,video/webm,video/mp4';
    mediaFileIn.multiple = true;
    mediaFileIn.style.display = 'none';
    const mediaUpBtn = document.createElement('button');
    mediaUpBtn.type = 'button';
    mediaUpBtn.className = 'live-btn';
    mediaUpBtn.textContent = '+ Upload media';
    mediaUpBtn.addEventListener('click', () => mediaFileIn.click());
    mediaDz.append(mediaDzLbl, mediaUpBtn, mediaFileIn);

    async function handleMediaFiles(files) {
      for (const f of files || []) {
        try {
          await uploadMedia(f);
          emitStatus('uploaded alert media: ' + f.name, 'ok');
        } catch (err) {
          emitStatus('media upload failed: ' + (err && err.message ? err.message : err), 'err');
        }
      }
      renderMediaLibrary();
      renderThenList();
    }
    mediaFileIn.addEventListener('change', () => { handleMediaFiles(mediaFileIn.files); mediaFileIn.value = ''; });
    mediaDz.addEventListener('dragover', (e) => { e.preventDefault(); mediaDz.classList.add('over'); });
    mediaDz.addEventListener('dragleave', () => mediaDz.classList.remove('over'));
    mediaDz.addEventListener('drop', (e) => { e.preventDefault(); mediaDz.classList.remove('over'); handleMediaFiles(e.dataTransfer && e.dataTransfer.files); });
    engPanels.media.append(mediaGrid, mediaDz);

    // 4. Moderation & TTS Pane
    const modRow1 = document.createElement('div');
    modRow1.className = 'live-row';
    modRow1.style.marginBottom = '8px';
    const wordsIn = document.createElement('input');
    wordsIn.className = 'live-input';
    wordsIn.placeholder = 'Blocked words (comma-separated)';
    wordsIn.style.flex = '1';
    wordsIn.value = (s.moderation.blockedWords || []).join(', ');
    wordsIn.addEventListener('change', () => {
      setModeration({ blockedWords: wordsIn.value.split(',').map((w) => w.trim()).filter(Boolean) });
    });
    const linkLbl = document.createElement('label');
    linkLbl.className = 'live-muted';
    linkLbl.style.cssText = 'display:inline-flex;align-items:center;gap:4px;cursor:pointer';
    const linkCb = document.createElement('input');
    linkCb.type = 'checkbox';
    linkCb.checked = Boolean(s.moderation.blockLinks);
    linkCb.addEventListener('change', () => setModeration({ blockLinks: linkCb.checked }));
    linkLbl.append(linkCb, document.createTextNode('Block links'));
    const hideSecLbl = document.createElement('span');
    hideSecLbl.className = 'live-muted';
    hideSecLbl.textContent = 'Featured auto-hide (s):';
    const hideSecIn = document.createElement('input');
    hideSecIn.className = 'live-input';
    hideSecIn.type = 'number';
    hideSecIn.min = '0';
    hideSecIn.max = '300';
    hideSecIn.style.width = '68px';
    hideSecIn.value = String(s.moderation.featuredAutoHideSec ?? 12);
    hideSecIn.addEventListener('change', () => setModeration({ featuredAutoHideSec: Math.max(0, Number(hideSecIn.value) || 0) }));
    modRow1.append(wordsIn, linkLbl, hideSecLbl, hideSecIn);

    const blockedChips = document.createElement('div');
    blockedChips.className = 'live-row';
    blockedChips.style.marginBottom = '10px';

    const ttsRow = document.createElement('div');
    ttsRow.className = 'live-row';
    const ttsOnLbl = document.createElement('label');
    ttsOnLbl.className = 'live-muted';
    ttsOnLbl.style.cssText = 'display:inline-flex;align-items:center;gap:4px;cursor:pointer';
    const ttsOnCb = document.createElement('input');
    ttsOnCb.type = 'checkbox';
    ttsOnCb.checked = s.tts.enabled !== false;
    ttsOnCb.addEventListener('change', () => setTtsConfig({ enabled: ttsOnCb.checked }));
    ttsOnLbl.append(ttsOnCb, document.createTextNode('TTS enabled'));

    const voiceSel = document.createElement('select');
    voiceSel.className = 'live-select';
    voiceSel.style.maxWidth = '190px';
    function populateVoices() {
      voiceSel.replaceChildren();
      const def = document.createElement('option');
      def.value = '';
      def.textContent = 'System default voice';
      voiceSel.appendChild(def);
      for (const v of getTts().voices()) {
        const o = document.createElement('option');
        o.value = v.name;
        o.textContent = `${v.name} (${v.lang})`;
        voiceSel.appendChild(o);
      }
      voiceSel.value = s.tts.voiceName || '';
    }
    populateVoices();
    if (window.speechSynthesis && 'onvoiceschanged' in window.speechSynthesis) {
      window.speechSynthesis.onvoiceschanged = populateVoices;
    }
    voiceSel.addEventListener('change', () => setTtsConfig({ voiceName: voiceSel.value }));

    const rateIn = document.createElement('input');
    rateIn.className = 'live-input';
    rateIn.type = 'number';
    rateIn.step = '0.1';
    rateIn.min = '0.5';
    rateIn.max = '2';
    rateIn.style.width = '64px';
    rateIn.value = String(s.tts.rate ?? 1.05);
    rateIn.title = 'Speech rate (0.5–2.0)';
    rateIn.addEventListener('change', () => setTtsConfig({ rate: Number(rateIn.value) || 1 }));

    const pitchIn = document.createElement('input');
    pitchIn.className = 'live-input';
    pitchIn.type = 'number';
    pitchIn.step = '0.1';
    pitchIn.min = '0.5';
    pitchIn.max = '2';
    pitchIn.style.width = '64px';
    pitchIn.value = String(s.tts.pitch ?? 1.0);
    pitchIn.title = 'Speech pitch (0.5–2.0)';
    pitchIn.addEventListener('change', () => setTtsConfig({ pitch: Number(pitchIn.value) || 1 }));

    const customTtsIn = document.createElement('input');
    customTtsIn.className = 'live-input';
    customTtsIn.placeholder = 'Optional local TTS URL (http://127.0.0.1:...)';
    customTtsIn.style.flex = '1';
    customTtsIn.style.minWidth = '190px';
    customTtsIn.value = s.tts.customUrl || '';
    customTtsIn.addEventListener('change', () => setTtsConfig({ customUrl: customTtsIn.value.trim() }));

    const testTtsBtn = document.createElement('button');
    testTtsBtn.type = 'button';
    testTtsBtn.className = 'live-btn';
    testTtsBtn.textContent = 'Test Voice';
    testTtsBtn.addEventListener('click', () => {
      const res = testTts();
      if (res === 'no-voices') emitStatus('no browser voices available', 'warn');
    });

    ttsRow.append(ttsOnLbl, voiceSel, document.createTextNode('rate'), rateIn, document.createTextNode('pitch'), pitchIn, customTtsIn, testTtsBtn);

    // Chat Auto-Highlights config row (synced to Creator Monitor & Producer Desk)
    const hlWrap = document.createElement('div');
    hlWrap.className = 'live-sub-divider';
    const hlSecTitle = document.createElement('div');
    hlSecTitle.className = 'live-section-title';
    hlSecTitle.textContent = 'CHAT AUTO-HIGHLIGHTS (SYNCED TO CREATOR MONITOR)';
    const hlRow = document.createElement('div');
    hlRow.className = 'live-row';
    const hlQlbl = document.createElement('label');
    hlQlbl.className = 'live-muted';
    hlQlbl.style.cssText = 'display:inline-flex;align-items:center;gap:4px;cursor:pointer';
    const hlQcb = document.createElement('input');
    hlQcb.type = 'checkbox';
    hlQcb.checked = s.highlights.questions !== false;
    hlQcb.addEventListener('change', () => setHighlights({ questions: hlQcb.checked }));
    hlQlbl.append(hlQcb, document.createTextNode('Highlight questions (?)'));

    const hlKwIn = document.createElement('input');
    hlKwIn.className = 'live-input';
    hlKwIn.placeholder = 'Highlight keywords (comma-separated, plus your Brand name)';
    hlKwIn.style.flex = '1';
    hlKwIn.style.minWidth = '210px';
    hlKwIn.value = (s.highlights.keywords || []).join(', ');
    hlKwIn.addEventListener('change', () => {
      setHighlights({ keywords: hlKwIn.value.split(',').map((k) => k.trim()).filter(Boolean) });
    });

    const hlBigLbl = document.createElement('span');
    hlBigLbl.className = 'live-muted';
    hlBigLbl.textContent = 'Big gift ≥ 💎:';
    const hlBigIn = document.createElement('input');
    hlBigIn.className = 'live-input';
    hlBigIn.type = 'number';
    hlBigIn.min = '1';
    hlBigIn.style.width = '78px';
    hlBigIn.value = String(s.highlights.bigGiftDiamonds ?? 100);
    hlBigIn.addEventListener('change', () => {
      setHighlights({ bigGiftDiamonds: Math.max(1, Number(hlBigIn.value) || 100) });
    });
    hlRow.append(hlQlbl, hlKwIn, hlBigLbl, hlBigIn);
    hlWrap.append(hlSecTitle, hlRow);

    engPanels.modtts.append(modRow1, blockedChips, ttsRow, hlWrap);

    engCard.append(engTitle, engTabs, engPanels.poll, engPanels.giveaway, engPanels.loyalty, engPanels.media, engPanels.modtts);
    workspaces.engage.appendChild(engCard);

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
      ['+ alert (OBS)', () => ({ do: 'alert', text: '{user} sent {gift}!', seconds: 4, confetti: true, mediaUrl: '', mediaType: '' })],
      ['+ obs scene', () => ({ do: 'obs', scene: (s.obs.scenes && s.obs.scenes[0]) || 'Main' })],
      ['+ obs source', () => ({ do: 'obs-source', scene: (s.obs.scenes && s.obs.scenes[0]) || 'Main', source: 'Meme Source', enabled: true, seconds: 5 })],
      ['+ obs filter', () => ({ do: 'obs-filter', source: 'Webcam', filter: 'Blur', enabled: true, seconds: 6 })],
      ['+ spin wheel', () => ({ do: 'wheel' })],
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
    workspaces.rules.appendChild(rulesCard);

    // -- Visual OBS Widget Builder + Live Preview --------------------------
    const wbCard = document.createElement('div');
    wbCard.className = 'live-card';
    const wbTitle = document.createElement('div');
    wbTitle.className = 'live-section-title';
    wbTitle.textContent = 'OBS OVERLAY WIDGET BUILDER & LIVE PREVIEW';
    wbCard.appendChild(wbTitle);

    const widgetState = {
      widgets: ['likes', 'follow', 'chat', 'gift', 'goal', 'featured'],
      theme: 'dark',
      chatTheme: 'cards',
      layout: 'horizontal',
      safezone: false,
    };

    const checksRow = document.createElement('div');
    checksRow.className = 'live-widget-checks';
    const WIDGET_LABELS = [
      ['likes', 'Likes'],
      ['follow', 'Latest Follower'],
      ['chat', 'Live Chat Box'],
      ['gift', 'Gift Ticker'],
      ['goal', 'Multi-Goals Bar'],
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

    const chatThemeSel = document.createElement('select');
    chatThemeSel.className = 'live-select';
    chatThemeSel.innerHTML =
      '<option value="cards">Chat style: Cards</option>' +
      '<option value="minimal">Chat style: Minimal transparent</option>' +
      '<option value="neon">Chat style: Neon border</option>';
    chatThemeSel.addEventListener('change', () => { widgetState.chatTheme = chatThemeSel.value; updateWidgetUrl(); });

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
    optsRow.append(themeSel, chatThemeSel, layoutSel, szWrap);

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
    workspaces.rules.appendChild(wbCard);

    function currentOverlayUrl() {
      const origin = (location.protocol === 'http:' || location.protocol === 'https:')
        ? location.origin
        : 'http://127.0.0.1:7777';
      const allSelected = widgetState.widgets.length === WIDGET_LABELS.length || widgetState.widgets.length === 0;
      return buildWidgetUrl(origin + '/#/overlay-live', {
        widgets: allSelected ? null : widgetState.widgets,
        theme: widgetState.theme,
        chatTheme: widgetState.chatTheme,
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
    for (const t of ['gift', 'like', 'follow', 'share', 'subscribe', 'comment', 'viewers', 'battle', 'envelope', 'system']) {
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
      } else if (t === 'viewers') {
        ev.count = Number(injCount.value) || 250;
      } else if (t === 'envelope') {
        ev.coins = Number(injCount.value) || 100;
        ev.people = 10;
      } else if (t === 'battle') {
        const a = Number(injCount.value) || 640;
        ev.status = 'update';
        ev.active = a > 0;
        ev.competitors = [
          { id: 'host', name: getBrand().name || 'You (Host)', score: a },
          { id: 'rival', name: injUser.value.trim() || '@rival_live', score: Math.round(a * 0.85) },
        ];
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
    workspaces.rules.appendChild(dbgCard);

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
            const mediaSel = document.createElement('select');
            mediaSel.className = 'live-select';
            const noneOpt = document.createElement('option');
            noneOpt.value = '';
            noneOpt.textContent = 'no media';
            mediaSel.appendChild(noneOpt);
            for (const m of s.media || []) {
              const o = document.createElement('option');
              o.value = m.url;
              o.textContent = `${m.kind === 'video' ? '🎥' : '🖼'} ${m.id}`;
              mediaSel.appendChild(o);
            }
            mediaSel.value = a.mediaUrl || '';
            mediaSel.addEventListener('change', () => {
              const found = (s.media || []).find((m) => m.url === mediaSel.value);
              draftThen[idx].mediaUrl = found ? found.url : '';
              draftThen[idx].mediaType = found ? found.kind : '';
            });

            const confLbl = document.createElement('label');
            confLbl.className = 'live-muted';
            confLbl.style.cssText = 'display:inline-flex;align-items:center;gap:4px;cursor:pointer';
            const confCb = document.createElement('input');
            confCb.type = 'checkbox';
            confCb.checked = Boolean(a.confetti);
            confCb.addEventListener('change', () => { draftThen[idx].confetti = confCb.checked; });
            confLbl.append(confCb, document.createTextNode('confetti'));
            row.append(secs, mediaSel, confLbl);
          }
        }

        if (a.do === 'obs-source') {
          const scIn = document.createElement('input');
          scIn.className = 'live-input';
          scIn.style.width = '115px';
          scIn.value = a.scene || '';
          scIn.placeholder = 'OBS scene';
          scIn.addEventListener('input', () => { draftThen[idx].scene = scIn.value; });
          const srcIn = document.createElement('input');
          srcIn.className = 'live-input';
          srcIn.style.flex = '1';
          srcIn.value = a.source || '';
          srcIn.placeholder = 'Source name (e.g. Meme Overlay)';
          srcIn.addEventListener('input', () => { draftThen[idx].source = srcIn.value; });
          const secIn = document.createElement('input');
          secIn.className = 'live-input';
          secIn.type = 'number';
          secIn.min = '0';
          secIn.style.width = '68px';
          secIn.value = String(a.seconds ?? 5);
          secIn.title = 'Auto-revert after seconds (0 = stay toggled)';
          secIn.addEventListener('input', () => { draftThen[idx].seconds = Number(secIn.value) || 0; });
          row.append(scIn, srcIn, secIn, document.createTextNode('s'));
        }

        if (a.do === 'obs-filter') {
          const srcIn = document.createElement('input');
          srcIn.className = 'live-input';
          srcIn.style.width = '130px';
          srcIn.value = a.source || '';
          srcIn.placeholder = 'Source (Webcam)';
          srcIn.addEventListener('input', () => { draftThen[idx].source = srcIn.value; });
          const fltIn = document.createElement('input');
          fltIn.className = 'live-input';
          fltIn.style.flex = '1';
          fltIn.value = a.filter || '';
          fltIn.placeholder = 'Filter name (e.g. Blur)';
          fltIn.addEventListener('input', () => { draftThen[idx].filter = fltIn.value; });
          const secIn = document.createElement('input');
          secIn.className = 'live-input';
          secIn.type = 'number';
          secIn.min = '0';
          secIn.style.width = '68px';
          secIn.value = String(a.seconds ?? 6);
          secIn.title = 'Auto-revert after seconds (0 = stay toggled)';
          secIn.addEventListener('input', () => { draftThen[idx].seconds = Number(secIn.value) || 0; });
          row.append(srcIn, fltIn, secIn, document.createTextNode('s'));
        }

        if (a.do === 'wheel') {
          const info = document.createElement('span');
          info.className = 'live-muted';
          info.textContent = 'Triggers a live Spin Wheel spin in OBS';
          row.appendChild(info);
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

    let feedBrand = '';
    let renderedHead;
    function renderFeed(incoming) {
      // A rule or poll can already have rendered this event before the final
      // session notification. Filter, settings and hydration changes rebuild.
      if (incoming && incoming === renderedHead) return;
      renderedHead = s.feed[0];
      if (!incoming) {
        feedBrand = getBrand().name || (s.meta && s.meta.handle) || '';
        feedList.replaceChildren();
      }
      const visible = s.feed.filter((ev) => {
        if (feedFilter === 'chat' && ev.type !== 'comment') return false;
        if (feedFilter === 'main' && (ev.type === 'like' || ev.type === 'system')) return false;
        if (feedQuery && !matchesChatSearch(ev, feedQuery)) return false;
        return true;
      });
      if (visible.length === 0) {
        feedList.replaceChildren();
        const empty = document.createElement('div');
        empty.className = 'live-muted';
        empty.textContent = feedQuery
          ? `No events match "${feedQuery}".`
          : (s.feed.length > 0
              ? 'No messages match this filter yet (likes are still counted in the LIKES box above).'
              : 'Waiting for events — connect a live stream or click "Try Demo Mode" above.');
        feedList.appendChild(empty);
        return;
      }
      if (incoming) {
        // The session prepends events and trims the oldest. A filtered-out
        // event can still evict a visible row at the tail of the feed.
        const insert = visible[0] === incoming;
        const keep = insert ? visible.length - 1 : visible.length;
        while (feedList.childElementCount > keep) {
          feedList.lastElementChild.remove();
        }
        if (!insert) return;
      }
      for (const ev of incoming ? [incoming] : visible) {
        const hl = !ev._blocked ? classifyHighlight(ev, s.highlights, feedBrand) : { highlighted: false, reasons: [] };
        const hlClass = hl.reasons.includes('big-gift') || hl.reasons.includes('envelope')
          ? ' ev-hl-gold'
          : (hl.reasons.includes('keyword') ? ' ev-hl-kw' : (hl.reasons.includes('question') ? ' ev-hl-q' : ''));
        const line = document.createElement('div');
        line.className = feedClass(ev.type) + (ev._blocked ? ' ev-blocked' : '') + hlClass;
        const plat = String(ev.platform || '').toLowerCase();
        const platTag = {
          tiktok: 'TT', twitch: 'TW', kick: 'KK', youtube: 'YT',
          instagram: 'IG', facebook: 'FB', rumble: 'RB', custom: 'EX',
        }[plat] || '';
        const makePlatSpan = () => {
          if (!platTag) return null;
          const b = document.createElement('span');
          b.className = 'plat-badge plat-' + plat;
          b.textContent = platTag;
          return b;
        };
        const appendHlPill = (target) => {
          if (!hl.highlighted) return;
          const pill = document.createElement('span');
          if (hl.reasons.includes('big-gift')) { pill.className = 'hl-pill gold'; pill.textContent = '★ BIG GIFT'; }
          else if (hl.reasons.includes('envelope')) { pill.className = 'hl-pill gold'; pill.textContent = 'COIN DROP'; }
          else if (hl.reasons.includes('keyword')) { pill.className = 'hl-pill kw'; pill.textContent = 'MENTION'; }
          else if (hl.reasons.includes('question')) { pill.className = 'hl-pill q'; pill.textContent = 'QUESTION'; }
          target.appendChild(pill);
        };
        if (ev.type === 'comment') {
          line.classList.add('ev-flex');
          const span = document.createElement('span');
          const pb = makePlatSpan();
          if (pb) span.appendChild(pb);
          appendHlPill(span);
          span.appendChild(document.createTextNode(feedLine(ev) + (ev._blocked ? ` [${ev._blocked}]` : '')));
          const starBtn = document.createElement('button');
          starBtn.type = 'button';
          starBtn.className = 'live-feature-btn';
          starBtn.title = 'Spotlight this comment on the OBS overlay';
          starBtn.textContent = '★';
          starBtn.addEventListener('click', () => featureComment(ev.user, ev.text, ev.platform || '').catch(() => {}));
          const banBtn = document.createElement('button');
          banBtn.type = 'button';
          banBtn.className = 'live-feature-btn';
          banBtn.title = 'Block @' + (ev.user || '') + ' from OBS chat & TTS';
          banBtn.textContent = '🚫';
          banBtn.addEventListener('click', () => blockUser(ev.user));
          line.append(span, starBtn, banBtn);
        } else {
          const pb = makePlatSpan();
          if (pb) line.appendChild(pb);
          appendHlPill(line);
          line.appendChild(document.createTextNode(feedLine(ev)));
        }
        if (incoming) feedList.prepend(line);
        else feedList.appendChild(line);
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

    function renderMediaLibrary() {
      mediaGrid.replaceChildren();
      for (const m of s.media || []) {
        const item = document.createElement('div');
        item.className = 'live-media-item';
        if (m.kind === 'video') {
          const v = document.createElement('video');
          v.src = m.url;
          v.muted = true;
          v.loop = true;
          v.autoplay = true;
          v.playsInline = true;
          item.appendChild(v);
        } else {
          const img = document.createElement('img');
          img.src = m.url;
          img.alt = m.id;
          item.appendChild(img);
        }
        const nm = document.createElement('div');
        nm.className = 'live-media-name';
        nm.textContent = m.id;
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'live-pad-del';
        del.textContent = '×';
        del.title = 'Delete media';
        del.addEventListener('click', () => deleteMedia(m.filename).catch(() => {}));
        item.append(nm, del);
        mediaGrid.appendChild(item);
      }
    }

    function renderLoyalty() {
      // Loyalty summary
      const loy = s.loyalty || { totalViewers: 0, topViewers: [], recentRedemptions: [] };
      const rewardsTxt = loy.config && loy.config.rewards
        ? loy.config.rewards.map((r) => `!redeem ${r.id} (${r.cost})`).join(' · ')
        : '!redeem hydrate (100) · !redeem spin (500)';
      loySummary.textContent = `${loy.totalViewers || 0} tracked viewers · Chat commands: !points · ${rewardsTxt}`;
      loyList.replaceChildren();
      for (const v of (loy.topViewers || []).slice(0, 6)) {
        const chip = document.createElement('span');
        chip.className = 'live-chip';
        chip.style.borderColor = v.rankColor || 'var(--border)';
        chip.textContent = `${v.user} · ${v.points.toLocaleString()} pts (${v.rank})`;
        loyList.appendChild(chip);
      }
    }

    function renderEngagement() {
      // Multi-platform badges
      const p = (s.meta && s.meta.platforms) || {};
      const tw = p.twitch || { state: 'disconnected', channel: '' };
      const kk = p.kick || { state: 'disconnected', channel: '' };
      const yt = p.youtube || { state: 'disconnected', channel: '' };
      twBadge.textContent = tw.state === 'connected' ? `TW: #${tw.channel}` : `TW: ${tw.state}`;
      twBadge.className = 'live-badge' + (tw.state === 'connected' ? ' ok' : '');
      twBtn.textContent = tw.state === 'connected' ? 'Leave Twitch' : 'Join Twitch';
      kkBadge.textContent = kk.state === 'connected' ? `KK: ${kk.channel}` : `KK: ${kk.state}`;
      kkBadge.className = 'live-badge' + (kk.state === 'connected' ? ' ok' : '');
      kkBtn.textContent = kk.state === 'connected' ? 'Leave Kick' : 'Join Kick';
      ytBadge.textContent = yt.state === 'connected' ? `YT: ${yt.channel}` : `YT: ${yt.state}`;
      ytBadge.className = 'live-badge' + (yt.state === 'connected' ? ' ok' : '');
      ytBtn.textContent = yt.state === 'connected' ? 'Leave YouTube' : 'Join YouTube';

      renderLoyalty();

      // Poll live view
      pollLiveView.replaceChildren();
      if (s.poll && s.poll.question && (s.poll.active || s.poll.total > 0)) {
        const head = document.createElement('div');
        head.className = 'live-muted';
        head.textContent = `${s.poll.active ? '● LIVE' : 'CLOSED'} — "${s.poll.question}" (${s.poll.total} votes · viewers type !vote 1..${s.poll.options.length})`;
        pollLiveView.appendChild(head);
        s.poll.options.forEach((opt, i) => {
          const r = document.createElement('div');
          r.className = 'live-poll-bar-row';
          r.textContent = `${i + 1}. ${opt.label} — ${opt.votes} (${opt.pct}%)`;
          const tr = document.createElement('div');
          tr.className = 'live-poll-bar-track';
          const fl = document.createElement('div');
          fl.className = 'live-poll-bar-fill';
          fl.style.width = (opt.pct || 0) + '%';
          tr.appendChild(fl);
          r.appendChild(tr);
          pollLiveView.appendChild(r);
        });
      }

      // Giveaway live status
      if (s.giveaway && s.giveaway.winner && s.giveaway.winner.user) {
        gwStatus.textContent = `🎉 Winner: @${s.giveaway.winner.user} (from ${s.giveaway.entrantsCount} entrants) — click Pick Winner to reroll.`;
      } else if (s.giveaway && s.giveaway.active) {
        gwStatus.textContent = `● OPEN — Viewers type "${s.giveaway.keyword}" in chat (${s.giveaway.entrantsCount} entered so far).`;
      } else {
        gwStatus.textContent = 'No active giveaway. Set a keyword and click Open Giveaway.';
      }

      // Blocked users chips
      blockedChips.replaceChildren();
      const blocked = (s.moderation && s.moderation.blockedUsers) || [];
      if (blocked.length > 0) {
        const lbl = document.createElement('span');
        lbl.className = 'live-muted';
        lbl.textContent = 'Blocked users:';
        blockedChips.appendChild(lbl);
        for (const u of blocked) {
          const chip = document.createElement('span');
          chip.className = 'live-chip';
          chip.appendChild(document.createTextNode('@' + u));
          const x = document.createElement('button');
          x.type = 'button';
          x.textContent = '×';
          x.title = 'Unblock @' + u;
          x.addEventListener('click', () => unblockUser(u));
          chip.appendChild(x);
          blockedChips.appendChild(chip);
        }
      }

      renderMediaLibrary();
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

      badge.textContent = 'source: ' + (s.meta.mode === 'mock' ? 'demo mode' : (s.meta.source || 'standby'));
      badge.className = 'live-badge' + (s.meta.mode === 'tiktok' ? ' ok' : '');

      // Keep the Active Connection Banner super clean: collapse input form when connected!
      const liveClock = formatStreamDuration(s.startedAt);
      const clockBadge = liveClock ? ` · ⏱ ${liveClock}` : '';
      if (s.meta.mode === 'mock') {
        activeBanner.style.display = 'flex';
        activeBanner.className = 'live-state-banner demo';
        activeBannerText.innerHTML =
          `<strong>● Demo Mode Active${clockBadge}</strong>` +
          '<span>Simulating chat, viewers, gifts &amp; PK battles offline.</span>';
        activeBannerStop.textContent = '■ Stop Demo Mode';
        connTitle.style.display = 'none';
        srcRow.style.display = showSwitchForm ? 'flex' : 'none';
        srcRow.style.marginTop = showSwitchForm ? '10px' : '0';
        idleBtn.style.display = 'none';
        mockBtn.style.display = 'none';
        goLiveBtn.textContent = 'Switch to TikTok LIVE';
      } else if (s.meta.mode === 'tiktok' && s.meta.handle) {
        activeBanner.style.display = 'flex';
        activeBanner.className = 'live-state-banner';
        activeBannerText.innerHTML =
          `<strong>● Connected to @${s.meta.handle} (TikTok LIVE)${clockBadge}</strong>` +
          '<span>Receiving live chat, viewers, likes &amp; gifts.</span>';
        activeBannerStop.textContent = '■ Disconnect @' + s.meta.handle;
        connTitle.style.display = 'none';
        srcRow.style.display = showSwitchForm ? 'flex' : 'none';
        srcRow.style.marginTop = showSwitchForm ? '10px' : '0';
        idleBtn.style.display = 'none';
        mockBtn.style.display = '';
        goLiveBtn.textContent = 'Switch Handle';
      } else {
        activeBanner.style.display = 'none';
        connTitle.style.display = '';
        srcRow.style.display = 'flex';
        srcRow.style.marginTop = '0';
        idleBtn.style.display = 'none';
        mockBtn.style.display = '';
        goLiveBtn.textContent = 'Connect TikTok LIVE';
      }

      if (s.meta.lastError) {
        connErr.textContent = s.meta.lastError;
        connErr.style.display = '';
      }

      viewersCard.v.textContent = s.stats.viewers > 0 ? s.stats.viewers.toLocaleString() : '—';
      viewersCard.card.querySelector('.k').textContent = s.stats.peakViewers > 0
        ? `VIEWERS (PEAK ${s.stats.peakViewers.toLocaleString()})`
        : 'VIEWERS';
      diamonds.v.textContent = s.stats.diamonds.toLocaleString();
      likes.v.textContent = s.stats.likes.toLocaleString();
      follows.v.textContent = s.stats.follows.toLocaleString();
      shares.v.textContent = s.stats.shares.toLocaleString();
      comments.v.textContent = s.stats.comments.toLocaleString();

      // Active PK Battle bar
      if (s.battle && s.battle.active && Array.isArray(s.battle.competitors) && s.battle.competitors.length >= 2) {
        const [a, b] = s.battle.competitors;
        const sa = Number(a.score) || 0;
        const sb = Number(b.score) || 0;
        const tot = sa + sb;
        const pctA = tot > 0 ? Math.max(6, Math.min(94, Math.round((sa / tot) * 100))) : 50;
        battleLeft.textContent = `${a.name || 'Host 1'} — ${sa.toLocaleString()}`;
        battleRight.textContent = `${sb.toLocaleString()} — ${b.name || 'Host 2'}`;
        battleFillA.style.width = pctA + '%';
        battleBar.style.display = 'flex';
      } else {
        battleBar.style.display = 'none';
      }

      // Sync highlights inputs when restored from backup or another window
      if (s.highlights) {
        hlQcb.checked = s.highlights.questions !== false;
        if (document.activeElement !== hlKwIn) hlKwIn.value = (s.highlights.keywords || []).join(', ');
        if (document.activeElement !== hlBigIn) hlBigIn.value = String(s.highlights.bigGiftDiamonds ?? 100);
      }

      const pct = Math.min(100, (s.stats.diamonds / Math.max(1, s.goalTarget)) * 100);
      fill.style.width = pct + '%';
      miniGoalFill.style.width = pct + '%';
      miniGoalFill.style.background = accent;
      diamonds.card.querySelector('.k').textContent = `DIAMONDS (${Math.floor(pct)}% OF ${s.goalTarget.toLocaleString()})`;
      topCard.v.textContent = s.topGifter.user ? s.topGifter.user : '—';
      goalText.textContent = 'GOAL ' + s.stats.diamonds.toLocaleString() + ' / ' + s.goalTarget.toLocaleString() + ' diamonds (' + Math.floor(pct) + '%)';
      if (document.activeElement !== goalInput) goalInput.value = String(s.goalTarget);
      if (s.goals) {
        if (document.activeElement !== folGoalIn) folGoalIn.value = String(s.goals.followers);
        if (document.activeElement !== likeGoalIn) likeGoalIn.value = String(s.goals.likes);
      }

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

      if (s.producerCue && s.producerCue.text) {
        cueActiveTxt.textContent = (s.producerCue.level === 'urgent' ? '🚨 ' : '📣 ') + 'On Creator Monitor: "' + s.producerCue.text + '"';
        cueActiveBar.style.display = 'flex';
      } else {
        cueActiveBar.style.display = 'none';
      }

      if (s.activeAlert && s.activeAlert.text) {
        alertBanner.textContent = (s.activeAlert.confetti ? '🎉 ' : '') + s.activeAlert.text;
        alertBanner.style.display = '';
      } else {
        alertBanner.style.display = 'none';
      }

      renderObsDeck();
      renderEngagement();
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
    const offSession = busOn('session:updated', ({ kind, event } = {}) => {
      if (!root.isConnected) { offSession(); return; }
      if (kind === 'loyalty') return renderLoyalty();
      // Comments and likes only change their counter and the feed. Polls,
      // rule actions and giveaways send their own session notifications.
      if (kind === 'event' && (event.type === 'comment' || event.type === 'like')) {
        if (event.type === 'comment') comments.v.textContent = s.stats.comments.toLocaleString();
        else likes.v.textContent = s.stats.likes.toLocaleString();
        return renderFeed(event);
      }
      renderAll();
      if (kind === 'obs' || kind === 'sounds' || kind === 'media') renderThenList();
    });
    const offBrand = busOn('brand:changed', () => {
      if (!root.isConnected) { offBrand(); return; }
      renderAll();
    });

    const liveClockTimer = setInterval(() => {
      if (!root.isConnected) { clearInterval(liveClockTimer); return; }
      if (s.startedAt && (s.meta.mode === 'mock' || s.meta.mode === 'tiktok')) {
        const dur = formatStreamDuration(s.startedAt);
        const strong = activeBannerText.querySelector('strong');
        if (strong && dur) {
          strong.textContent = s.meta.mode === 'mock'
            ? `● Demo Mode Active · ⏱ ${dur}`
            : `● Connected to @${s.meta.handle} (TikTok LIVE) · ⏱ ${dur}`;
        }
      }
    }, 1000);

    renderAll();
    renderThenList();

    return () => {
      clearInterval(liveClockTimer);
      window.removeEventListener('keydown', onKeyDown);
      if (window.speechSynthesis?.onvoiceschanged === populateVoices) {
        window.speechSynthesis.onvoiceschanged = null;
      }
      offStatus();
      offSession();
      offBrand();
    };
  },
});
