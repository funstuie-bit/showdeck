// SHOWDECK — OBS overlay route (#/overlay-live).
//
// Transparent browser source for OBS Studio (1920x1080 horizontal OR 1080x1920
// vertical for TikTok LIVE via ?layout=vertical, ?widgets=..., ?chatTheme=...,
// ?game=likerace|giftdrop|wheel|timer, ?safezone=1).

import { registerTool } from '../main.js';
import { get as getBrand, applyRemote as applyRemoteBrand } from '../store/brand.js';
import { on as busOn } from '../core/bus.js';
import { startBridge, onEvent } from '../live/ws.js';
import { readGamesLocal } from '../live/session.js';
import { makeSounds } from '../live/sounds.js';
import { parseOverlayOptions } from '../core/widget-url.js';
import { makeLikeRace, makeGiftDrop } from '../core/games-core.js';
import { checkModeration } from '../core/engage-core.js';
import { DEFAULT_WHEEL_SLICES, formatClock } from '../core/state-defaults.js';
import { makePlatformBadge } from '../core/platform-badge.js';

const GOAL_KEY = 'showdeck.goal';
const GOAL_DEFAULT = 5000;
const GAME_BOARD_MAX = 60;

let gameSounds = null;

function ensureStyles() {
  if (document.getElementById('overlay-live-css')) return;
  const style = document.createElement('style');
  style.id = 'overlay-live-css';
  style.textContent = `
html:has(body.obs-mode),
html:has(body.obs-mode) body { background: transparent !important; }
body.obs-mode { background: transparent !important; }
body.obs-mode nav.sidebar { display: none !important; }
body.obs-mode footer.statusbar { display: none !important; }
body.obs-mode #panel {
  margin: 0 !important; padding: 0 !important;
  max-width: none !important; background: transparent !important;
  overflow: hidden;
}

.obs-stage {
  position: fixed; left: 50%; top: 50%;
  pointer-events: none; z-index: 5;
  overflow: hidden;
}
.obs-fx-canvas {
  position: absolute; inset: 0; width: 100%; height: 100%;
  pointer-events: none; z-index: 35;
}
.obs-physics-canvas {
  position: absolute; inset: 0; width: 100%; height: 100%;
  pointer-events: none; z-index: 12;
}

.obs-plat-badge {
  display: inline-block; padding: 2px 7px; border-radius: 5px;
  font-family: var(--font-mono); font-size: 13px; font-weight: 800;
  letter-spacing: 0.06em; vertical-align: middle; margin-right: 8px;
}

.obs-corner {
  position: absolute; text-align: center;
  text-shadow: 0 2px 14px rgba(0, 0, 0, 0.72);
  z-index: 10;
}
.obs-likes { left: 48px; top: 44px; text-align: left; }
.obs-follow { right: 48px; top: 44px; text-align: right; }
.obs-gift { left: 48px; bottom: 158px; text-align: left; }
.obs-goal { position: absolute; left: 48px; right: 48px; bottom: 38px; z-index: 10; }

.obs-w-label {
  font-family: var(--font-mono); font-size: 19px; letter-spacing: 0.2em; font-weight: 700; opacity: 0.88;
}
.obs-w-value { font-family: var(--font-display); font-size: 46px; font-weight: 700; line-height: 1.12; }
.obs-likes-text { font-family: var(--font-mono); font-size: 36px; font-weight: 700; font-variant-numeric: tabular-nums; }
.obs-gift-text {
  display: inline-block; font-family: var(--font-display); font-size: 32px; font-weight: 700;
  padding: 10px 22px; border-radius: 14px;
  background: rgba(12, 13, 18, 0.78);
  border: 2px solid rgba(255, 255, 255, 0.18);
  backdrop-filter: blur(8px);
}
.obs-goal-text {
  font-family: var(--font-mono); font-size: 20px; font-weight: 700; letter-spacing: 0.1em;
  margin-bottom: 8px; text-align: center;
  text-shadow: 0 2px 10px rgba(0,0,0,0.65);
}
.obs-goal-track {
  height: 26px; border-radius: 999px; overflow: hidden;
  background: rgba(10, 12, 16, 0.55);
  border: 2px solid rgba(255, 255, 255, 0.28);
}
.obs-goal-fill {
  height: 100%; width: 0%; border-radius: 999px;
  transition: width 0.4s cubic-bezier(0.22, 1, 0.36, 1);
}
.obs-subgoals {
  display: flex; justify-content: center; gap: 22px; margin-top: 8px;
  font-family: var(--font-mono); font-size: 15px; font-weight: 700;
  opacity: 0.9; text-shadow: 0 2px 8px rgba(0,0,0,0.65);
}

@keyframes obs-ticker-in {
  from { opacity: 0; transform: translateY(18px) scale(0.95); }
  to   { opacity: 1; transform: none; }
}
.obs-gift-in { animation: obs-ticker-in 0.4s cubic-bezier(0.22, 1, 0.36, 1) both; }
@keyframes obs-featured-in {
  from { opacity: 0; translate: 0 18px; scale: 0.95; }
  to   { opacity: 1; translate: 0 0; scale: 1; }
}
.obs-featured-in { animation: obs-featured-in 0.4s cubic-bezier(0.22, 1, 0.36, 1) both; }

/* Live Chat Box (?widgets=chat) */
.obs-chat {
  position: absolute; left: 48px; top: 132px; width: 450px;
  display: flex; flex-direction: column; gap: 10px; z-index: 12;
  max-height: 520px; overflow: hidden; justify-content: flex-end;
}
.obs-chat-row {
  padding: 11px 16px; border-radius: 14px;
  background: rgba(12, 13, 18, 0.78);
  border: 1px solid rgba(255, 255, 255, 0.16);
  backdrop-filter: blur(8px);
  font-size: 22px; line-height: 1.32; color: #fff;
  animation: obs-ticker-in 0.32s cubic-bezier(0.22, 1, 0.36, 1) both;
  word-break: break-word;
}
.obs-chat-user { font-family: var(--font-display); font-weight: 800; margin-right: 8px; }
.obs-chat.theme-minimal .obs-chat-row {
  background: transparent; border: none; padding: 4px 2px; backdrop-filter: none;
  text-shadow: 0 2px 10px rgba(0, 0, 0, 0.92), 0 0 4px rgba(0, 0, 0, 0.95);
}
.obs-chat.theme-neon .obs-chat-row {
  background: rgba(10, 8, 22, 0.86);
  border: 2px solid var(--obs-accent, #e63946);
  box-shadow: 0 0 18px rgba(230, 57, 70, 0.35);
}

/* Featured comment card */
.obs-featured {
  left: 50%; bottom: 162px; transform: translateX(-50%);
  max-width: 44%; text-align: center;
  padding: 16px 28px; border-radius: 18px;
  background: rgba(12, 13, 18, 0.84);
  border: 2px solid rgba(255, 255, 255, 0.22);
  box-shadow: 0 14px 40px rgba(0, 0, 0, 0.48);
  backdrop-filter: blur(10px);
}
.obs-featured-user { font-size: 22px; font-weight: 800; letter-spacing: 0.04em; opacity: 0.94; margin-bottom: 4px; }
.obs-featured-text { font-size: 32px; font-weight: 800; line-height: 1.25; }

/* Live Poll Card */
.obs-poll {
  position: absolute; right: 48px; top: 180px; width: 420px; z-index: 16;
  padding: 18px 22px; border-radius: 18px;
  background: rgba(12, 13, 18, 0.86);
  border: 2px solid var(--obs-accent, #e63946);
  box-shadow: 0 14px 40px rgba(0, 0, 0, 0.55);
  backdrop-filter: blur(10px);
  color: #fff; text-align: left; display: none;
}
.obs-poll-q { font-family: var(--font-display); font-size: 26px; font-weight: 800; margin: 4px 0 12px; line-height: 1.2; }
.obs-poll-opt { margin-bottom: 10px; }
.obs-poll-opt-head { display: flex; justify-content: space-between; font-size: 18px; font-weight: 700; margin-bottom: 4px; }
.obs-poll-bar { height: 14px; border-radius: 999px; background: rgba(255,255,255,0.14); overflow: hidden; }
.obs-poll-bar-fill { height: 100%; border-radius: 999px; background: var(--obs-accent, #e63946); transition: width 0.35s ease; }
.obs-poll-foot { font-family: var(--font-mono); font-size: 14px; opacity: 0.8; margin-top: 6px; }

/* Giveaway Banner & Winner Card */
.obs-giveaway {
  position: absolute; left: 50%; top: 44px; transform: translateX(-50%);
  z-index: 18; padding: 14px 28px; border-radius: 16px;
  background: rgba(12, 13, 18, 0.88);
  border: 2px solid #f5b942;
  box-shadow: 0 14px 42px rgba(0, 0, 0, 0.55);
  color: #fff; text-align: center; display: none;
}
.obs-giveaway-kicker { font-family: var(--font-mono); font-size: 15px; letter-spacing: 0.16em; color: #f5b942; font-weight: 800; }
.obs-giveaway-main { font-family: var(--font-display); font-size: 32px; font-weight: 800; margin-top: 2px; }

/* On-stream Rule Alert Card (with optional GIF / Video media) */
.obs-alert-card {
  position: absolute; left: 50%; top: 32%; transform: translate(-50%, -50%) scale(0.85);
  z-index: 30; max-width: 78%; min-width: 440px; text-align: center;
  padding: 26px 40px; border-radius: 22px;
  background: rgba(12, 13, 18, 0.9);
  border: 3px solid var(--obs-accent, #e63946);
  box-shadow: 0 22px 70px rgba(0, 0, 0, 0.65), 0 0 40px rgba(230, 57, 70, 0.35);
  opacity: 0; pointer-events: none;
  transition: opacity 0.28s ease, transform 0.32s cubic-bezier(0.22, 1, 0.36, 1);
}
.obs-alert-card.show { opacity: 1; transform: translate(-50%, -50%) scale(1); }
.obs-alert-media { margin: 0 auto 14px; max-width: 420px; max-height: 280px; border-radius: 14px; overflow: hidden; display: none; }
.obs-alert-media img, .obs-alert-media video { max-width: 420px; max-height: 280px; display: block; margin: 0 auto; border-radius: 14px; object-fit: contain; }
.obs-alert-kicker {
  font-family: var(--font-mono); font-size: 19px; font-weight: 700; letter-spacing: 0.22em;
  text-transform: uppercase; margin-bottom: 8px;
}
.obs-alert-main {
  font-family: var(--font-display); font-size: 52px; font-weight: 700; line-height: 1.12; color: #fff;
  text-shadow: 0 3px 16px rgba(0,0,0,0.65);
}

/* Like Race */
.obs-race {
  position: absolute; left: 50%; bottom: 48px; transform: translateX(-50%);
  width: 860px; max-width: calc(100% - 96px); text-align: center; z-index: 10;
}
.obs-race-total {
  font-size: 62px; font-weight: 900; line-height: 1.18;
  font-variant-numeric: tabular-nums; margin-bottom: 10px;
  text-shadow: 0 3px 18px rgba(0, 0, 0, 0.65);
}
.obs-race-track { height: 34px; }
.obs-milestone {
  position: absolute; left: 50%; top: 36%; transform: translate(-50%, -50%);
  font-size: 104px; font-weight: 900; letter-spacing: 0.04em;
  white-space: nowrap; opacity: 0; pointer-events: none; z-index: 20;
  text-shadow: 0 4px 30px rgba(0, 0, 0, 0.65);
}
@keyframes obs-milestone-flash {
  0%   { opacity: 0; transform: translate(-50%, -42%) scale(0.8); }
  12%  { opacity: 1; transform: translate(-50%, -50%) scale(1.04); }
  20%  { opacity: 1; transform: translate(-50%, -50%) scale(1); }
  75%  { opacity: 1; transform: translate(-50%, -50%) scale(1); }
  100% { opacity: 0; transform: translate(-50%, -56%) scale(1.06); }
}
.obs-milestone-in { animation: obs-milestone-flash 2s ease both; }

/* Gift Drop Leaderboard */
.obs-board {
  position: absolute; right: 44px; top: 44px; width: 390px;
  max-height: calc(100% - 88px); overflow: hidden;
  padding: 16px 20px; border-radius: 16px;
  background: rgba(12, 13, 18, 0.72);
  border: 2px solid rgba(255, 255, 255, 0.18);
  backdrop-filter: blur(8px); text-align: left; z-index: 15;
}
.obs-board-list { margin-top: 10px; display: flex; flex-direction: column; gap: 6px; }
.obs-board-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 28px; font-weight: 800; line-height: 1.3; }
.obs-board-rank { display: inline-block; width: 34px; text-align: center; font-size: 22px; opacity: 0.85; }
.obs-board-user { flex: 1; font-family: var(--font-display); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.obs-board-coins { font-family: var(--font-mono); font-variant-numeric: tabular-nums; color: #ffd166; }
.obs-board-empty { font-size: 24px; font-weight: 700; opacity: 0.7; }

/* Spin Wheel (?game=wheel) */
.obs-wheel-wrap {
  position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
  display: flex; flex-direction: column; align-items: center; gap: 22px; z-index: 15;
}
.obs-wheel-canvas { display: block; filter: drop-shadow(0 20px 55px rgba(0, 0, 0, 0.65)); }
.obs-wheel-result {
  padding: 14px 32px; border-radius: 16px;
  background: rgba(12, 13, 18, 0.88);
  border: 3px solid var(--obs-accent, #e63946);
  font-family: var(--font-display); font-size: 40px; font-weight: 800; color: #fff;
  text-align: center; min-width: 360px;
}

/* Subathon Timer (?game=timer) */
.obs-timer-card {
  position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
  z-index: 15; padding: 36px 64px; border-radius: 26px;
  background: rgba(12, 13, 18, 0.86);
  border: 3px solid var(--obs-accent, #e63946);
  box-shadow: 0 24px 68px rgba(0, 0, 0, 0.65);
  text-align: center; color: #fff; min-width: 620px;
}
.obs-timer-kicker {
  font-family: var(--font-mono); font-size: 22px; font-weight: 800; letter-spacing: 0.22em;
  text-transform: uppercase; opacity: 0.85; margin-bottom: 10px;
}
.obs-timer-clock {
  font-family: var(--font-mono); font-size: 132px; font-weight: 800; line-height: 1;
  font-variant-numeric: tabular-nums; letter-spacing: 0.04em;
  text-shadow: 0 4px 26px rgba(0,0,0,0.6);
}
.obs-timer-rates {
  font-family: var(--font-mono); font-size: 18px; opacity: 0.8; margin-top: 16px;
}
.obs-timer-bump {
  position: absolute; left: 50%; top: -28px; transform: translateX(-50%);
  font-family: var(--font-display); font-size: 44px; font-weight: 900; color: #3dd68c;
  text-shadow: 0 3px 16px rgba(0,0,0,0.85); pointer-events: none; opacity: 0;
}
@keyframes obs-bump-rise {
  0%   { opacity: 0; transform: translate(-50%, 16px) scale(0.85); }
  18%  { opacity: 1; transform: translate(-50%, -10px) scale(1.06); }
  75%  { opacity: 1; transform: translate(-50%, -42px) scale(1); }
  100% { opacity: 0; transform: translate(-50%, -70px) scale(0.95); }
}
.obs-bump-in { animation: obs-bump-rise 1.9s ease-out both; }

/* Screen shake */
@keyframes obs-shake {
  0%, 100% { translate: 0 0; }
  20% { translate: -10px 6px; }
  40% { translate: 10px -8px; }
  60% { translate: -8px -4px; }
  80% { translate: 8px 6px; }
}
.obs-shaking { animation: obs-shake 0.36s ease; }

/* Vertical 9:16 (1080x1920) TikTok LIVE layout */
.obs-vertical .obs-likes { left: 42px; top: 210px; }
.obs-vertical .obs-follow { right: 42px; top: 210px; }
.obs-vertical .obs-goal { left: 42px; right: 42px; bottom: auto; top: 315px; }
.obs-vertical .obs-chat { left: 42px; right: 150px; width: auto; top: 470px; max-height: 460px; }
.obs-vertical .obs-gift { left: 42px; right: 150px; bottom: 560px; }
.obs-vertical .obs-featured { left: 42px; right: 150px; bottom: 670px; transform: none; max-width: none; text-align: left; }
.obs-vertical .obs-poll { left: 42px; right: 150px; width: auto; top: auto; bottom: 920px; }
.obs-vertical .obs-giveaway { top: 200px; width: 86%; }
.obs-vertical .obs-race { left: 42px; right: 42px; width: auto; transform: none; top: 320px; bottom: auto; }
.obs-vertical .obs-race-total { font-size: 52px; }
.obs-vertical .obs-milestone { font-size: 76px; top: 44%; }
.obs-vertical .obs-board { left: 42px; right: 42px; top: 210px; width: auto; max-height: 980px; }
.obs-vertical .obs-alert-card { min-width: 0; width: 88%; top: 38%; }
.obs-vertical .obs-alert-main { font-size: 42px; }
.obs-vertical .obs-timer-card { min-width: 0; width: 88%; padding: 28px 24px; }
.obs-vertical .obs-timer-clock { font-size: 92px; }

/* TikTok Safe-Zone alignment guide (?safezone=1) */
.obs-sz {
  position: absolute; pointer-events: none; z-index: 40;
  border: 3px dashed rgba(255, 209, 102, 0.75);
  background: rgba(255, 209, 102, 0.12);
  color: #ffd166; font-size: 24px; font-weight: 800; letter-spacing: 0.08em;
  display: flex; align-items: center; justify-content: center; text-transform: uppercase;
}
.obs-sz-top { top: 0; left: 0; right: 0; height: 185px; border-top: 0; }
.obs-sz-bottom { bottom: 0; left: 0; right: 0; height: 520px; border-bottom: 0; }
.obs-sz-right { top: 520px; right: 0; width: 130px; bottom: 520px; border-right: 0; writing-mode: vertical-rl; }

/* Light theme overrides */
.obs-light .obs-corner,
.obs-light .obs-goal,
.obs-light .obs-race,
.obs-light .obs-board { color: #101418 !important; }
.obs-light .obs-corner { text-shadow: 0 2px 14px rgba(255, 255, 255, 0.65); }
.obs-light .obs-goal-text, .obs-light .obs-subgoals { color: #101418 !important; text-shadow: none; }
.obs-light .obs-goal-track { background: rgba(0, 0, 0, 0.12); border-color: rgba(0, 0, 0, 0.25); }
.obs-light .obs-gift-text,
.obs-light .obs-featured,
.obs-light .obs-board,
.obs-light .obs-poll,
.obs-light .obs-chat-row {
  background: rgba(255, 255, 255, 0.88);
  border-color: rgba(0, 0, 0, 0.18);
  color: #101418 !important;
  text-shadow: none;
}
.obs-light .obs-board-coins { color: #b45309; }
.obs-light .obs-milestone { color: #101418 !important; text-shadow: 0 2px 14px rgba(255, 255, 255, 0.7); }
`;
  document.head.appendChild(style);
}

function readGoalFallback() {
  try {
    const n = Number(localStorage.getItem(GOAL_KEY));
    return Number.isFinite(n) && n > 0 ? n : GOAL_DEFAULT;
  } catch { return GOAL_DEFAULT; }
}

function hashQuery() {
  const h = location.hash;
  const qi = h.indexOf('?');
  return qi >= 0 ? h.slice(qi) : '';
}

// -- Confetti particle burst (zero deps, 60fps, self-stopping when idle) ---

function makeConfetti(canvas, w, h) {
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const particles = [];
  let rafId = null;

  let stopped = false;

  function burst(accent) {
    if (stopped) return;
    const colors = [accent || '#e63946', '#ffd166', '#58c26a', '#38bdf8', '#ffffff', '#f472b6'];
    const cx = w * 0.5;
    const cy = h * 0.34;
    for (let i = 0; i < 85; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 5 + Math.random() * 16;
      particles.push({
        x: cx + (Math.random() - 0.5) * 140,
        y: cy + (Math.random() - 0.5) * 60,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 7,
        size: 8 + Math.random() * 10,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.28,
        color: colors[i % colors.length],
        life: 1.0,
      });
    }
    if (!rafId) tick();
  }

  function tick() {
    ctx.clearRect(0, 0, w, h);
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.vy += 0.42;
      p.vx *= 0.99;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vrot;
      p.life -= 0.011;
      if (p.life <= 0 || p.y > h + 40) {
        particles.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size * 0.32, p.size, p.size * 0.64);
      ctx.restore();
    }
    if (particles.length > 0 && canvas.isConnected && !stopped) {
      rafId = requestAnimationFrame(tick);
    } else {
      rafId = null;
    }
  }

  function stop() {
    stopped = true;
    cancelAnimationFrame(rafId);
    rafId = null;
    particles.length = 0;
  }

  return { burst, stop };
}

// -- 2D Physics Gift Drop Canvas Engine -----------------------------------

function makeGiftDropPhysics(canvas, w, h, { isLight, getAccent }) {
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const bodies = [];
  const MAX_BODIES = 48;
  const GRAVITY = 0.62;
  const BOUNCE = 0.42;
  const FRICTION = 0.985;
  const FLOOR_Y = h - 32;
  const SETTLE_FRAMES = 18;
  let rafId = null;
  let stopped = false;

  function spawn(drop) {
    if (stopped) return;
    const big = (Number(drop.coins) || 0) >= 100;
    const r = big ? 64 : 44 + Math.min(16, Math.floor(Math.log10(Math.max(1, drop.coins)) * 8));
    const margin = r + 30;
    const x = margin + Math.random() * Math.max(40, w - margin * 2);
    for (const b of bodies) {
      b.sleeping = false;
      b.settleFrames = 0;
    }
    bodies.push({
      x,
      y: -r - Math.random() * 60,
      vx: (Math.random() - 0.5) * 8,
      vy: 2 + Math.random() * 4,
      r,
      rot: (Math.random() - 0.5) * 0.4,
      vrot: (Math.random() - 0.5) * 0.06,
      gift: String(drop.gift || 'gift').slice(0, 14),
      user: String(drop.user || '').slice(0, 12),
      coins: Number(drop.coins) || 1,
      big,
      sleeping: false,
      settleFrames: 0,
    });
    while (bodies.length > MAX_BODIES) bodies.shift();
    if (!rafId) step();
  }

  function step() {
    ctx.clearRect(0, 0, w, h);
    const accent = getAccent() || '#e63946';

    for (const b of bodies) {
      b.px = b.x;
      b.py = b.y;
      b.prot = b.rot;
      if (b.sleeping) continue;
      b.vy += GRAVITY;
      b.vx *= FRICTION;
      b.x += b.vx;
      b.y += b.vy;
      b.rot += b.vrot;
      b.vrot *= 0.985;

      if (b.y + b.r > FLOOR_Y) {
        b.y = FLOOR_Y - b.r;
        if (Math.abs(b.vy) > 1.8) b.vy = -b.vy * BOUNCE;
        else b.vy = 0;
        b.vx *= 0.9;
      }
      if (b.x - b.r < 24) {
        b.x = 24 + b.r;
        b.vx = Math.abs(b.vx) * BOUNCE;
      } else if (b.x + b.r > w - 24) {
        b.x = w - 24 - b.r;
        b.vx = -Math.abs(b.vx) * BOUNCE;
      }
    }

    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < bodies.length; i++) {
        for (let j = i + 1; j < bodies.length; j++) {
          const a = bodies[i];
          const b = bodies[j];
          if (a.sleeping && b.sleeping) continue;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const minDist = a.r + b.r;
          const distSq = dx * dx + dy * dy;
          if (distSq < minDist * minDist && distSq > 0.0001) {
            const dist = Math.sqrt(distSq);
            const nx = dx / dist;
            const ny = dy / dist;
            const overlap = (minDist - dist) * 0.5;
            a.x -= nx * overlap;
            a.y -= ny * overlap;
            b.x += nx * overlap;
            b.y += ny * overlap;
            if (a.y + a.r > FLOOR_Y) a.y = FLOOR_Y - a.r;
            if (b.y + b.r > FLOOR_Y) b.y = FLOOR_Y - b.r;

            const rvx = b.vx - a.vx;
            const rvy = b.vy - a.vy;
            const velAlongNormal = rvx * nx + rvy * ny;
            if (velAlongNormal < 0) {
              const imp = -(1 + BOUNCE) * velAlongNormal * 0.5;
              a.vx -= imp * nx;
              a.vy -= imp * ny;
              b.vx += imp * nx;
              b.vy += imp * ny;
              if (Math.abs(imp) > 0.35) {
                a.sleeping = false; a.settleFrames = 0;
                b.sleeping = false; b.settleFrames = 0;
              }
            }
          }
        }
      }
    }

    let anyAwake = false;
    for (const b of bodies) {
      if (!b.sleeping) {
        const moved = Math.abs(b.x - b.px) + Math.abs(b.y - b.py);
        const spun = Math.abs(b.rot - b.prot);
        if (moved < 0.35 && spun < 0.005 && Math.abs(b.vx) < 0.5 && Math.abs(b.vy) < 1.2) {
          b.settleFrames += 1;
          if (b.settleFrames >= SETTLE_FRAMES) {
            b.sleeping = true;
            b.vx = 0;
            b.vy = 0;
            b.vrot = 0;
          }
        } else {
          b.settleFrames = 0;
        }
        if (!b.sleeping) anyAwake = true;
      }

      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.rot);

      ctx.beginPath();
      ctx.arc(0, 0, b.r, 0, Math.PI * 2);
      ctx.fillStyle = b.big
        ? accent
        : (isLight ? 'rgba(255,255,255,0.9)' : 'rgba(18, 20, 28, 0.88)');
      ctx.fill();
      ctx.lineWidth = b.big ? 5 : 3;
      ctx.strokeStyle = b.big ? '#ffd166' : accent;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = b.big ? '#ffffff' : (isLight ? '#101418' : '#ffffff');
      ctx.font = `900 ${Math.round(b.r * 0.34)}px -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.fillText(b.gift.toUpperCase(), 0, -b.r * 0.2);

      ctx.fillStyle = b.big ? '#fff5cc' : '#ffd166';
      ctx.font = `800 ${Math.round(b.r * 0.3)}px -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.fillText(b.coins.toLocaleString(), 0, b.r * 0.16);

      ctx.fillStyle = b.big ? 'rgba(255,255,255,0.9)' : (isLight ? 'rgba(16,20,24,0.7)' : 'rgba(255,255,255,0.72)');
      ctx.font = `700 ${Math.round(b.r * 0.21)}px -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.fillText(b.user, 0, b.r * 0.48);

      ctx.restore();
    }

    if (anyAwake && canvas.isConnected && !stopped) {
      rafId = requestAnimationFrame(step);
    } else {
      rafId = null;
    }
  }

  function stop() {
    stopped = true;
    cancelAnimationFrame(rafId);
    rafId = null;
    bodies.length = 0;
  }

  return { spawn, stop };
}

// -- 60fps Canvas Spin Wheel Engine ---------------------------------------

function makeSpinWheelRenderer(canvas, size, { onDone }) {
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  let slices = DEFAULT_WHEEL_SLICES.map((s) => ({ ...s }));
  let angle = 0; // radians
  let spinning = false;
  let rafId = null;

  function sliceSpans() {
    const total = slices.reduce((a, s) => a + Math.max(0.1, Number(s.weight) || 1), 0);
    let cursor = 0;
    return slices.map((s) => {
      const span = (Math.max(0.1, Number(s.weight) || 1) / total) * Math.PI * 2;
      const out = { ...s, start: cursor, end: cursor + span, mid: cursor + span / 2 };
      cursor += span;
      return out;
    });
  }

  function draw() {
    const cx = size / 2;
    const cy = size / 2;
    const r = size * 0.44;
    ctx.clearRect(0, 0, size, size);

    const spans = sliceSpans();
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);

    for (const sl of spans) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r, sl.start, sl.end);
      ctx.closePath();
      ctx.fillStyle = sl.color || '#e63946';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(10,12,18,0.85)';
      ctx.stroke();

      ctx.save();
      ctx.rotate(sl.mid);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 ${Math.round(size * 0.038)}px "Space Grotesk", -apple-system, sans-serif`;
      ctx.shadowColor = 'rgba(0,0,0,0.65)';
      ctx.shadowBlur = 6;
      ctx.fillText(String(sl.label).slice(0, 18), r - 24, 0);
      ctx.restore();
    }

    // Outer chrome ring + pegs
    ctx.beginPath();
    ctx.arc(0, 0, r + 6, 0, Math.PI * 2);
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    for (const sl of spans) {
      const px = Math.cos(sl.start) * (r + 5);
      const py = Math.sin(sl.start) * (r + 5);
      ctx.beginPath();
      ctx.arc(px, py, 6, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd166';
      ctx.fill();
    }

    // Center hub
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.065, 0, Math.PI * 2);
    ctx.fillStyle = '#11131a';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.restore();

    // Pointer triangle at 12 o'clock (-Math.PI / 2)
    ctx.save();
    ctx.translate(cx, cy - r - 10);
    ctx.beginPath();
    ctx.moveTo(0, 34);
    ctx.lineTo(-22, -14);
    ctx.lineTo(22, -14);
    ctx.closePath();
    ctx.fillStyle = '#ffd166';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#11131a';
    ctx.stroke();
    ctx.restore();
  }

  function setSlices(next) {
    if (Array.isArray(next) && next.length > 0) {
      slices = next;
      if (!spinning) draw();
    }
  }

  let stopped = false;

  function spinTo(spin) {
    if (stopped) return;
    const spans = sliceSpans();
    const targetIdx = Math.max(0, Math.min(spans.length - 1, Number(spin.index) || 0));
    const sl = spans[targetIdx];
    // Pointer is at -Math.PI/2; we want sl.mid + finalAngle ≡ -Math.PI/2 (mod 2π)
    const desiredMod = ((-Math.PI / 2 - sl.mid) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    const currentMod = ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    let delta = desiredMod - currentMod;
    if (delta <= 0) delta += Math.PI * 2;
    const extraTurns = 6 * Math.PI * 2;
    const startAngle = angle;
    const endAngle = startAngle + extraTurns + delta;
    const duration = 4400;
    const t0 = performance.now();
    spinning = true;
    cancelAnimationFrame(rafId);

    function frame(now) {
      if (stopped || !canvas.isConnected) {
        spinning = false;
        rafId = null;
        return;
      }
      const p = Math.min(1, (now - t0) / duration);
      // Cubic ease-out
      const ease = 1 - Math.pow(1 - p, 3);
      angle = startAngle + (endAngle - startAngle) * ease;
      draw();
      if (p < 1) {
        rafId = requestAnimationFrame(frame);
      } else {
        spinning = false;
        rafId = null;
        angle = endAngle;
        draw();
        onDone?.(spin, sl);
      }
    }
    rafId = requestAnimationFrame(frame);
  }

  function stop() {
    stopped = true;
    spinning = false;
    cancelAnimationFrame(rafId);
    rafId = null;
  }

  draw();
  return { setSlices, spinTo, draw, stop };
}

registerTool('overlay-live', {
  title: 'Overlay Live',
  group: 'LIVE',
  mount(el) {
    ensureStyles();
    document.body.classList.add('obs-mode');
    startBridge({ loyalty: false });

    const disposers = [() => document.body.classList.remove('obs-mode')];
    let disposed = false;

    const params = parseOverlayOptions(hashQuery());
    const isVertical = params.layout === 'vertical';
    const DESIGN_W = isVertical ? 1080 : 1920;
    const DESIGN_H = isVertical ? 1920 : 1080;
    const show = (name) => params.widgets === null || params.widgets.includes(name);
    const game = params.game;

    let brand = getBrand();
    let goals = { diamonds: readGoalFallback(), followers: 50, likes: 10000 };
    let gamesCfg = readGamesLocal();
    let moderation = { blockedUsers: [], blockedWords: [], blockLinks: false, featuredAutoHideSec: 12 };
    let lastGiveawayWinnerTs = 0;

    // -- Stage -------------------------------------------------------------
    const stage = document.createElement('div');
    stage.className = 'obs-stage';
    stage.style.width = DESIGN_W + 'px';
    stage.style.height = DESIGN_H + 'px';
    if (params.theme === 'light') stage.classList.add('obs-light');
    if (isVertical) stage.classList.add('obs-vertical');

    const fit = () => {
      const s = Math.min(window.innerWidth / DESIGN_W, window.innerHeight / DESIGN_H);
      stage.style.transform = 'translate(-50%, -50%) scale(' + s + ')';
    };
    fit();
    const onResize = () => {
      if (disposed || !stage.isConnected) return;
      fit();
    };
    window.addEventListener('resize', onResize);
    disposers.push(() => window.removeEventListener('resize', onResize));

    // FX canvas for confetti bursts
    const fxCanvas = document.createElement('canvas');
    fxCanvas.className = 'obs-fx-canvas';
    const confetti = makeConfetti(fxCanvas, DESIGN_W, DESIGN_H);
    disposers.push(() => confetti.stop());
    stage.appendChild(fxCanvas);

    // On-stream Rule Alert Card (with rich media GIF/video support)
    const alertCard = document.createElement('div');
    alertCard.className = 'obs-alert-card';
    const alertMedia = document.createElement('div');
    alertMedia.className = 'obs-alert-media';
    const alertKicker = document.createElement('div');
    alertKicker.className = 'obs-alert-kicker';
    const alertMain = document.createElement('div');
    alertMain.className = 'obs-alert-main';
    alertCard.append(alertMedia, alertKicker, alertMain);
    stage.appendChild(alertCard);

    let alertHideTimer = null;
    let alertMediaTimer = null;
    disposers.push(() => {
      clearTimeout(alertHideTimer);
      clearTimeout(alertMediaTimer);
    });
    function showStreamAlert(a) {
      if (!a || (!a.text && !a.mediaUrl)) return;
      const accent = brand.accent || '#e63946';
      alertCard.style.setProperty('--obs-accent', accent);
      alertKicker.style.color = accent;
      alertKicker.textContent = a.gift ? a.gift.toUpperCase() + (a.diamonds ? ' · ' + a.diamonds + ' 💎' : '') : 'LIVE ALERT';
      alertMain.textContent = a.text || '';

      alertMedia.replaceChildren();
      if (a.mediaUrl && typeof a.mediaUrl === 'string' && a.mediaUrl.startsWith('/media/')) {
        if (a.mediaType === 'video') {
          const vid = document.createElement('video');
          vid.src = a.mediaUrl;
          vid.autoplay = true;
          vid.muted = true;
          vid.playsInline = true;
          vid.loop = true;
          alertMedia.appendChild(vid);
        } else {
          const img = document.createElement('img');
          img.src = a.mediaUrl;
          img.alt = '';
          alertMedia.appendChild(img);
        }
        alertMedia.style.display = 'block';
      } else {
        alertMedia.style.display = 'none';
      }

      alertCard.classList.add('show');
      if (a.confetti) confetti.burst(accent);
      clearTimeout(alertHideTimer);
      clearTimeout(alertMediaTimer);
      alertHideTimer = setTimeout(() => {
        alertCard.classList.remove('show');
        alertMediaTimer = setTimeout(() => { alertMedia.replaceChildren(); alertMedia.style.display = 'none'; }, 300);
      }, Math.max(1, Number(a.seconds) || 4) * 1000);
    }

    // Live Poll Overlay (available in standard widget mode)
    const pollCard = document.createElement('div');
    pollCard.className = 'obs-poll';
    stage.appendChild(pollCard);

    function updateVerticalStack() {
      if (!isVertical) return;
      const pollVisible = pollCard.style.display !== 'none';
      const featuredVisible = featuredBox.style.display !== 'none';
      if (pollVisible && featuredVisible) {
        const featuredH = featuredBox.offsetHeight || 160;
        pollCard.style.bottom = Math.max(920, 670 + featuredH + 24) + 'px';
      } else if (pollVisible) {
        pollCard.style.bottom = '670px';
      } else {
        pollCard.style.bottom = '';
      }
    }

    function renderPollOverlay(poll) {
      if (game || !poll || !poll.question || (!poll.active && !(poll.total > 0))) {
        pollCard.style.display = 'none';
        updateVerticalStack();
        return;
      }
      pollCard.style.setProperty('--obs-accent', brand.accent || '#e63946');
      pollCard.replaceChildren();
      const k = document.createElement('div');
      k.className = 'obs-w-label';
      k.style.fontSize = '14px';
      k.textContent = poll.active ? 'LIVE POLL · TYPE !vote 1–' + (poll.options?.length || 2) : 'POLL RESULTS';
      const q = document.createElement('div');
      q.className = 'obs-poll-q';
      q.textContent = poll.question;
      pollCard.append(k, q);
      (poll.options || []).forEach((opt, i) => {
        const wrap = document.createElement('div');
        wrap.className = 'obs-poll-opt';
        const hd = document.createElement('div');
        hd.className = 'obs-poll-opt-head';
        const lbl = document.createElement('span');
        lbl.textContent = `${i + 1}. ${opt.label}`;
        const pct = document.createElement('span');
        pct.textContent = `${opt.pct || 0}%`;
        hd.append(lbl, pct);
        const bar = document.createElement('div');
        bar.className = 'obs-poll-bar';
        const bf = document.createElement('div');
        bf.className = 'obs-poll-bar-fill';
        bf.style.width = (opt.pct || 0) + '%';
        bar.appendChild(bf);
        wrap.append(hd, bar);
        pollCard.appendChild(wrap);
      });
      const foot = document.createElement('div');
      foot.className = 'obs-poll-foot';
      foot.textContent = `${poll.total || 0} total vote${poll.total === 1 ? '' : 's'}`;
      pollCard.appendChild(foot);
      pollCard.style.display = 'block';
      updateVerticalStack();
    }

    // Giveaway Overlay
    const giveawayCard = document.createElement('div');
    giveawayCard.className = 'obs-giveaway';
    stage.appendChild(giveawayCard);

    function renderGiveawayOverlay(g) {
      if (game || !g || (!g.active && !g.winner)) {
        giveawayCard.style.display = 'none';
        return;
      }
      giveawayCard.replaceChildren();
      const kicker = document.createElement('div');
      kicker.className = 'obs-giveaway-kicker';
      const main = document.createElement('div');
      main.className = 'obs-giveaway-main';
      if (g.winner && g.winner.user) {
        kicker.textContent = '🎉 GIVEAWAY WINNER';
        main.textContent = '@' + g.winner.user;
        if (g.winner.ts && g.winner.ts !== lastGiveawayWinnerTs) {
          lastGiveawayWinnerTs = g.winner.ts;
          confetti.burst(brand.accent || '#f5b942');
        }
      } else {
        kicker.textContent = `GIVEAWAY OPEN · ${g.entrantsCount || 0} ENTERED`;
        main.textContent = `Type ${g.keyword || '!enter'} in chat`;
      }
      giveawayCard.append(kicker, main);
      giveawayCard.style.display = 'block';
    }

    // Optional TikTok Safe-Zone guide (?safezone=1)
    if (params.safezone && isVertical) {
      const szTop = document.createElement('div');
      szTop.className = 'obs-sz obs-sz-top';
      szTop.textContent = 'TikTok Top Bar (Unsafe)';
      const szBot = document.createElement('div');
      szBot.className = 'obs-sz obs-sz-bottom';
      szBot.textContent = 'TikTok Chat & Gift Bar (Unsafe)';
      const szRight = document.createElement('div');
      szRight.className = 'obs-sz obs-sz-right';
      szRight.textContent = 'TikTok Buttons';
      stage.append(szTop, szBot, szRight);
    }

    // -- Corner widgets & Live Chat Box (when not in game mode) ------------
    const likesBox = document.createElement('div');
    likesBox.className = 'obs-corner obs-likes';
    const likesText = document.createElement('div');
    likesText.className = 'obs-likes-text';
    likesText.textContent = 'LIKES 0';
    likesBox.appendChild(likesText);

    const followBox = document.createElement('div');
    followBox.className = 'obs-corner obs-follow';
    const followLabel = document.createElement('div');
    followLabel.className = 'obs-w-label';
    followLabel.textContent = 'LATEST FOLLOWER';
    const followName = document.createElement('div');
    followName.className = 'obs-w-value obs-follow-name';
    followName.textContent = 'waiting...';
    followBox.append(followLabel, followName);

    const chatBox = document.createElement('div');
    chatBox.className = 'obs-chat theme-' + (params.chatTheme || 'cards');

    const giftBox = document.createElement('div');
    giftBox.className = 'obs-corner obs-gift';
    const giftText = document.createElement('div');
    giftText.className = 'obs-gift-text';
    giftText.style.opacity = '0';
    giftBox.appendChild(giftText);

    let diamonds = 0;
    let followersCount = 0;
    let likesSum = 0;
    const goalBox = document.createElement('div');
    goalBox.className = 'obs-goal';
    const goalText = document.createElement('div');
    goalText.className = 'obs-goal-text';
    const goalTrack = document.createElement('div');
    goalTrack.className = 'obs-goal-track';
    const goalFill = document.createElement('div');
    goalFill.className = 'obs-goal-fill';
    goalTrack.appendChild(goalFill);
    const subGoalsEl = document.createElement('div');
    subGoalsEl.className = 'obs-subgoals';
    goalBox.append(goalText, goalTrack, subGoalsEl);

    const featuredBox = document.createElement('div');
    featuredBox.className = 'obs-corner obs-featured';
    featuredBox.style.display = 'none';
    const featuredLabel = document.createElement('div');
    featuredLabel.className = 'obs-w-label';
    featuredLabel.textContent = 'FEATURED COMMENT';
    const featuredUser = document.createElement('div');
    featuredUser.className = 'obs-featured-user';
    const featuredTextEl = document.createElement('div');
    featuredTextEl.className = 'obs-featured-text';
    featuredBox.append(featuredLabel, featuredUser, featuredTextEl);

    function renderGoal() {
      const pct = Math.min(100, (diamonds / Math.max(1, goals.diamonds)) * 100);
      goalText.textContent = 'GOAL ' + diamonds.toLocaleString() + ' / ' + goals.diamonds.toLocaleString() + ' diamonds';
      goalFill.style.width = pct + '%';
      subGoalsEl.textContent =
        `FOLLOWERS ${followersCount.toLocaleString()} / ${goals.followers.toLocaleString()}   ·   ` +
        `LIKES ${likesSum.toLocaleString()} / ${goals.likes.toLocaleString()}`;
    }

    let lastFeaturedKey = '';
    function renderFeatured(item) {
      if (!item || !item.text) {
        lastFeaturedKey = '';
        featuredBox.style.display = 'none';
        updateVerticalStack();
        return;
      }
      const key = JSON.stringify([item.platform || '', item.user || '', item.text || '', item.ts || 0]);
      if (key === lastFeaturedKey && featuredBox.style.display !== 'none') return;
      lastFeaturedKey = key;
      featuredUser.replaceChildren();
      const pb = makePlatformBadge(item.platform, 'obs-plat-badge');
      if (pb) featuredUser.appendChild(pb);
      featuredUser.appendChild(document.createTextNode(item.user || ''));
      featuredTextEl.textContent = String(item.text).slice(0, 300);
      featuredBox.style.display = '';
      featuredBox.classList.remove('obs-featured-in');
      void featuredBox.offsetWidth;
      featuredBox.classList.add('obs-featured-in');
      updateVerticalStack();
    }

    function retriggerGiftFade() {
      giftText.style.opacity = '1';
      giftText.classList.remove('obs-gift-in');
      void giftText.offsetWidth;
      giftText.classList.add('obs-gift-in');
    }

    function pushChatMessage(ev) {
      if (!checkModeration(ev, moderation).allowed) return;
      const row = document.createElement('div');
      row.className = 'obs-chat-row';
      const pb = makePlatformBadge(ev.platform, 'obs-plat-badge');
      if (pb) row.appendChild(pb);
      const u = document.createElement('span');
      u.className = 'obs-chat-user';
      u.style.color = ev.color || brand.accent || '#e63946';
      u.textContent = (ev.user || 'viewer') + ':';
      const t = document.createElement('span');
      t.textContent = String(ev.text || '').slice(0, 220);
      row.append(u, t);
      chatBox.appendChild(row);
      const maxMsgs = Math.max(1, Math.min(60, Number(params.max) || 20));
      while (chatBox.children.length > maxMsgs) chatBox.removeChild(chatBox.firstChild);
    }

    const applyBrandColors = () => {
      const accent = brand.accent || '#e63946';
      const txt = brand.textColor || '#ffffff';
      for (const box of [likesBox, followBox, giftBox, goalBox, featuredBox]) {
        box.style.color = txt;
      }
      stage.style.setProperty('--obs-accent', accent);
      goalFill.style.background = accent;
      featuredBox.style.borderColor = accent;
      giftText.style.borderColor = accent;
    };

    if (!game) {
      if (show('likes')) stage.appendChild(likesBox);
      if (show('follow')) stage.appendChild(followBox);
      if (show('chat')) stage.appendChild(chatBox);
      if (show('gift')) stage.appendChild(giftBox);
      if (show('goal')) stage.appendChild(goalBox);
      if (show('featured')) stage.appendChild(featuredBox);
    }
    el.appendChild(stage);
    applyBrandColors();
    renderGoal();

    // -- Game or Widget wiring ---------------------------------------------
    let onStateUpdate;

    if (game === 'likerace') {
      let currentGoal = gamesCfg.likeGoal;
      let race = makeLikeRace({ goal: currentGoal });
      if (!gameSounds) gameSounds = makeSounds();

      const raceBox = document.createElement('div');
      raceBox.className = 'obs-race';
      const raceLabel = document.createElement('div');
      raceLabel.className = 'obs-w-label';
      raceLabel.textContent = 'LIKE RACE';
      const raceTotal = document.createElement('div');
      raceTotal.className = 'obs-race-total';
      const raceTrack = document.createElement('div');
      raceTrack.className = 'obs-goal-track obs-race-track';
      const raceFill = document.createElement('div');
      raceFill.className = 'obs-goal-fill';
      raceTrack.appendChild(raceFill);
      raceBox.append(raceLabel, raceTotal, raceTrack);

      const flash = document.createElement('div');
      flash.className = 'obs-milestone';
      stage.append(flash, raceBox);

      function paintRaceTheme() {
        raceBox.style.color = brand.textColor || '#ffffff';
        raceFill.style.background = brand.accent || '#e63946';
        flash.style.color = brand.accent || '#e63946';
      }
      function renderRace() {
        const p = race.progress();
        raceTotal.textContent = Math.round(p * currentGoal).toLocaleString() + ' / ' + currentGoal.toLocaleString() + ' likes';
        raceFill.style.width = p * 100 + '%';
      }
      function flashMilestone(text) {
        flash.textContent = text;
        flash.classList.remove('obs-milestone-in');
        void flash.offsetWidth;
        flash.classList.add('obs-milestone-in');
      }

      paintRaceTheme();
      renderRace();

      onStateUpdate = () => {
        paintRaceTheme();
        if (gamesCfg.likeGoal !== currentGoal) {
          currentGoal = gamesCfg.likeGoal;
          race = makeLikeRace({ goal: currentGoal });
          renderRace();
        }
      };

      disposers.push(onEvent((ev) => {
        if (disposed || !stage.isConnected) return;
        if (ev.type !== 'like') return;
        const m = race.onLike(Number(ev.count) || 0);
        renderRace();
        if (m === null) return;
        if (race.done()) {
          flashMilestone('RACE COMPLETE!');
          confetti.burst(brand.accent);
          gameSounds.play('airhorn', 1, { mode: 'interrupt' });
        } else {
          flashMilestone(Math.round(m * 100) + '% THERE!');
          gameSounds.play('chime', 1, { mode: 'queue' });
        }
      }));
    } else if (game === 'giftdrop') {
      let boardN = gamesCfg.board;
      const drop = makeGiftDrop({ board: boardN });

      const physCanvas = document.createElement('canvas');
      physCanvas.className = 'obs-physics-canvas';
      const physics = makeGiftDropPhysics(physCanvas, DESIGN_W, DESIGN_H, {
        isLight: params.theme === 'light',
        getAccent: () => brand.accent || '#e63946',
      });
      disposers.push(() => physics.stop());
      stage.appendChild(physCanvas);

      const boardBox = document.createElement('div');
      boardBox.className = 'obs-board';
      const boardTitle = document.createElement('div');
      boardTitle.className = 'obs-w-label';
      boardTitle.textContent = 'TOP GIFTERS';
      const boardList = document.createElement('div');
      boardList.className = 'obs-board-list';
      boardBox.append(boardTitle, boardList);
      stage.appendChild(boardBox);

      const BOARD_PAGE_SIZE = 10;
      let boardPage = 0;
      let boardPageTimer = null;
      disposers.push(() => { clearInterval(boardPageTimer); boardPageTimer = null; });

      function paintDropTheme() {
        boardBox.style.color = brand.textColor || '#ffffff';
        boardBox.style.borderColor = brand.accent || '#e63946';
      }
      function renderBoard() {
        boardList.replaceChildren();
        const rows = drop.top(boardN);
        const totalPages = Math.max(1, Math.ceil(rows.length / BOARD_PAGE_SIZE));
        if (boardPage >= totalPages) boardPage = 0;
        boardTitle.textContent = totalPages > 1
          ? `TOP GIFTERS · ${boardPage + 1}/${totalPages}`
          : 'TOP GIFTERS';

        if (totalPages > 1 && !boardPageTimer) {
          boardPageTimer = setInterval(() => {
            if (disposed || !stage.isConnected) {
              clearInterval(boardPageTimer);
              boardPageTimer = null;
              return;
            }
            const curTotal = Math.max(1, Math.ceil(drop.top(boardN).length / BOARD_PAGE_SIZE));
            boardPage = (boardPage + 1) % curTotal;
            renderBoard();
          }, 5000);
        } else if (totalPages <= 1 && boardPageTimer) {
          clearInterval(boardPageTimer);
          boardPageTimer = null;
        }

        if (rows.length === 0) {
          const empty = document.createElement('div');
          empty.className = 'obs-board-empty';
          empty.textContent = 'Waiting for gifts...';
          boardList.appendChild(empty);
          return;
        }
        const medals = ['🥇', '🥈', '🥉'];
        const start = boardPage * BOARD_PAGE_SIZE;
        const slice = rows.slice(start, start + BOARD_PAGE_SIZE);
        slice.forEach((r, idx) => {
          const globalIdx = start + idx;
          const row = document.createElement('div');
          row.className = 'obs-board-row';
          const rank = document.createElement('span');
          rank.className = 'obs-board-rank';
          rank.textContent = medals[globalIdx] || String(globalIdx + 1);
          const user = document.createElement('span');
          user.className = 'obs-board-user';
          user.textContent = r.user;
          const coins = document.createElement('span');
          coins.className = 'obs-board-coins';
          coins.textContent = Number(r.coins || 0).toLocaleString();
          row.append(rank, user, coins);
          boardList.appendChild(row);
        });
      }

      paintDropTheme();
      renderBoard();

      onStateUpdate = () => {
        paintDropTheme();
        if (gamesCfg.board !== boardN) {
          boardN = gamesCfg.board;
          renderBoard();
        }
      };

      disposers.push(onEvent((ev) => {
        if (disposed || !stage.isConnected) return;
        if (ev.type !== 'gift') return;
        drop.onGift({ user: ev.user, gift: ev.gift, diamonds: ev.diamonds, count: ev.count });
        for (const d of drop.drops()) {
          physics.spawn(d);
          if ((Number(d.coins) || 0) >= 100) {
            confetti.burst(brand.accent);
            stage.classList.remove('obs-shaking');
            void stage.offsetWidth;
            stage.classList.add('obs-shaking');
          }
        }
        renderBoard();
      }));
    } else if (game === 'wheel') {
      const wrap = document.createElement('div');
      wrap.className = 'obs-wheel-wrap';
      const wCanvas = document.createElement('canvas');
      wCanvas.className = 'obs-wheel-canvas';
      const resultBanner = document.createElement('div');
      resultBanner.className = 'obs-wheel-result';
      resultBanner.textContent = 'SPIN WHEEL READY';
      wrap.append(wCanvas, resultBanner);
      stage.appendChild(wrap);

      let lastSpinId = null;
      const wheel = makeSpinWheelRenderer(wCanvas, isVertical ? 760 : 720, {
        onDone(spin, sl) {
          resultBanner.textContent = `🎉 ${(sl && sl.label) || spin.label} (via ${spin.by || 'Host'})`;
          confetti.burst((sl && sl.color) || brand.accent);
        },
      });
      disposers.push(() => wheel.stop());

      onStateUpdate = (st) => {
        resultBanner.style.borderColor = brand.accent || '#e63946';
        if (st.wheel && Array.isArray(st.wheel.slices)) {
          wheel.setSlices(st.wheel.slices);
        }
      };

      disposers.push(busOn('bridge-wheel-spin', (spin) => {
        if (disposed || !stage.isConnected) return;
        if (!spin || spin.id === lastSpinId) return;
        lastSpinId = spin.id;
        resultBanner.textContent = `Spinning for ${spin.by || 'Host'}...`;
        wheel.spinTo(spin);
      }));
    } else if (game === 'timer') {
      let timerState = { running: false, remainingSec: 1800, endsAt: null, label: 'SUBATHON TIMER', secPerFollow: 30, secPerSub: 300, secPerDiamond: 1, lastBump: null };
      let lastBumpId = null;

      const card = document.createElement('div');
      card.className = 'obs-timer-card';
      const bumpEl = document.createElement('div');
      bumpEl.className = 'obs-timer-bump';
      const kicker = document.createElement('div');
      kicker.className = 'obs-timer-kicker';
      const clock = document.createElement('div');
      clock.className = 'obs-timer-clock';
      const rates = document.createElement('div');
      rates.className = 'obs-timer-rates';
      card.append(bumpEl, kicker, clock, rates);
      stage.appendChild(card);

      function renderClock() {
        const rem = timerState.running && timerState.endsAt
          ? Math.max(0, Math.ceil((timerState.endsAt - Date.now()) / 1000))
          : Math.max(0, Math.floor(timerState.remainingSec || 0));
        kicker.textContent = (timerState.label || 'SUBATHON TIMER') + (timerState.running ? ' · LIVE' : ' · PAUSED');
        clock.textContent = formatClock(rem);
        rates.textContent = `Follow +${timerState.secPerFollow}s  ·  Sub +${timerState.secPerSub}s  ·  Diamond +${timerState.secPerDiamond}s`;
        card.style.borderColor = brand.accent || '#e63946';
      }

      const tickId = setInterval(() => {
        if (disposed || !stage.isConnected) { clearInterval(tickId); return; }
        renderClock();
      }, 250);
      disposers.push(() => clearInterval(tickId));

      onStateUpdate = (st) => {
        if (st.timer) {
          timerState = { ...timerState, ...st.timer };
          if (timerState.lastBump && timerState.lastBump.id && timerState.lastBump.id !== lastBumpId) {
            lastBumpId = timerState.lastBump.id;
            const sec = Number(timerState.lastBump.sec) || 0;
            bumpEl.textContent = `${sec > 0 ? '+' : ''}${sec}s · ${timerState.lastBump.reason || ''}`;
            bumpEl.classList.remove('obs-bump-in');
            void bumpEl.offsetWidth;
            bumpEl.classList.add('obs-bump-in');
          }
        }
        renderClock();
      };
      renderClock();
    } else {
      onStateUpdate = (st) => {
        applyBrandColors();
        renderGoal();
        renderPollOverlay(st.poll);
        renderGiveawayOverlay(st.giveaway);
      };

      disposers.push(busOn('session-hydrate', (sess) => {
        if (disposed || !stage.isConnected || !sess || typeof sess !== 'object') return;
        if (sess.stats && typeof sess.stats === 'object') {
          diamonds = Math.max(0, Number(sess.stats.diamonds) || 0);
          followersCount = Math.max(0, Number(sess.stats.follows) || 0);
          likesSum = Math.max(0, Number(sess.stats.likes) || 0);
          likesText.textContent = 'LIKES ' + likesSum.toLocaleString();
          renderGoal();
        }
        followName.textContent = sess.latestFollower ? String(sess.latestFollower) : 'waiting...';
        const recent = Array.isArray(sess.recentEvents) ? sess.recentEvents : [];
        if (show('chat')) {
          chatBox.replaceChildren();
          for (const ev of recent) {
            if (ev && ev.type === 'comment') pushChatMessage(ev);
          }
        }
        if (diamonds === 0 && !recent.some((e) => e && e.type === 'gift')) {
          giftText.textContent = '';
          giftText.style.opacity = '0';
        }
      }));

      disposers.push(onEvent((ev) => {
        if (disposed || !stage.isConnected) return;
        if (ev.type === 'gift') {
          const d = Number(ev.diamonds) || 0;
          diamonds += d;
          renderGoal();
          giftText.textContent = ev.user + ' sent ' + ev.gift + ' x' + (ev.count || 1);
          retriggerGiftFade();
          if (d >= 100) confetti.burst(brand.accent);
        } else if (ev.type === 'like') {
          likesSum += Number(ev.count) || 0;
          likesText.textContent = 'LIKES ' + likesSum.toLocaleString();
          renderGoal();
        } else if (ev.type === 'follow') {
          followersCount += 1;
          followName.textContent = ev.user || 'someone';
          renderGoal();
        } else if (ev.type === 'comment') {
          if (show('chat')) pushChatMessage(ev);
        }
      }));
    }

    // -- Live bridge sync subscriptions ------------------------------------
    function ingestState(st) {
      if (!st || typeof st !== 'object') return;
      if (st.brand) brand = applyRemoteBrand(st.brand);
      if (st.goals && typeof st.goals === 'object') {
        goals = { ...goals, ...st.goals };
      } else if (st.goal && Number.isFinite(Number(st.goal.target)) && Number(st.goal.target) > 0) {
        goals.diamonds = Math.floor(Number(st.goal.target));
      }
      if (st.moderation && typeof st.moderation === 'object') {
        moderation = { ...moderation, ...st.moderation };
      }
      if (st.games && typeof st.games === 'object') {
        const g = Number(st.games.likeGoal);
        const b = Number(st.games.board);
        gamesCfg = {
          likeGoal: Number.isFinite(g) && g > 0 ? Math.floor(g) : gamesCfg.likeGoal,
          board: Number.isFinite(b) && b > 0 ? Math.min(GAME_BOARD_MAX, Math.floor(b)) : gamesCfg.board,
        };
      }
      if ('featured' in st) renderFeatured(st.featured);
      onStateUpdate(st);
    }

    disposers.push(busOn('bridge-state', (st) => {
      if (disposed || !stage.isConnected) return;
      ingestState(st);
    }));
    disposers.push(busOn('bridge-featured', (item) => {
      if (disposed || !stage.isConnected) return;
      renderFeatured(item);
    }));
    disposers.push(busOn('bridge-alert', (a) => {
      if (disposed || !stage.isConnected) return;
      showStreamAlert(a);
    }));

    if (location.protocol === 'http:' || location.protocol === 'https:') {
      fetch('/state')
        .then((r) => (r.ok ? r.json() : null))
        .then((st) => { if (st && !disposed && stage.isConnected) ingestState(st); })
        .catch(() => {});
    }

    return () => {
      if (disposed) return;
      disposed = true;
      for (const fn of disposers.splice(0)) fn();
    };
  },
});
