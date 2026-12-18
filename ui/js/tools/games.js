// BACKSTAGE — Games panel tool (route #/games).
//
// Syncs Like Race goal & Gift Drop leaderboard size directly to the bridge
// (/state) so OBS browser sources always use your real numbers — plus full
// http://127.0.0.1:<port>/#/overlay-live?... copyable URLs, 16:9 / 9:16
// layout options, and an embedded live preview right beside the test buttons.

import { registerTool } from '../main.js';
import { on as busOn } from '../core/bus.js';
import { buildWidgetUrl } from '../core/widget-url.js';
import { initSession, getState, setGamesConfig, injectEvent } from '../live/session.js';

const BOARD_MAX = 60;

function ensureStyles() {
  if (document.getElementById('games-tool-css')) return;
  const style = document.createElement('style');
  style.id = 'games-tool-css';
  style.textContent = `
.games-panel { max-width: 980px; }
.games-section-title {
  font-size: 10.5px; font-weight: 600; letter-spacing: 0.1em;
  text-transform: uppercase; color: var(--muted); margin-bottom: 8px;
}
.games-card {
  background: var(--panel); border: 1px solid var(--border);
  border-radius: 10px; padding: 14px 16px; margin: 0 0 16px;
}
.games-config { display: flex; flex-direction: column; gap: 10px; font-size: 13px; }
.games-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.games-label {
  font-size: 10.5px; letter-spacing: 0.09em; text-transform: uppercase;
  color: var(--muted); min-width: 140px;
}
.games-row select, .games-row input {
  background: var(--bg); border: 1px solid var(--border);
  color: var(--text); border-radius: 6px; padding: 6px 9px; font: inherit; font-size: 13px;
}
.games-row input[type="number"] { width: 115px; }
.games-tests-btns { display: flex; gap: 8px; flex-wrap: wrap; }
.games-btn {
  background: var(--panel-2); border: 1px solid var(--border);
  color: var(--text); border-radius: 6px; padding: 6px 14px;
  font: inherit; font-size: 12.5px; cursor: pointer;
}
.games-btn:hover { border-color: var(--accent); color: #fff; background: var(--accent-dim); }
.games-btn.games-fire { border-color: var(--warn); color: var(--warn); font-weight: 700; }
.games-btn.primary { border-color: var(--accent); background: var(--accent-dim); color: #fff; font-weight: 600; }
.games-link-row { display: flex; gap: 8px; align-items: center; margin-bottom: 8px; flex-wrap: wrap; }
.games-link-label { min-width: 110px; font-size: 12.5px; color: var(--muted); font-weight: 600; }
.games-link-row input {
  flex: 1; min-width: 220px; background: var(--bg); border: 1px solid var(--border);
  color: var(--muted); border-radius: 6px; padding: 6px 10px;
  font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 12px;
}
.games-preview-shell {
  margin-top: 10px; border: 1px solid var(--border); border-radius: 8px;
  overflow: hidden; background: radial-gradient(circle at 30% 30%, #242836, #0e1015);
  width: 100%; aspect-ratio: 16 / 9; max-height: 360px;
}
.games-preview-shell.vertical {
  aspect-ratio: 9 / 16; max-width: 240px; max-height: 426px; margin-left: auto; margin-right: auto;
}
.games-preview-shell iframe { width: 100%; height: 100%; border: 0; display: block; background: transparent; }
.games-sync-pill {
  font-size: 12px; color: var(--ok); margin-top: 6px;
}
`;
  document.head.appendChild(style);
}

registerTool('games', {
  title: 'Games',
  group: 'LIVE',
  mount(el) {
    ensureStyles();
    initSession();

    const s = getState();
    let previewGame = s.games.game === 'giftdrop' ? 'giftdrop' : 'likerace';
    let layout = 'horizontal';
    let theme = 'dark';

    const root = document.createElement('div');
    root.className = 'games-panel';

    const title = document.createElement('h1');
    title.className = 'panel-title';
    title.textContent = 'Live Overlay Games';
    const lede = document.createElement('p');
    lede.className = 'lede';
    lede.textContent =
      'Interactive Like Race & 2D-physics Gift Drop mini-games for OBS. Settings sync live ' +
      'through the local bridge straight into your OBS browser source.';
    root.append(title, lede);

    // -- Config card -------------------------------------------------------
    const cfgCard = document.createElement('div');
    cfgCard.className = 'games-card games-config';
    cfgCard.innerHTML = '<div class="games-section-title">GAME SETTINGS (LIVE-SYNCED TO OBS)</div>';

    const gameRow = document.createElement('div');
    gameRow.className = 'games-row';
    const gameLabel = document.createElement('span');
    gameLabel.className = 'games-label';
    gameLabel.textContent = 'active game';
    const gameSelect = document.createElement('select');
    for (const [value, text] of [['none', 'none'], ['likerace', 'Like Race'], ['giftdrop', 'Gift Drop (Physics)']]) {
      const o = document.createElement('option');
      o.value = value;
      o.textContent = text;
      gameSelect.appendChild(o);
    }
    gameSelect.value = s.games.game;
    gameRow.append(gameLabel, gameSelect);

    const goalRow = document.createElement('div');
    goalRow.className = 'games-row';
    const goalLabel = document.createElement('span');
    goalLabel.className = 'games-label';
    goalLabel.textContent = 'like race goal';
    const goalInput = document.createElement('input');
    goalInput.type = 'number';
    goalInput.min = '1';
    goalInput.value = String(s.games.likeGoal);
    goalRow.append(goalLabel, goalInput);

    const boardRow = document.createElement('div');
    boardRow.className = 'games-row';
    const boardLabel = document.createElement('span');
    boardLabel.className = 'games-label';
    boardLabel.textContent = 'leaderboard size';
    const boardInput = document.createElement('input');
    boardInput.type = 'number';
    boardInput.min = '1';
    boardInput.max = String(BOARD_MAX);
    boardInput.value = String(s.games.board);
    boardRow.append(boardLabel, boardInput);

    const styleRow = document.createElement('div');
    styleRow.className = 'games-row';
    const styleLabel = document.createElement('span');
    styleLabel.className = 'games-label';
    styleLabel.textContent = 'OBS canvas';
    const layoutSel = document.createElement('select');
    layoutSel.innerHTML =
      '<option value="horizontal">16:9 Horizontal (1920×1080)</option>' +
      '<option value="vertical">9:16 Vertical / TikTok (1080×1920)</option>';
    const themeSel = document.createElement('select');
    themeSel.innerHTML =
      '<option value="dark">Dark stream</option>' +
      '<option value="light">Light stream</option>';
    styleRow.append(styleLabel, layoutSel, themeSel);

    const syncNote = document.createElement('div');
    syncNote.className = 'games-sync-pill';
    syncNote.textContent = '● Synced via local bridge — OBS picks up changes immediately.';

    cfgCard.append(gameRow, goalRow, boardRow, styleRow, syncNote);
    root.appendChild(cfgCard);

    // -- OBS URLs card -----------------------------------------------------
    const linksCard = document.createElement('div');
    linksCard.className = 'games-card';
    linksCard.innerHTML = '<div class="games-section-title">OBS BROWSER SOURCE URLS</div>';

    function makeOriginBase() {
      const origin = (location.protocol === 'http:' || location.protocol === 'https:')
        ? location.origin
        : 'http://127.0.0.1:7777';
      return origin + '/#/overlay-live';
    }

    function urlFor(gameId) {
      return buildWidgetUrl(makeOriginBase(), { game: gameId, layout, theme });
    }

    function makeLinkRow(label, gameId) {
      const row = document.createElement('div');
      row.className = 'games-link-row';
      const lbl = document.createElement('span');
      lbl.className = 'games-link-label';
      lbl.textContent = label;
      const input = document.createElement('input');
      input.type = 'text';
      input.readOnly = true;
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'games-btn primary';
      copyBtn.textContent = 'Copy URL';
      copyBtn.addEventListener('click', async () => {
        let copied = false;
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(input.value);
            copied = true;
          }
        } catch { copied = false; }
        if (!copied) { input.focus(); input.select(); }
        copyBtn.textContent = copied ? 'copied!' : 'selected';
        setTimeout(() => { copyBtn.textContent = 'Copy URL'; }, 1500);
      });
      const prevBtn = document.createElement('button');
      prevBtn.type = 'button';
      prevBtn.className = 'games-btn';
      prevBtn.textContent = 'Preview';
      prevBtn.addEventListener('click', () => {
        previewGame = gameId;
        mountPreview();
      });
      row.append(lbl, input, copyBtn, prevBtn);
      linksCard.appendChild(row);
      return input;
    }

    const raceUrlIn = makeLinkRow('Like Race', 'likerace');
    const dropUrlIn = makeLinkRow('Gift Drop', 'giftdrop');
    root.appendChild(linksCard);

    // -- Live Preview + Test Buttons card ----------------------------------
    const testCard = document.createElement('div');
    testCard.className = 'games-card';
    testCard.innerHTML = '<div class="games-section-title">LIVE REHEARSAL PREVIEW (FIRES HERE + IN OBS)</div>';

    const btns = document.createElement('div');
    btns.className = 'games-tests-btns';

    const likeBtn = document.createElement('button');
    likeBtn.type = 'button';
    likeBtn.className = 'games-btn games-fire';
    likeBtn.textContent = '♥ Send Like Burst (+100)';
    likeBtn.addEventListener('click', () => {
      injectEvent({ type: 'like', user: 'tester', count: 100 });
    });

    const roseBtn = document.createElement('button');
    roseBtn.type = 'button';
    roseBtn.className = 'games-btn games-fire';
    roseBtn.textContent = '🌹 Drop Rose (10)';
    roseBtn.addEventListener('click', () => {
      injectEvent({ type: 'gift', user: 'alice', gift: 'rose', diamonds: 10, count: 10 });
    });

    const lionBtn = document.createElement('button');
    lionBtn.type = 'button';
    lionBtn.className = 'games-btn games-fire';
    lionBtn.textContent = '🦁 Drop Big Lion (500)';
    lionBtn.addEventListener('click', () => {
      injectEvent({ type: 'gift', user: 'whale_' + Math.floor(10 + Math.random() * 89), gift: 'lion', diamonds: 500, count: 1 });
    });

    btns.append(likeBtn, roseBtn, lionBtn);

    const previewShell = document.createElement('div');
    previewShell.className = 'games-preview-shell';

    testCard.append(btns, previewShell);
    root.appendChild(testCard);
    el.appendChild(root);

    function refreshUrls() {
      raceUrlIn.value = urlFor('likerace');
      dropUrlIn.value = urlFor('giftdrop');
    }

    function mountPreview() {
      previewShell.classList.toggle('vertical', layout === 'vertical');
      previewShell.replaceChildren();
      const iframe = document.createElement('iframe');
      iframe.src = urlFor(previewGame);
      iframe.title = previewGame + ' live preview';
      previewShell.appendChild(iframe);
    }

    gameSelect.addEventListener('change', () => {
      setGamesConfig({ game: gameSelect.value });
      if (gameSelect.value !== 'none') {
        previewGame = gameSelect.value;
        mountPreview();
      }
    });
    goalInput.addEventListener('change', () => {
      const cfg = setGamesConfig({ likeGoal: goalInput.value });
      goalInput.value = String(cfg.likeGoal);
    });
    boardInput.addEventListener('change', () => {
      const cfg = setGamesConfig({ board: boardInput.value });
      boardInput.value = String(cfg.board);
    });
    layoutSel.addEventListener('change', () => {
      layout = layoutSel.value;
      refreshUrls();
      mountPreview();
    });
    themeSel.addEventListener('change', () => {
      theme = themeSel.value;
      refreshUrls();
      mountPreview();
    });

    const off = busOn('session:updated', ({ kind } = {}) => {
      if (!root.isConnected) { off(); return; }
      if (kind === 'state' || kind === 'games') {
        if (document.activeElement !== goalInput) goalInput.value = String(s.games.likeGoal);
        if (document.activeElement !== boardInput) boardInput.value = String(s.games.board);
        if (document.activeElement !== gameSelect) gameSelect.value = s.games.game;
      }
    });

    refreshUrls();
    mountPreview();
  },
});
