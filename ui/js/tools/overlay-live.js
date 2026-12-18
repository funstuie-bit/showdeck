// BACKSTAGE — OBS overlay route (#/overlay-live).
//
// No human sees this page: OBS loads it as a 1920x1080 browser source.
// On mount it strips the app chrome (transparent background, sidebar and
// status bar hidden, #panel padding gone), builds a fixed 1920x1080 stage
// centered and scaled to fit the source, and fills four widgets from the
// bridge event stream: goal bar (bottom), latest follower (top-right),
// gift ticker (bottom-left) and likes counter (top-left). Brand accent
// and text color come from the brand store; the goal target comes from
// localStorage, shared with the Live Panel.
//
// ?game= arms a mini-game instead (Phase D): 'likerace' races likes into
// a center-bottom bar with milestone flashes + sounds, 'giftdrop' rains
// gift chips into a bottom zone beside a top-gifters leaderboard. A game
// mode is the show — the corner widgets stay off the stage entirely.

import { registerTool } from '../main.js';
import { get as getBrand } from '../store/brand.js';
import { startBridge, onEvent } from '../live/ws.js';
import { makeSounds } from '../live/sounds.js';
import { parseWidgetUrl } from '../core/widget-url.js';
import { makeLikeRace, makeGiftDrop } from '../core/games-core.js';

const GOAL_KEY = 'backstage.goal';
const GOAL_DEFAULT = 5000;
const GAMES_KEY = 'backstage.games'; // shared with the Games panel (#/games)
const GAME_GOAL_DEFAULT = 1000;
const GAME_BOARD_DEFAULT = 10;
const GAME_BOARD_MAX = 60;
const DROP_CHIP_CAP = 60; // same DOM ceiling as the Live Panel feed
const DESIGN_W = 1920;
const DESIGN_H = 1080;

let chromeCleanupWired = false;

// WebAudio bank for like-race mode, a module-level singleton like the
// sounds/tts instances in live.js (makeSounds() attaches a one-time click
// listener per call, so repeated mounts must reuse one).
let gameSounds = null;

function ensureStyles() {
  if (document.getElementById('overlay-live-css')) return;
  const style = document.createElement('style');
  style.id = 'overlay-live-css';
  style.textContent = `
/* OBS mode: the app shell disappears, only the transparent stage stays. */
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
  width: 1920px; height: 1080px;
  pointer-events: none; z-index: 5;
}
.obs-corner {
  position: absolute; text-align: center;
  text-shadow: 0 2px 14px rgba(0, 0, 0, 0.65);
}
.obs-likes { left: 48px; top: 44px; }
.obs-follow { right: 48px; top: 44px; }
.obs-gift { left: 48px; bottom: 120px; text-align: left; }
.obs-goal { position: absolute; left: 48px; right: 48px; bottom: 44px; }

.obs-w-label {
  font-size: 22px; letter-spacing: 0.18em;
  font-weight: 700; opacity: 0.9;
}
.obs-w-value { font-size: 46px; font-weight: 800; line-height: 1.15; }
.obs-likes-text { font-size: 40px; font-weight: 800; }
.obs-gift-text { font-size: 34px; font-weight: 800; }
.obs-goal-text {
  font-size: 20px; font-weight: 700; letter-spacing: 0.12em;
  margin-bottom: 8px; text-align: center;
}
.obs-goal-track {
  height: 26px; border-radius: 999px; overflow: hidden;
  background: rgba(255, 255, 255, 0.14);
  border: 1px solid rgba(255, 255, 255, 0.28);
}
.obs-goal-fill { height: 100%; width: 0%; border-radius: 999px; transition: width 0.4s ease; }

@keyframes obs-ticker-in {
  from { opacity: 0; transform: translateY(16px); }
  to   { opacity: 1; transform: none; }
}
.obs-gift-in { animation: obs-ticker-in 0.45s ease both; }

.obs-featured {
  left: 50%; bottom: 130px; transform: translateX(-50%);
  max-width: 46%; text-align: center;
}
.obs-featured-user { font-size: 22px; font-weight: 800; opacity: 0.9; }
.obs-featured-text { font-size: 32px; font-weight: 800; line-height: 1.25; }

/* -- game modes (Phase D) ------------------------------------------------ */
/* Like race: the goal bar's visual family, centered and bigger. */
.obs-race {
  position: absolute; left: 50%; bottom: 44px; transform: translateX(-50%);
  width: 860px; text-align: center;
}
.obs-race-total {
  font-size: 64px; font-weight: 800; line-height: 1.2;
  font-variant-numeric: tabular-nums; margin-bottom: 10px;
}
.obs-race-track { height: 30px; } /* thicker than the goal widget's 26px */

/* Milestone flash: big centered text, 2s in-and-out, retriggered by the
   same remove-class / void offsetWidth / add-class pattern the gift
   ticker uses. */
.obs-milestone {
  position: absolute; left: 50%; top: 36%;
  transform: translate(-50%, -50%);
  font-size: 108px; font-weight: 900; letter-spacing: 0.04em;
  white-space: nowrap; opacity: 0; pointer-events: none;
  text-shadow: 0 4px 30px rgba(0, 0, 0, 0.55);
}
@keyframes obs-milestone-flash {
  0%   { opacity: 0; transform: translate(-50%, -42%) scale(0.85); }
  12%  { opacity: 1; transform: translate(-50%, -50%) scale(1); }
  70%  { opacity: 1; transform: translate(-50%, -50%) scale(1); }
  100% { opacity: 0; transform: translate(-50%, -56%) scale(1.04); }
}
.obs-milestone-in { animation: obs-milestone-flash 2s ease both; }

/* Gift drop: chips pile up from the bottom of the drop zone; the zone is
   the bottom 28% of the stage and clips its own overflow. */
.obs-dropzone {
  position: absolute; left: 48px; right: 48px; bottom: 0;
  height: 28%;
  display: flex; flex-wrap: wrap;
  align-content: flex-end; align-items: flex-end; gap: 12px;
  overflow: hidden;
}
.obs-drop-chip {
  flex: none; max-width: 100%;
  padding: 8px 20px; border-radius: 999px;
  font-size: 30px; font-weight: 800;
  background: rgba(10, 12, 16, 0.55);
  border: 1px solid rgba(255, 255, 255, 0.28);
  text-shadow: 0 2px 10px rgba(0, 0, 0, 0.6);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}

/* Gift drop leaderboard, top-right. */
.obs-board {
  position: absolute; right: 48px; top: 44px;
  width: 380px; text-align: right;
}
.obs-board-list { margin-top: 10px; }
.obs-board-row {
  display: flex; justify-content: space-between; gap: 14px;
  font-size: 30px; font-weight: 800; line-height: 1.45;
}
.obs-board-user { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.obs-board-coins { font-variant-numeric: tabular-nums; opacity: 0.95; }
.obs-board-empty { font-size: 26px; font-weight: 700; opacity: 0.7; }

/* Light theme: wins over the brand color because !important beats the
   normal inline style on each widget box. */
.obs-light .obs-corner,
.obs-light .obs-goal { color: #101418 !important; }
.obs-light .obs-corner { text-shadow: 0 2px 14px rgba(255, 255, 255, 0.6); }
.obs-light .obs-goal .obs-goal-text { color: #101418 !important; }
.obs-light .obs-goal-track {
  background: rgba(0, 0, 0, 0.10);
  border-color: rgba(0, 0, 0, 0.25);
}
.obs-light .obs-race,
.obs-light .obs-board,
.obs-light .obs-dropzone { color: #101418 !important; }
.obs-light .obs-milestone {
  color: #101418 !important;
  text-shadow: 0 2px 14px rgba(255, 255, 255, 0.6);
}
.obs-light .obs-drop-chip {
  background: rgba(255, 255, 255, 0.72);
  border-color: rgba(0, 0, 0, 0.25);
  text-shadow: none;
}
`;
  document.head.appendChild(style);
}

function readGoal() {
  const n = Number(localStorage.getItem(GOAL_KEY));
  return Number.isFinite(n) && n > 0 ? n : GOAL_DEFAULT;
}

// Game config, shared with the Games panel (#/games): JSON
// {game, likeGoal, board}. OBS's embedded browser is a separate profile,
// so a missing or junk key just means the defaults — the panel documents
// exactly that fallback; nothing here ever throws.
function readGamesConfig() {
  try {
    const raw = JSON.parse(localStorage.getItem(GAMES_KEY) || 'null');
    if (raw && typeof raw === 'object') {
      const goal = Number(raw.likeGoal);
      const board = Number(raw.board);
      return {
        likeGoal:
          Number.isFinite(goal) && goal > 0 ? Math.floor(goal) : GAME_GOAL_DEFAULT,
        board:
          Number.isFinite(board) && board > 0
            ? Math.min(GAME_BOARD_MAX, Math.floor(board))
            : GAME_BOARD_DEFAULT,
      };
    }
  } catch {
    // junk in storage — defaults
  }
  return { likeGoal: GAME_GOAL_DEFAULT, board: GAME_BOARD_DEFAULT };
}

function currentRoute() {
  return location.hash.replace(/^#\/?/, '').split('?')[0].trim() || 'home';
}

// Widget params ride the hash (#/overlay-live?widgets=likes,goal&theme=light),
// not location.search, because the whole app is hash-routed.
function hashQuery() {
  const h = location.hash;
  const qi = h.indexOf('?');
  return qi >= 0 ? h.slice(qi) : '';
}

// A human poking at the OBS URL in a normal tab may navigate away; the
// chrome has to come back with them. (OBS itself never navigates, so this
// only ever fires for humans.)
function wireChromeCleanup() {
  if (chromeCleanupWired) return;
  chromeCleanupWired = true;
  window.addEventListener('hashchange', () => {
    if (currentRoute() !== 'overlay-live') document.body.classList.remove('obs-mode');
  });
}

registerTool('overlay-live', {
  title: 'Overlay Live',
  group: 'LIVE',
  mount(el) {
    ensureStyles();
    document.body.classList.add('obs-mode');
    wireChromeCleanup();
    startBridge(); // idempotent — safe on every mount

    const brand = getBrand();
    const accent = brand.accent || '#e63946';
    const textColor = brand.textColor || '#ffffff';

    // Widget selection from the hash query: no ?widgets= param means all
    // four corners (today's behavior); a list means only those render.
    const params = parseWidgetUrl(hashQuery());
    const show = (name) => params.widgets === null || params.widgets.includes(name);
    const game = params.game; // 'likerace' | 'giftdrop' | null

    // -- stage: fixed 1920x1080, centered, scaled to the browser source --
    const stage = document.createElement('div');
    stage.className = 'obs-stage';
    if (params.theme === 'light') stage.classList.add('obs-light');

    const fit = () => {
      const s = Math.min(window.innerWidth / DESIGN_W, window.innerHeight / DESIGN_H);
      stage.style.transform = 'translate(-50%, -50%) scale(' + s + ')';
    };
    fit();
    const onResize = () => {
      if (!stage.isConnected) {
        window.removeEventListener('resize', onResize); // panel swapped out
        return;
      }
      fit();
    };
    window.addEventListener('resize', onResize);

    // (d) likes counter, top-left
    const likesBox = document.createElement('div');
    likesBox.className = 'obs-corner obs-likes';
    likesBox.style.color = textColor;
    const likesText = document.createElement('div');
    likesText.className = 'obs-likes-text';
    likesText.textContent = 'LIKES 0';
    likesBox.appendChild(likesText);

    // (b) latest follower, top-right
    const followBox = document.createElement('div');
    followBox.className = 'obs-corner obs-follow';
    followBox.style.color = textColor;
    const followLabel = document.createElement('div');
    followLabel.className = 'obs-w-label';
    followLabel.textContent = 'LATEST FOLLOWER';
    const followName = document.createElement('div');
    followName.className = 'obs-w-value obs-follow-name';
    followName.textContent = 'waiting...';
    followBox.appendChild(followLabel);
    followBox.appendChild(followName);

    // (c) gift ticker, bottom-left — fades in on every new gift
    const giftBox = document.createElement('div');
    giftBox.className = 'obs-corner obs-gift';
    giftBox.style.color = textColor;
    const giftText = document.createElement('div');
    giftText.className = 'obs-gift-text';
    giftText.style.opacity = '0'; // nothing to show until the first gift
    giftBox.appendChild(giftText);

    // (a) goal bar, along the bottom
    const target = readGoal();
    let diamonds = 0;
    const goalBox = document.createElement('div');
    goalBox.className = 'obs-goal';
    goalBox.style.color = textColor;
    const goalText = document.createElement('div');
    goalText.className = 'obs-goal-text';
    const goalTrack = document.createElement('div');
    goalTrack.className = 'obs-goal-track';
    const goalFill = document.createElement('div');
    goalFill.className = 'obs-goal-fill';
    goalFill.style.background = accent; // brand accent, inline style
    goalTrack.appendChild(goalFill);
    goalBox.appendChild(goalText);
    goalBox.appendChild(goalTrack);

    function renderGoal() {
      goalText.textContent = 'GOAL ' + diamonds + '/' + target + ' diamonds';
      goalFill.style.width = Math.min(100, (diamonds / target) * 100) + '%';
    }

    function retriggerFade() {
      giftText.style.opacity = '1';
      giftText.classList.remove('obs-gift-in');
      void giftText.offsetWidth; // restart the keyframe animation
      giftText.classList.add('obs-gift-in');
    }

    renderGoal();

    // (e) featured comment, centered low — fed by the bridge's /featured
    // relay (the Live Panel stars a comment, POSTs it, this polls it).
    // Hidden until something is there; OBS's browser cannot share
    // localStorage with the app page, hence the relay.
    const featuredBox = document.createElement('div');
    featuredBox.className = 'obs-corner obs-featured';
    featuredBox.style.color = textColor;
    featuredBox.style.display = 'none';
    const featuredLabel = document.createElement('div');
    featuredLabel.className = 'obs-w-label';
    featuredLabel.textContent = 'FEATURED';
    const featuredUser = document.createElement('div');
    featuredUser.className = 'obs-featured-user';
    const featuredTextEl = document.createElement('div');
    featuredTextEl.className = 'obs-featured-text';
    featuredBox.appendChild(featuredLabel);
    featuredBox.appendChild(featuredUser);
    featuredBox.appendChild(featuredTextEl);

    // A game mode IS the show: when params.game is set the corner widgets
    // stay off the stage entirely (built above, never appended) and the
    // game UI below takes over.
    if (!game) {
      if (show('likes')) stage.appendChild(likesBox);
      if (show('follow')) stage.appendChild(followBox);
      if (show('gift')) stage.appendChild(giftBox);
      if (show('goal')) stage.appendChild(goalBox);
      if (show('featured')) stage.appendChild(featuredBox);
    }
    el.appendChild(stage);

    if (game === 'likerace') {
      // -- LIKE RACE ------------------------------------------------------
      // Likes drive a center-bottom bar; each newly crossed milestone
      // flashes a big overlay + chime (queued), completion flashes + the
      // airhorn (interrupt). The race lazily auto-resets resetDelayMs
      // after completion — the core performs that on the next
      // onLike/progress call, exactly like the unit tests drive it.
      const goal = readGamesConfig().likeGoal;
      const race = makeLikeRace({ goal });
      if (!gameSounds) gameSounds = makeSounds();

      const raceBox = document.createElement('div');
      raceBox.className = 'obs-race';
      raceBox.style.color = textColor;
      const raceLabel = document.createElement('div');
      raceLabel.className = 'obs-w-label';
      raceLabel.textContent = 'LIKE RACE';
      const raceTotal = document.createElement('div');
      raceTotal.className = 'obs-race-total';
      const raceTrack = document.createElement('div');
      raceTrack.className = 'obs-goal-track obs-race-track';
      const raceFill = document.createElement('div');
      raceFill.className = 'obs-goal-fill';
      raceFill.style.background = accent; // brand accent, inline style
      raceTrack.appendChild(raceFill);
      raceBox.appendChild(raceLabel);
      raceBox.appendChild(raceTotal);
      raceBox.appendChild(raceTrack);

      const flash = document.createElement('div');
      flash.className = 'obs-milestone';
      flash.style.color = accent;

      stage.appendChild(flash);
      stage.appendChild(raceBox);

      function renderRace() {
        const p = race.progress(); // also performs the pending auto-reset
        raceTotal.textContent =
          Math.round(p * goal).toLocaleString() + ' / ' + goal.toLocaleString() + ' likes';
        raceFill.style.width = p * 100 + '%';
      }

      function flashMilestone(text) {
        flash.textContent = text;
        flash.classList.remove('obs-milestone-in');
        void flash.offsetWidth; // restart the keyframe animation
        flash.classList.add('obs-milestone-in');
      }

      renderRace();

      // Same detach pattern as the widget handler below: the router has
      // no unmount hook, so the handler checks its own stage.
      const offRaceEvents = onEvent((ev) => {
        if (!stage.isConnected) { offRaceEvents(); return; }
        if (ev.type !== 'like') return;
        const m = race.onLike(Number(ev.count) || 0);
        renderRace();
        if (m === null) return;
        if (race.done()) {
          // this burst completed the race — the horn wins the mix
          flashMilestone('RACE COMPLETE!');
          gameSounds.play('airhorn', 1, { mode: 'interrupt' });
        } else {
          flashMilestone(Math.round(m * 100) + '% THERE!');
          gameSounds.play('chime', 1, { mode: 'queue' });
        }
      });
    } else if (game === 'giftdrop') {
      // -- GIFT DROP -------------------------------------------------------
      // Gift events become chips raining into the bottom drop zone while
      // a right-side leaderboard tracks the top gifters. No sounds. The
      // pure core bounds the pending queue (oldest out when full); this
      // side bounds the DOM (60 chips) and drains on every gift event
      // plus a 500ms tick that also refreshes the leaderboard.
      const boardN = readGamesConfig().board;
      const drop = makeGiftDrop({ board: boardN });

      const zone = document.createElement('div');
      zone.className = 'obs-dropzone';
      zone.style.color = textColor;

      const boardBox = document.createElement('div');
      boardBox.className = 'obs-board';
      boardBox.style.color = textColor;
      const boardTitle = document.createElement('div');
      boardTitle.className = 'obs-w-label';
      boardTitle.textContent = 'TOP GIFTERS';
      const boardList = document.createElement('div');
      boardList.className = 'obs-board-list';
      boardBox.appendChild(boardTitle);
      boardBox.appendChild(boardList);

      stage.appendChild(zone);
      stage.appendChild(boardBox);

      function fmtCoins(n) {
        return Number(n || 0).toLocaleString();
      }

      function drainDrops() {
        for (const d of drop.drops()) {
          const chip = document.createElement('div');
          chip.className = 'obs-drop-chip obs-gift-in'; // the ticker keyframes
          chip.textContent =
            d.gift + ' · ' + d.user + ' · ' + fmtCoins(d.coins) +
            (d.coins === 1 ? ' coin' : ' coins');
          zone.appendChild(chip);
        }
        while (zone.childElementCount > DROP_CHIP_CAP) {
          zone.removeChild(zone.firstChild);
        }
      }

      function renderBoard() {
        boardList.textContent = '';
        const rows = drop.top(boardN);
        if (rows.length === 0) {
          const empty = document.createElement('div');
          empty.className = 'obs-board-empty';
          empty.textContent = 'waiting for gifts...';
          boardList.appendChild(empty);
          return;
        }
        for (const r of rows) {
          const row = document.createElement('div');
          row.className = 'obs-board-row';
          const user = document.createElement('span');
          user.className = 'obs-board-user';
          user.textContent = r.user;
          const coins = document.createElement('span');
          coins.className = 'obs-board-coins';
          coins.textContent = fmtCoins(r.coins);
          row.appendChild(user);
          row.appendChild(coins);
          boardList.appendChild(row);
        }
      }

      renderBoard();

      const offDropEvents = onEvent((ev) => {
        if (!stage.isConnected) { offDropEvents(); return; }
        if (ev.type !== 'gift') return;
        drop.onGift({
          user: ev.user,
          gift: ev.gift,
          diamonds: ev.diamonds,
          count: ev.count,
        });
        drainDrops();
        renderBoard();
      });

      // Drain + leaderboard tick: catches bursts the event handler missed
      // and refreshes the board even when gifts stall. Detaches with the
      // panel exactly like the featured poll does.
      const dropTick = setInterval(() => {
        if (!stage.isConnected) { clearInterval(dropTick); return; }
        drainDrops();
        renderBoard();
      }, 500);
    } else {
      // The router has no unmount hook, so the handler checks its own stage
      // and detaches itself once this panel is swapped out.
      let likesSum = 0;
      const offEvents = onEvent((ev) => {
        if (!stage.isConnected) { offEvents(); return; }
        if (ev.type === 'gift') {
          diamonds += Number(ev.diamonds) || 0;
          renderGoal();
          giftText.textContent = ev.user + ' sent ' + ev.gift + ' x' + ev.count;
          retriggerFade();
        } else if (ev.type === 'like') {
          likesSum += Number(ev.count) || 0;
          likesText.textContent = 'LIKES ' + likesSum;
        } else if (ev.type === 'follow') {
          followName.textContent = ev.user || 'someone';
        }
        // comments, shares, subscribes and system events are not overlay
        // material — the Live Panel and future rules engine handle those.
      });

      // Featured-comment relay poll: every 2s, detach with the panel.
      // Bridge down → keep hidden, retry next tick (no console spam).
      const featuredPoll = setInterval(async () => {
        if (!stage.isConnected) { clearInterval(featuredPoll); return; }
        try {
          const res = await fetch('/featured');
          if (res.status === 204) { featuredBox.style.display = 'none'; return; }
          if (!res.ok) return;
          const data = await res.json();
          if (!data || !data.text) { featuredBox.style.display = 'none'; return; }
          featuredUser.textContent = data.user || '';
          featuredTextEl.textContent = String(data.text).slice(0, 300);
          featuredBox.style.display = '';
        } catch {
          featuredBox.style.display = 'none';
        }
      }, 2000);
    }
  },
});
