// BACKSTAGE — Games panel tool (route #/games).
//
// Config screen for the overlay mini-games: pick the active game (none /
// like race / gift drop), set the like goal and the leaderboard size, and
// copy the widget URL for each game into an OBS browser source. Test
// buttons fire synthetic events through the exact bus path live/ws.js
// takes for real events, so rules, feed and games can be exercised
// without a live stream. Config persists in localStorage
// ('backstage.games') — which OBS's embedded browser cannot read, hence
// the honest note rendered below. Scoped styles arrive via a <style>
// element from this module — app.css is never touched.

import { registerTool } from '../main.js';
import { emit as busEmit } from '../core/bus.js';
import { buildWidgetUrl } from '../core/widget-url.js';

const GAMES_KEY = 'backstage.games';
const GAME_IDS = ['none', 'likerace', 'giftdrop'];
const LIKE_GOAL_DEFAULT = 1000;
const BOARD_DEFAULT = 10;
const BOARD_MAX = 60; // same ceiling as the widget feed caps
const OVERLAY_BASE = '#/overlay-live';

// -- helpers ----------------------------------------------------------------

function ensureStyles() {
  if (document.getElementById('games-tool-css')) return;
  const style = document.createElement('style');
  style.id = 'games-tool-css';
  style.textContent = `
.games-panel { max-width: 860px; }

.games-section-title {
  font-size: 10.5px; letter-spacing: 0.1em; text-transform: uppercase;
  color: var(--muted); margin-bottom: 8px;
}

.games-config {
  background: var(--panel); border: 1px solid var(--border);
  border-radius: 8px; padding: 12px 14px; margin: 0 0 18px;
  display: flex; flex-direction: column; gap: 10px; font-size: 13px;
}
.games-row { display: flex; align-items: center; gap: 10px; }
.games-label {
  font-size: 10.5px; letter-spacing: 0.09em; text-transform: uppercase;
  color: var(--muted); min-width: 140px;
}
.games-row select, .games-row input {
  background: var(--bg); border: 1px solid var(--border);
  color: var(--text); border-radius: 6px; padding: 5px 8px; font: inherit;
}
.games-row input { width: 110px; }

.games-tests { margin: 0 0 18px; }
.games-tests-btns { display: flex; gap: 8px; flex-wrap: wrap; }
.games-btn {
  background: var(--panel-2); border: 1px solid var(--border);
  color: var(--text); border-radius: 6px; padding: 6px 16px;
  font: inherit; cursor: pointer;
}
.games-btn:hover { border-color: var(--accent); color: #fff; }
.games-btn.games-fire {
  border-color: var(--warn); font-weight: 700;
}

.games-links { margin: 0 0 18px; }
.games-link-row { display: flex; gap: 10px; align-items: center; margin-bottom: 8px; }
.games-link-row .games-link-label {
  min-width: 140px; font-size: 12px; color: var(--muted);
}
.games-link-row input {
  flex: 1; background: var(--bg); border: 1px solid var(--border);
  color: var(--muted); border-radius: 6px; padding: 6px 10px;
  font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 12.5px;
}

.games-note {
  margin: 0 0 18px; font-size: 12px; color: var(--muted);
  opacity: .8; line-height: 1.5;
}
`;
  document.head.appendChild(style);
}

// Stored as JSON {game, likeGoal, board}; re-sanitized on load so a
// hand-edited / stale value can never break the panel (same defensive
// style as the rules store in live.js).
function sanitizeConfig(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const goal = Number(r.likeGoal);
  const board = Number(r.board);
  return {
    game: GAME_IDS.includes(r.game) ? r.game : 'none',
    likeGoal: Number.isFinite(goal) && goal > 0 ? Math.floor(goal) : LIKE_GOAL_DEFAULT,
    board:
      Number.isFinite(board) && board > 0
        ? Math.min(BOARD_MAX, Math.floor(board))
        : BOARD_DEFAULT,
  };
}

function readConfig() {
  try {
    return sanitizeConfig(JSON.parse(localStorage.getItem(GAMES_KEY) || 'null'));
  } catch {
    return sanitizeConfig(null); // junk in storage — start from defaults
  }
}

function writeConfig(cfg) {
  try {
    localStorage.setItem(GAMES_KEY, JSON.stringify(cfg));
  } catch {
    // storage blocked (private mode etc.) — the session copy still works
  }
}

// -- the tool ---------------------------------------------------------------

registerTool('games', {
  title: 'Games',
  group: 'LIVE',
  mount(el) {
    ensureStyles();

    const cfg = readConfig();

    const root = document.createElement('div');
    root.className = 'games-panel';

    const title = document.createElement('h1');
    title.className = 'panel-title';
    title.textContent = 'Games';
    root.appendChild(title);

    const lede = document.createElement('p');
    lede.className = 'lede';
    lede.textContent =
      'Like and gift mini-games for the OBS overlay. Pick a game, set the ' +
      'numbers, then copy its widget URL into an OBS browser source at ' +
      '1920x1080.';
    root.appendChild(lede);

    // (a) config: active game + the two numbers the games read
    const configBox = document.createElement('div');
    configBox.className = 'games-config';

    const gameRow = document.createElement('div');
    gameRow.className = 'games-row';
    const gameLabel = document.createElement('span');
    gameLabel.className = 'games-label';
    gameLabel.textContent = 'active game';
    const gameSelect = document.createElement('select');
    gameSelect.setAttribute('aria-label', 'active game');
    for (const [value, text] of [
      ['none', 'none'],
      ['likerace', 'like race'],
      ['giftdrop', 'gift drop'],
    ]) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = text;
      gameSelect.appendChild(option);
    }
    gameSelect.value = cfg.game;
    gameRow.appendChild(gameLabel);
    gameRow.appendChild(gameSelect);

    const goalRow = document.createElement('div');
    goalRow.className = 'games-row';
    const goalLabel = document.createElement('span');
    goalLabel.className = 'games-label';
    goalLabel.textContent = 'like race goal';
    const goalInput = document.createElement('input');
    goalInput.type = 'number';
    goalInput.min = '1';
    goalInput.step = '1';
    goalInput.value = String(cfg.likeGoal);
    goalInput.setAttribute('aria-label', 'like race goal in likes');
    goalRow.appendChild(goalLabel);
    goalRow.appendChild(goalInput);

    const boardRow = document.createElement('div');
    boardRow.className = 'games-row';
    const boardLabel = document.createElement('span');
    boardLabel.className = 'games-label';
    boardLabel.textContent = 'leaderboard size';
    const boardInput = document.createElement('input');
    boardInput.type = 'number';
    boardInput.min = '1';
    boardInput.max = String(BOARD_MAX);
    boardInput.step = '1';
    boardInput.value = String(cfg.board);
    boardInput.setAttribute('aria-label', 'gift drop leaderboard size');
    boardRow.appendChild(boardLabel);
    boardRow.appendChild(boardInput);

    configBox.appendChild(gameRow);
    configBox.appendChild(goalRow);
    configBox.appendChild(boardRow);
    root.appendChild(configBox);

    // (b) test events — same bus path a real event takes
    // (live/ws.js emits topic 'event'; live.js's injector does the same).
    const testsBox = document.createElement('div');
    testsBox.className = 'games-tests';
    const testsTitle = document.createElement('div');
    testsTitle.className = 'games-section-title';
    testsTitle.textContent = 'test events';
    const testsBtns = document.createElement('div');
    testsBtns.className = 'games-tests-btns';
    const likeBtn = document.createElement('button');
    likeBtn.type = 'button';
    likeBtn.className = 'games-btn games-fire';
    likeBtn.textContent = 'Send test like burst (25)';
    likeBtn.addEventListener('click', () => {
      busEmit('event', { type: 'like', user: 'tester', count: 25, ts: Date.now() });
    });
    const giftBtn = document.createElement('button');
    giftBtn.type = 'button';
    giftBtn.className = 'games-btn games-fire';
    giftBtn.textContent = 'Send test gift (rose x3)';
    giftBtn.addEventListener('click', () => {
      busEmit('event', {
        type: 'gift',
        user: 'tester',
        gift: 'rose',
        diamonds: 1,
        count: 3,
        ts: Date.now(),
      });
    });
    testsBtns.appendChild(likeBtn);
    testsBtns.appendChild(giftBtn);
    testsBox.appendChild(testsTitle);
    testsBox.appendChild(testsBtns);
    root.appendChild(testsBox);

    // (c) widget links — built by the same parse/build module the route
    // consumes, so what you copy is exactly what the router will parse.
    const linksBox = document.createElement('div');
    linksBox.className = 'games-links';
    const linksTitle = document.createElement('div');
    linksTitle.className = 'games-section-title';
    linksTitle.textContent = 'widget urls';
    linksBox.appendChild(linksTitle);

    function linkRow(label, url) {
      const row = document.createElement('div');
      row.className = 'games-link-row';
      const labelEl = document.createElement('span');
      labelEl.className = 'games-link-label';
      labelEl.textContent = label;
      const input = document.createElement('input');
      input.type = 'text';
      input.readOnly = true;
      input.value = url;
      input.setAttribute('aria-label', label + ' widget URL');
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'games-btn';
      copyBtn.textContent = 'copy';
      copyBtn.addEventListener('click', async () => {
        let copied = false;
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(url);
            copied = true;
          }
        } catch {
          copied = false;
        }
        if (!copied) {
          // clipboard blocked (permissions): select the field so the
          // keyboard shortcut finishes the job
          input.focus();
          input.select();
        }
        copyBtn.textContent = copied ? 'copied!' : 'selected — copy now';
        setTimeout(() => { copyBtn.textContent = 'copy'; }, 1500);
      });
      row.appendChild(labelEl);
      row.appendChild(input);
      row.appendChild(copyBtn);
      linksBox.appendChild(row);
    }

    linkRow('like race', buildWidgetUrl(OVERLAY_BASE, { game: 'likerace' }));
    linkRow('gift drop', buildWidgetUrl(OVERLAY_BASE, { game: 'giftdrop' }));
    root.appendChild(linksBox);

    // (d) the honest note: the widget cannot see this page's storage
    const note = document.createElement('p');
    note.className = 'games-note';
    note.textContent =
      'OBS\u2019s embedded browser cannot read this page\u2019s localStorage, ' +
      'so the widget falls back to goal 1000 / board 10 defaults unless ' +
      'opened in the same browser as this panel.';
    root.appendChild(note);

    // -- persistence --------------------------------------------------------

    gameSelect.addEventListener('change', () => {
      cfg.game = gameSelect.value;
      writeConfig(cfg);
    });

    goalInput.addEventListener('change', () => {
      const n = Number(goalInput.value);
      if (Number.isFinite(n) && n > 0) {
        cfg.likeGoal = Math.floor(n);
        writeConfig(cfg);
      } else {
        goalInput.value = String(cfg.likeGoal); // ignore junk input
      }
    });

    boardInput.addEventListener('change', () => {
      const n = Number(boardInput.value);
      if (Number.isFinite(n) && n > 0) {
        cfg.board = Math.min(BOARD_MAX, Math.floor(n));
        writeConfig(cfg);
      } else {
        boardInput.value = String(cfg.board); // ignore junk input
      }
    });

    el.appendChild(root);
  },
});
