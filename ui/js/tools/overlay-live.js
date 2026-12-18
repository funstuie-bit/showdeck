// BACKSTAGE — OBS overlay route (#/overlay-live).
//
// Transparent browser source for OBS Studio (1920x1080 horizontal OR 1080x1920
// vertical for TikTok LIVE via ?layout=vertical).
//
// Features:
// - Live state sync from bridge (/state + WS push): brand colors, goal target,
//   game settings & featured comment update instantaneously without refresh.
// - On-stream rule alerts (via WS bridge-alert) with animated card + confetti.
// - Like Race mini-game with milestone flashes + audio.
// - Gift Drop mini-game with 60fps 2D gravity/bounce/collision physics + shake.
// - Optional TikTok safe-zone overlay guide (?safezone=1) for alignment.

import { registerTool } from '../main.js';
import { get as getBrand, applyRemote as applyRemoteBrand } from '../store/brand.js';
import { on as busOn } from '../core/bus.js';
import { startBridge, onEvent } from '../live/ws.js';
import { makeSounds } from '../live/sounds.js';
import { parseOverlayOptions } from '../core/widget-url.js';
import { makeLikeRace, makeGiftDrop } from '../core/games-core.js';

const GOAL_KEY = 'backstage.goal';
const GOAL_DEFAULT = 5000;
const GAMES_KEY = 'backstage.games';
const GAME_GOAL_DEFAULT = 1000;
const GAME_BOARD_DEFAULT = 10;
const GAME_BOARD_MAX = 60;

let chromeCleanupWired = false;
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
  pointer-events: none; z-index: 25;
}
.obs-physics-canvas {
  position: absolute; inset: 0; width: 100%; height: 100%;
  pointer-events: none; z-index: 12;
}

.obs-corner {
  position: absolute; text-align: center;
  text-shadow: 0 2px 14px rgba(0, 0, 0, 0.72);
  z-index: 10;
}
.obs-likes { left: 48px; top: 44px; text-align: left; }
.obs-follow { right: 48px; top: 44px; text-align: right; }
.obs-gift { left: 48px; bottom: 132px; text-align: left; }
.obs-goal { position: absolute; left: 48px; right: 48px; bottom: 44px; z-index: 10; }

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
  height: 28px; border-radius: 999px; overflow: hidden;
  background: rgba(10, 12, 16, 0.55);
  border: 2px solid rgba(255, 255, 255, 0.28);
}
.obs-goal-fill {
  height: 100%; width: 0%; border-radius: 999px;
  transition: width 0.4s cubic-bezier(0.22, 1, 0.36, 1);
}

@keyframes obs-ticker-in {
  from { opacity: 0; transform: translateY(18px) scale(0.95); }
  to   { opacity: 1; transform: none; }
}
.obs-gift-in { animation: obs-ticker-in 0.4s cubic-bezier(0.22, 1, 0.36, 1) both; }

/* Featured comment card */
.obs-featured {
  left: 50%; bottom: 138px; transform: translateX(-50%);
  max-width: 52%; text-align: center;
  padding: 16px 28px; border-radius: 18px;
  background: rgba(12, 13, 18, 0.82);
  border: 2px solid rgba(255, 255, 255, 0.22);
  box-shadow: 0 14px 40px rgba(0, 0, 0, 0.48);
  backdrop-filter: blur(10px);
}
.obs-featured-user { font-size: 22px; font-weight: 800; letter-spacing: 0.04em; opacity: 0.92; margin-bottom: 4px; }
.obs-featured-text { font-size: 32px; font-weight: 800; line-height: 1.25; }

/* On-stream Rule Alert Card */
.obs-alert-card {
  position: absolute; left: 50%; top: 24%; transform: translate(-50%, -50%) scale(0.85);
  z-index: 30; max-width: 78%; min-width: 420px; text-align: center;
  padding: 26px 40px; border-radius: 22px;
  background: rgba(12, 13, 18, 0.88);
  border: 3px solid var(--obs-accent, #e63946);
  box-shadow: 0 22px 70px rgba(0, 0, 0, 0.65), 0 0 40px rgba(230, 57, 70, 0.35);
  opacity: 0; pointer-events: none;
  transition: opacity 0.28s ease, transform 0.32s cubic-bezier(0.22, 1, 0.36, 1);
}
.obs-alert-card.show {
  opacity: 1; transform: translate(-50%, -50%) scale(1);
}
.obs-alert-kicker {
  font-family: var(--font-mono); font-size: 19px; font-weight: 700; letter-spacing: 0.22em;
  text-transform: uppercase; margin-bottom: 8px;
}
.obs-alert-main {
  font-family: var(--font-display); font-size: 54px; font-weight: 700; line-height: 1.12; color: #fff;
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
  position: absolute; left: 50%; top: 36%;
  transform: translate(-50%, -50%);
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
  padding: 16px 20px; border-radius: 16px;
  background: rgba(12, 13, 18, 0.72);
  border: 2px solid rgba(255, 255, 255, 0.18);
  backdrop-filter: blur(8px);
  text-align: left; z-index: 15;
}
.obs-board-list { margin-top: 10px; display: flex; flex-direction: column; gap: 6px; }
.obs-board-row {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  font-size: 28px; font-weight: 800; line-height: 1.3;
}
.obs-board-rank {
  display: inline-block; width: 34px; text-align: center; font-size: 22px;
  opacity: 0.85;
}
.obs-board-user { flex: 1; font-family: var(--font-display); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.obs-board-coins { font-family: var(--font-mono); font-variant-numeric: tabular-nums; color: #ffd166; }
.obs-board-empty { font-size: 24px; font-weight: 700; opacity: 0.7; }

/* Screen shake for big gifts */
@keyframes obs-shake {
  0%, 100% { translate: 0 0; }
  20% { translate: -10px 6px; }
  40% { translate: 10px -8px; }
  60% { translate: -8px -4px; }
  80% { translate: 8px 6px; }
}
.obs-shaking { animation: obs-shake 0.36s ease; }

/* Vertical 9:16 (1080x1920) TikTok LIVE layout — avoids native TikTok UI */
.obs-vertical .obs-likes { left: 42px; top: 210px; }
.obs-vertical .obs-follow { right: 42px; top: 210px; }
.obs-vertical .obs-goal { left: 42px; right: 42px; bottom: auto; top: 315px; }
.obs-vertical .obs-gift { left: 42px; right: 150px; bottom: 560px; }
.obs-vertical .obs-featured { left: 42px; right: 150px; bottom: 670px; transform: none; max-width: none; text-align: left; }
.obs-vertical .obs-race { left: 42px; right: 42px; width: auto; transform: none; top: 320px; bottom: auto; }
.obs-vertical .obs-race-total { font-size: 52px; }
.obs-vertical .obs-milestone { font-size: 76px; top: 44%; }
.obs-vertical .obs-board { left: 42px; right: 42px; top: 210px; width: auto; }
.obs-vertical .obs-alert-card { min-width: 0; width: 88%; top: 38%; }
.obs-vertical .obs-alert-main { font-size: 42px; }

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
.obs-light .obs-goal-text { color: #101418 !important; text-shadow: none; }
.obs-light .obs-goal-track { background: rgba(0, 0, 0, 0.12); border-color: rgba(0, 0, 0, 0.25); }
.obs-light .obs-gift-text,
.obs-light .obs-featured,
.obs-light .obs-board {
  background: rgba(255, 255, 255, 0.86);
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

function readGamesFallback() {
  try {
    const raw = JSON.parse(localStorage.getItem(GAMES_KEY) || 'null');
    if (raw && typeof raw === 'object') {
      const g = Number(raw.likeGoal);
      const b = Number(raw.board);
      return {
        likeGoal: Number.isFinite(g) && g > 0 ? Math.floor(g) : GAME_GOAL_DEFAULT,
        board: Number.isFinite(b) && b > 0 ? Math.min(GAME_BOARD_MAX, Math.floor(b)) : GAME_BOARD_DEFAULT,
      };
    }
  } catch { /* ignore */ }
  return { likeGoal: GAME_GOAL_DEFAULT, board: GAME_BOARD_DEFAULT };
}

function currentRoute() {
  return location.hash.replace(/^#\/?/, '').split('?')[0].trim() || 'home';
}

function hashQuery() {
  const h = location.hash;
  const qi = h.indexOf('?');
  return qi >= 0 ? h.slice(qi) : '';
}

function wireChromeCleanup() {
  if (chromeCleanupWired) return;
  chromeCleanupWired = true;
  window.addEventListener('hashchange', () => {
    if (currentRoute() !== 'overlay-live') document.body.classList.remove('obs-mode');
  });
}

// -- Confetti particle burst (zero deps, 60fps, self-stopping when idle) ---

function makeConfetti(canvas, w, h) {
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const particles = [];
  let rafId = null;

  function burst(accent) {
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
    if (particles.length > 0 && canvas.isConnected) {
      rafId = requestAnimationFrame(tick);
    } else {
      rafId = null;
      ctx.clearRect(0, 0, w, h);
    }
  }

  return { burst };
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
  let rafId = null;

  function spawn(drop) {
    const big = (Number(drop.coins) || 0) >= 100;
    const r = big ? 64 : 44 + Math.min(16, Math.floor(Math.log10(Math.max(1, drop.coins)) * 8));
    const margin = r + 30;
    const x = margin + Math.random() * Math.max(40, w - margin * 2);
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
      alpha: 1,
    });
    while (bodies.length > MAX_BODIES) bodies.shift();
    if (!rafId) step();
  }

  function step() {
    ctx.clearRect(0, 0, w, h);
    const accent = getAccent() || '#e63946';

    // Integrate + wall/floor collisions
    for (const b of bodies) {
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

    // Circle-circle stacking & bounce resolution (2 solver passes)
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < bodies.length; i++) {
        for (let j = i + 1; j < bodies.length; j++) {
          const a = bodies[i];
          const b = bodies[j];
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

            const rvx = b.vx - a.vx;
            const rvy = b.vy - a.vy;
            const velAlongNormal = rvx * nx + rvy * ny;
            if (velAlongNormal < 0) {
              const imp = -(1 + BOUNCE) * velAlongNormal * 0.5;
              a.vx -= imp * nx;
              a.vy -= imp * ny;
              b.vx += imp * nx;
              b.vy += imp * ny;
            }
          }
        }
      }
    }

    // Draw gift tokens
    for (const b of bodies) {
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

    if (bodies.length > 0 && canvas.isConnected) {
      rafId = requestAnimationFrame(step);
    } else {
      rafId = null;
    }
  }

  return { spawn };
}

registerTool('overlay-live', {
  title: 'Overlay Live',
  group: 'LIVE',
  mount(el) {
    ensureStyles();
    document.body.classList.add('obs-mode');
    wireChromeCleanup();
    startBridge();

    const params = parseOverlayOptions(hashQuery());
    const isVertical = params.layout === 'vertical';
    const DESIGN_W = isVertical ? 1080 : 1920;
    const DESIGN_H = isVertical ? 1920 : 1080;
    const show = (name) => params.widgets === null || params.widgets.includes(name);
    const game = params.game;

    let brand = getBrand();
    let goalTarget = readGoalFallback();
    let gamesCfg = readGamesFallback();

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
      if (!stage.isConnected) { window.removeEventListener('resize', onResize); return; }
      fit();
    };
    window.addEventListener('resize', onResize);

    // FX canvas for confetti bursts (always present)
    const fxCanvas = document.createElement('canvas');
    fxCanvas.className = 'obs-fx-canvas';
    const confetti = makeConfetti(fxCanvas, DESIGN_W, DESIGN_H);
    stage.appendChild(fxCanvas);

    // On-stream Rule Alert Card (works in both widget & game modes!)
    const alertCard = document.createElement('div');
    alertCard.className = 'obs-alert-card';
    const alertKicker = document.createElement('div');
    alertKicker.className = 'obs-alert-kicker';
    const alertMain = document.createElement('div');
    alertMain.className = 'obs-alert-main';
    alertCard.append(alertKicker, alertMain);
    stage.appendChild(alertCard);

    let alertHideTimer = null;
    function showStreamAlert(a) {
      if (!a || !a.text) return;
      const accent = brand.accent || '#e63946';
      alertCard.style.setProperty('--obs-accent', accent);
      alertKicker.style.color = accent;
      alertKicker.textContent = a.gift ? a.gift.toUpperCase() + (a.diamonds ? ' · ' + a.diamonds + ' 💎' : '') : 'LIVE ALERT';
      alertMain.textContent = a.text;
      alertCard.classList.add('show');
      if (a.confetti) confetti.burst(accent);
      clearTimeout(alertHideTimer);
      alertHideTimer = setTimeout(() => {
        alertCard.classList.remove('show');
      }, Math.max(1, Number(a.seconds) || 4) * 1000);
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

    // -- Corner widgets (when not in game mode) ----------------------------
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

    const giftBox = document.createElement('div');
    giftBox.className = 'obs-corner obs-gift';
    const giftText = document.createElement('div');
    giftText.className = 'obs-gift-text';
    giftText.style.opacity = '0';
    giftBox.appendChild(giftText);

    let diamonds = 0;
    const goalBox = document.createElement('div');
    goalBox.className = 'obs-goal';
    const goalText = document.createElement('div');
    goalText.className = 'obs-goal-text';
    const goalTrack = document.createElement('div');
    goalTrack.className = 'obs-goal-track';
    const goalFill = document.createElement('div');
    goalFill.className = 'obs-goal-fill';
    goalTrack.appendChild(goalFill);
    goalBox.append(goalText, goalTrack);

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
      const pct = Math.min(100, (diamonds / Math.max(1, goalTarget)) * 100);
      goalText.textContent = 'GOAL ' + diamonds.toLocaleString() + ' / ' + goalTarget.toLocaleString() + ' diamonds';
      goalFill.style.width = pct + '%';
    }

    function renderFeatured(item) {
      if (!item || !item.text) {
        featuredBox.style.display = 'none';
        return;
      }
      featuredUser.textContent = item.user || '';
      featuredTextEl.textContent = String(item.text).slice(0, 300);
      featuredBox.style.display = '';
      featuredBox.classList.remove('obs-gift-in');
      void featuredBox.offsetWidth;
      featuredBox.classList.add('obs-gift-in');
    }

    function retriggerGiftFade() {
      giftText.style.opacity = '1';
      giftText.classList.remove('obs-gift-in');
      void giftText.offsetWidth;
      giftText.classList.add('obs-gift-in');
    }

    let applyBrandColors = () => {
      const accent = brand.accent || '#e63946';
      const txt = brand.textColor || '#ffffff';
      for (const box of [likesBox, followBox, giftBox, goalBox, featuredBox]) {
        box.style.color = txt;
      }
      goalFill.style.background = accent;
      featuredBox.style.borderColor = accent;
      giftText.style.borderColor = accent;
    };

    if (!game) {
      if (show('likes')) stage.appendChild(likesBox);
      if (show('follow')) stage.appendChild(followBox);
      if (show('gift')) stage.appendChild(giftBox);
      if (show('goal')) stage.appendChild(goalBox);
      if (show('featured')) stage.appendChild(featuredBox);
    }
    el.appendChild(stage);
    applyBrandColors();
    renderGoal();

    // -- Game or Widget wiring ---------------------------------------------
    let onStateUpdate = () => {};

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
        raceTotal.textContent =
          Math.round(p * currentGoal).toLocaleString() + ' / ' + currentGoal.toLocaleString() + ' likes';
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

      const offRaceEvents = onEvent((ev) => {
        if (!stage.isConnected) { offRaceEvents(); return; }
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
      });
    } else if (game === 'giftdrop') {
      let boardN = gamesCfg.board;
      const drop = makeGiftDrop({ board: boardN });

      const physCanvas = document.createElement('canvas');
      physCanvas.className = 'obs-physics-canvas';
      const physics = makeGiftDropPhysics(physCanvas, DESIGN_W, DESIGN_H, {
        isLight: params.theme === 'light',
        getAccent: () => brand.accent || '#e63946',
      });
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

      function paintDropTheme() {
        boardBox.style.color = brand.textColor || '#ffffff';
        boardBox.style.borderColor = brand.accent || '#e63946';
      }

      function renderBoard() {
        boardList.replaceChildren();
        const rows = drop.top(boardN);
        if (rows.length === 0) {
          const empty = document.createElement('div');
          empty.className = 'obs-board-empty';
          empty.textContent = 'Waiting for gifts...';
          boardList.appendChild(empty);
          return;
        }
        const medals = ['🥇', '🥈', '🥉'];
        rows.forEach((r, idx) => {
          const row = document.createElement('div');
          row.className = 'obs-board-row';
          const rank = document.createElement('span');
          rank.className = 'obs-board-rank';
          rank.textContent = medals[idx] || String(idx + 1);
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
        boardN = gamesCfg.board;
        renderBoard();
      };

      const offDropEvents = onEvent((ev) => {
        if (!stage.isConnected) { offDropEvents(); return; }
        if (ev.type !== 'gift') return;
        drop.onGift({
          user: ev.user,
          gift: ev.gift,
          diamonds: ev.diamonds,
          count: ev.count,
        });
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
      });
    } else {
      let likesSum = 0;
      onStateUpdate = () => {
        applyBrandColors();
        renderGoal();
      };

      const offEvents = onEvent((ev) => {
        if (!stage.isConnected) { offEvents(); return; }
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
        } else if (ev.type === 'follow') {
          followName.textContent = ev.user || 'someone';
        }
      });
    }

    // -- Live bridge sync subscriptions (instant push, zero polling!) -------
    function ingestState(st) {
      if (!st || typeof st !== 'object') return;
      if (st.brand) {
        brand = applyRemoteBrand(st.brand);
      }
      if (st.goal && Number.isFinite(Number(st.goal.target)) && Number(st.goal.target) > 0) {
        goalTarget = Math.floor(Number(st.goal.target));
      }
      if (st.games && typeof st.games === 'object') {
        const g = Number(st.games.likeGoal);
        const b = Number(st.games.board);
        gamesCfg = {
          likeGoal: Number.isFinite(g) && g > 0 ? Math.floor(g) : gamesCfg.likeGoal,
          board: Number.isFinite(b) && b > 0 ? Math.min(GAME_BOARD_MAX, Math.floor(b)) : gamesCfg.board,
        };
      }
      if ('featured' in st) {
        renderFeatured(st.featured);
      }
      onStateUpdate();
    }

    const offState = busOn('bridge-state', (st) => {
      if (!stage.isConnected) { offState(); return; }
      ingestState(st);
    });
    const offFeatured = busOn('bridge-featured', (item) => {
      if (!stage.isConnected) { offFeatured(); return; }
      renderFeatured(item);
    });
    const offAlert = busOn('bridge-alert', (a) => {
      if (!stage.isConnected) { offAlert(); return; }
      showStreamAlert(a);
    });

    // Hydrate once via HTTP in case the WS connects a beat later
    if (location.protocol === 'http:' || location.protocol === 'https:') {
      fetch('/state')
        .then((r) => (r.ok ? r.json() : null))
        .then((st) => { if (st && stage.isConnected) ingestState(st); })
        .catch(() => {});
    }
  },
});
