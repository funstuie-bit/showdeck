// SHOWDECK — Games & Stream Widgets tool (route #/games).
//
// Controls all 4 interactive OBS overlay widgets:
//   - Like Race (?game=likerace)
//   - Gift Drop 2D Physics (?game=giftdrop)
//   - Spin Wheel (?game=wheel) — editable weighted slices + live Spin trigger
//   - Subathon Timer (?game=timer) — auto-bumps on follow / sub / diamonds
//
// Everything syncs live through the local bridge (/state) straight into OBS.

import { registerTool } from '../main.js';
import { on as busOn } from '../core/bus.js';
import { buildWidgetUrl } from '../core/widget-url.js';
import { formatClock, WHEEL_MAX_SLICES, WHEEL_LABEL_MAX } from '../core/state-defaults.js';
import {
  getState,
  setGamesConfig,
  setWheelSlices,
  spinWheel,
  setTimerConfig,
  startTimer,
  pauseTimer,
  resetTimer,
  addTimerSeconds,
  getTimerRemainingSec,
  injectEvent,
} from '../live/session.js';

const BOARD_MAX = 60;
const SLICE_PALETTE = ['#38bdf8', '#e63946', '#3dd68c', '#f5b942', '#a855f7', '#ec4899', '#fb923c', '#2dd4bf'];

function ensureStyles() {
  if (document.getElementById('games-tool-css')) return;
  const style = document.createElement('style');
  style.id = 'games-tool-css';
  style.textContent = `
.games-panel { max-width: 1020px; }
.games-section-title {
  font-family: var(--font-mono); font-size: 10px; font-weight: 700; letter-spacing: 0.12em;
  text-transform: uppercase; color: var(--muted); margin-bottom: 10px;
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
}
.games-card {
  background: var(--panel); border: 1px solid var(--border);
  border-radius: 12px; padding: 15px 17px; margin: 0 0 16px;
  box-shadow: var(--card-shadow);
}
.games-2col { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; align-items: start; }
@media (max-width: 900px) { .games-2col { grid-template-columns: 1fr; } }
.games-config { display: flex; flex-direction: column; gap: 10px; font-size: 13px; }
.games-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.games-label {
  font-family: var(--font-mono); font-size: 10.5px; letter-spacing: 0.08em; text-transform: uppercase;
  color: var(--muted); min-width: 120px;
}
.games-row select, .games-row input, .games-slice-row input {
  background: var(--bg); border: 1px solid var(--border);
  color: var(--text); border-radius: 6px; padding: 6px 9px; font: inherit; font-size: 12.5px;
}
.games-row input[type="number"] { width: 92px; font-family: var(--font-mono); }
.games-tests-btns { display: flex; gap: 8px; flex-wrap: wrap; }
.games-btn {
  background: var(--panel-2); border: 1px solid var(--border);
  color: var(--text); border-radius: 6px; padding: 6px 13px;
  font: inherit; font-size: 12.5px; cursor: pointer; white-space: nowrap;
}
.games-btn:hover { border-color: var(--accent); color: #fff; background: var(--accent-dim); }
.games-btn.games-fire { border-color: var(--warn); color: var(--warn); font-weight: 700; }
.games-btn.primary { border-color: var(--accent); background: var(--accent-dim); color: #fff; font-weight: 600; }
.games-btn.ok { border-color: var(--ok); color: var(--ok); background: rgba(61, 214, 140, 0.12); font-weight: 600; }
.games-link-row { display: flex; gap: 8px; align-items: center; margin-bottom: 8px; flex-wrap: wrap; }
.games-link-label { min-width: 125px; font-size: 12.5px; color: var(--muted); font-weight: 600; }
.games-link-row input {
  flex: 1; min-width: 220px; background: var(--bg); border: 1px solid var(--border);
  color: var(--muted); border-radius: 6px; padding: 6px 10px;
  font-family: var(--font-mono); font-size: 11.5px;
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
.games-sync-pill { font-size: 12px; color: var(--ok); margin-top: 4px; }
.games-slices { display: flex; flex-direction: column; gap: 6px; margin-bottom: 10px; max-height: 220px; overflow-y: auto; }
.games-slice-row { display: flex; align-items: center; gap: 6px; }
.games-slice-row input[type="color"] { width: 32px; height: 30px; padding: 2px; cursor: pointer; }
.games-slice-row input[type="text"] { flex: 1; min-width: 100px; }
.games-slice-row input[type="number"] { width: 60px; font-family: var(--font-mono); }
.games-clock-readout {
  font-family: var(--font-mono); font-size: 38px; font-weight: 800; color: #fff;
  letter-spacing: 0.04em; font-variant-numeric: tabular-nums;
  padding: 10px 14px; border-radius: 8px; background: var(--bg);
  border: 1px solid var(--border); text-align: center; margin-bottom: 10px;
}
`;
  document.head.appendChild(style);
}

registerTool('games', {
  mount(el) {
    ensureStyles();

    const s = getState();
    let previewGame = s.games.game && s.games.game !== 'none' ? s.games.game : 'wheel';
    let layout = 'horizontal';
    let theme = 'dark';

    const root = document.createElement('div');
    root.className = 'games-panel';

    const title = document.createElement('h1');
    title.className = 'panel-title';
    title.textContent = 'Interactive Games & Timers';
    const lede = document.createElement('p');
    lede.className = 'lede';
    lede.textContent =
      'Spin Wheel, Subathon Timer, Like Race & 2D-physics Gift Drop for OBS. ' +
      'Every setting syncs live through the local bridge straight into your OBS browser source.';
    root.append(title, lede);

    // -- Two-column top: Spin Wheel (left) + Subathon Timer (right) --------
    const topGrid = document.createElement('div');
    topGrid.className = 'games-2col';

    // Spin Wheel card
    const wheelCard = document.createElement('div');
    wheelCard.className = 'games-card';
    const wheelHead = document.createElement('div');
    wheelHead.className = 'games-section-title';
    wheelHead.innerHTML = '<span>🎡 SPIN WHEEL</span>';
    const spinBtn = document.createElement('button');
    spinBtn.type = 'button';
    spinBtn.className = 'games-btn primary';
    spinBtn.textContent = 'Spin Now!';
    spinBtn.addEventListener('click', () => {
      mountPreviewIfNeeded('wheel');
      spinWheel('Host');
    });
    wheelHead.appendChild(spinBtn);

    const slicesList = document.createElement('div');
    slicesList.className = 'games-slices';

    function renderSlices() {
      slicesList.replaceChildren();
      const slices = s.wheel.slices || [];
      addSliceBtn.disabled = slices.length >= WHEEL_MAX_SLICES;
      addSliceBtn.title = slices.length >= WHEEL_MAX_SLICES
        ? `Maximum of ${WHEEL_MAX_SLICES} slices reached`
        : 'Add a wheel slice';
      slices.forEach((sl, idx) => {
        const row = document.createElement('div');
        row.className = 'games-slice-row';
        const col = document.createElement('input');
        col.type = 'color';
        col.value = sl.color || SLICE_PALETTE[idx % SLICE_PALETTE.length];
        const lbl = document.createElement('input');
        lbl.type = 'text';
        lbl.maxLength = WHEEL_LABEL_MAX;
        lbl.value = sl.label || '';
        lbl.placeholder = 'Slice label';
        const wt = document.createElement('input');
        wt.type = 'number';
        wt.min = '1';
        wt.max = '100';
        wt.value = String(sl.weight || 1);
        wt.title = 'Weight (higher = more likely)';
        const rm = document.createElement('button');
        rm.type = 'button';
        rm.className = 'games-btn';
        rm.textContent = '×';
        rm.disabled = slices.length <= 2;

        const commit = () => {
          const cur = s.wheel.slices || [];
          const cleanLabel = (lbl.value.trim() || 'Slice ' + (idx + 1)).slice(0, WHEEL_LABEL_MAX);
          const cleanWeight = Math.max(1, Math.min(100, Number(wt.value) || 1));
          lbl.value = cleanLabel;
          wt.value = String(cleanWeight);
          const next = cur.map((item, i) =>
            i === idx
              ? { label: cleanLabel, weight: cleanWeight, color: col.value }
              : { ...item }
          );
          setWheelSlices(next);
        };
        col.addEventListener('change', commit);
        lbl.addEventListener('change', commit);
        wt.addEventListener('change', commit);
        rm.addEventListener('click', () => {
          const cur = s.wheel.slices || [];
          if (cur.length <= 2) return;
          setWheelSlices(cur.filter((_, i) => i !== idx));
          renderSlices();
        });
        row.append(col, lbl, wt, rm);
        slicesList.appendChild(row);
      });
    }

    const wheelFoot = document.createElement('div');
    wheelFoot.className = 'games-row';
    const addSliceBtn = document.createElement('button');
    addSliceBtn.type = 'button';
    addSliceBtn.className = 'games-btn';
    addSliceBtn.textContent = '+ Add slice';
    addSliceBtn.addEventListener('click', () => {
      const cur = s.wheel.slices || [];
      if (cur.length >= WHEEL_MAX_SLICES) return;
      const next = [...cur, {
        label: ('Reward ' + (cur.length + 1)).slice(0, WHEEL_LABEL_MAX),
        weight: 1,
        color: SLICE_PALETTE[cur.length % SLICE_PALETTE.length],
      }];
      setWheelSlices(next);
      renderSlices();
    });
    const wheelLast = document.createElement('span');
    wheelLast.className = 'games-sync-pill';
    wheelLast.style.margin = '0';
    wheelFoot.append(addSliceBtn, wheelLast);
    wheelCard.append(wheelHead, slicesList, wheelFoot);

    // Subathon Timer card
    const timerCard = document.createElement('div');
    timerCard.className = 'games-card';
    timerCard.innerHTML = '<div class="games-section-title"><span>⏱ SUBATHON / STREAM TIMER</span></div>';
    const clockReadout = document.createElement('div');
    clockReadout.className = 'games-clock-readout';
    clockReadout.textContent = formatClock(getTimerRemainingSec());

    const timerBtns = document.createElement('div');
    timerBtns.className = 'games-row';
    timerBtns.style.marginBottom = '10px';
    const startTBtn = document.createElement('button');
    startTBtn.type = 'button';
    startTBtn.className = 'games-btn ok';
    startTBtn.textContent = '▶ Start';
    startTBtn.addEventListener('click', () => {
      mountPreviewIfNeeded('timer');
      startTimer();
    });
    const pauseTBtn = document.createElement('button');
    pauseTBtn.type = 'button';
    pauseTBtn.className = 'games-btn';
    pauseTBtn.textContent = '⏸ Pause';
    pauseTBtn.addEventListener('click', () => pauseTimer());
    const bumpBtn = document.createElement('button');
    bumpBtn.type = 'button';
    bumpBtn.className = 'games-btn games-fire';
    bumpBtn.textContent = '+60s';
    bumpBtn.addEventListener('click', () => addTimerSeconds(60, 'Host bonus'));
    const resetMinIn = document.createElement('input');
    resetMinIn.type = 'number';
    resetMinIn.min = '1';
    resetMinIn.value = '30';
    resetMinIn.style.width = '64px';
    resetMinIn.title = 'Reset minutes';
    const resetTBtn = document.createElement('button');
    resetTBtn.type = 'button';
    resetTBtn.className = 'games-btn';
    resetTBtn.textContent = '↺ Reset (min)';
    resetTBtn.addEventListener('click', () => resetTimer(Number(resetMinIn.value) || 30));
    timerBtns.append(startTBtn, pauseTBtn, bumpBtn, resetMinIn, resetTBtn);

    const timerRates = document.createElement('div');
    timerRates.className = 'games-config';
    function makeRateInput(label, key) {
      const r = document.createElement('div');
      r.className = 'games-row';
      const l = document.createElement('span');
      l.className = 'games-label';
      l.textContent = label;
      const inp = document.createElement('input');
      inp.type = 'number';
      inp.min = '0';
      inp.value = String(s.timer[key] ?? 0);
      inp.addEventListener('change', () => setTimerConfig({ [key]: Math.max(0, Number(inp.value) || 0) }));
      const unit = document.createElement('span');
      unit.style.cssText = 'font-size:12px;color:var(--muted)';
      unit.textContent = 'sec added';
      r.append(l, inp, unit);
      return { r, inp };
    }
    const rFollow = makeRateInput('per follow', 'secPerFollow');
    const rSub = makeRateInput('per sub', 'secPerSub');
    const rDiam = makeRateInput('per diamond', 'secPerDiamond');
    timerRates.append(rFollow.r, rSub.r, rDiam.r);
    timerCard.append(clockReadout, timerBtns, timerRates);

    topGrid.append(wheelCard, timerCard);
    root.appendChild(topGrid);

    // -- Like Race & Gift Drop Config card ---------------------------------
    const cfgCard = document.createElement('div');
    cfgCard.className = 'games-card games-config';
    cfgCard.innerHTML = '<div class="games-section-title"><span>LIKE RACE, GIFT DROP & OBS CANVAS</span></div>';

    const row1 = document.createElement('div');
    row1.className = 'games-row';
    const goalLabel = document.createElement('span');
    goalLabel.className = 'games-label';
    goalLabel.textContent = 'like race goal';
    const goalInput = document.createElement('input');
    goalInput.type = 'number';
    goalInput.min = '1';
    goalInput.value = String(s.games.likeGoal);
    const boardLabel = document.createElement('span');
    boardLabel.className = 'games-label';
    boardLabel.style.minWidth = '110px';
    boardLabel.textContent = 'top gifters';
    const boardInput = document.createElement('input');
    boardInput.type = 'number';
    boardInput.min = '1';
    boardInput.max = String(BOARD_MAX);
    boardInput.value = String(s.games.board);
    row1.append(goalLabel, goalInput, boardLabel, boardInput);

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
    cfgCard.append(row1, styleRow, syncNote);
    root.appendChild(cfgCard);

    // -- OBS URLs card -----------------------------------------------------
    const linksCard = document.createElement('div');
    linksCard.className = 'games-card';
    linksCard.innerHTML = '<div class="games-section-title"><span>OBS BROWSER SOURCE URLS</span></div>';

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

    const wheelUrlIn = makeLinkRow('🎡 Spin Wheel', 'wheel');
    const timerUrlIn = makeLinkRow('⏱ Subathon Timer', 'timer');
    const raceUrlIn = makeLinkRow('♥ Like Race', 'likerace');
    const dropUrlIn = makeLinkRow('🎁 Gift Drop', 'giftdrop');
    root.appendChild(linksCard);

    // -- Live Preview + Test Buttons card ----------------------------------
    const testCard = document.createElement('div');
    testCard.className = 'games-card';
    testCard.innerHTML = '<div class="games-section-title"><span>LIVE REHEARSAL PREVIEW (FIRES HERE + IN OBS)</span></div>';

    const btns = document.createElement('div');
    btns.className = 'games-tests-btns';

    const spinTestBtn = document.createElement('button');
    spinTestBtn.type = 'button';
    spinTestBtn.className = 'games-btn games-fire';
    spinTestBtn.textContent = '🎡 Spin Wheel';
    spinTestBtn.addEventListener('click', () => {
      mountPreviewIfNeeded('wheel');
      spinWheel('test_viewer');
    });

    const likeBtn = document.createElement('button');
    likeBtn.type = 'button';
    likeBtn.className = 'games-btn games-fire';
    likeBtn.textContent = '♥ Like Burst (+100)';
    likeBtn.addEventListener('click', () => injectEvent({ type: 'like', platform: 'tiktok', user: 'tester', count: 100 }));

    const roseBtn = document.createElement('button');
    roseBtn.type = 'button';
    roseBtn.className = 'games-btn games-fire';
    roseBtn.textContent = '🌹 Drop Rose (10)';
    roseBtn.addEventListener('click', () => injectEvent({ type: 'gift', platform: 'tiktok', user: 'alice', gift: 'rose', diamonds: 10, count: 10 }));

    const lionBtn = document.createElement('button');
    lionBtn.type = 'button';
    lionBtn.className = 'games-btn games-fire';
    lionBtn.textContent = '🦁 Big Lion (500)';
    lionBtn.addEventListener('click', () =>
      injectEvent({ type: 'gift', platform: 'tiktok', user: 'whale_' + Math.floor(10 + Math.random() * 89), gift: 'lion', diamonds: 500, count: 1 })
    );

    const followTestBtn = document.createElement('button');
    followTestBtn.type = 'button';
    followTestBtn.className = 'games-btn games-fire';
    followTestBtn.textContent = '★ Test Follow (+Timer)';
    followTestBtn.addEventListener('click', () => injectEvent({ type: 'follow', platform: 'tiktok', user: 'new_fan' }));

    btns.append(spinTestBtn, likeBtn, roseBtn, lionBtn, followTestBtn);

    const previewShell = document.createElement('div');
    previewShell.className = 'games-preview-shell';
    testCard.append(btns, previewShell);
    root.appendChild(testCard);
    el.appendChild(root);

    let mountedPreviewUrl = '';
    function refreshUrls() {
      wheelUrlIn.value = urlFor('wheel');
      timerUrlIn.value = urlFor('timer');
      raceUrlIn.value = urlFor('likerace');
      dropUrlIn.value = urlFor('giftdrop');
    }

    function mountPreview() {
      const targetUrl = urlFor(previewGame);
      mountedPreviewUrl = targetUrl;
      previewShell.classList.toggle('vertical', layout === 'vertical');
      previewShell.replaceChildren();
      const iframe = document.createElement('iframe');
      iframe.src = targetUrl;
      iframe.title = previewGame + ' live preview';
      previewShell.appendChild(iframe);
    }

    function mountPreviewIfNeeded(gameId) {
      previewGame = gameId;
      if (mountedPreviewUrl !== urlFor(gameId)) mountPreview();
    }

    goalInput.addEventListener('change', () => {
      const cfg = setGamesConfig({ likeGoal: goalInput.value });
      goalInput.value = String(cfg.likeGoal);
    });
    boardInput.addEventListener('change', () => {
      const cfg = setGamesConfig({ board: boardInput.value });
      boardInput.value = String(cfg.board);
    });
    layoutSel.addEventListener('change', () => { layout = layoutSel.value; refreshUrls(); mountPreview(); });
    themeSel.addEventListener('change', () => { theme = themeSel.value; refreshUrls(); mountPreview(); });

    const clockInterval = setInterval(() => {
      if (!root.isConnected) { clearInterval(clockInterval); return; }
      clockReadout.textContent = formatClock(getTimerRemainingSec()) + (s.timer.running ? '  ● LIVE' : '');
    }, 300);

    const off = busOn('session:updated', ({ kind } = {}) => {
      if (!root.isConnected) { off(); return; }
      if (kind === 'state' || kind === 'games') {
        if (document.activeElement !== goalInput) goalInput.value = String(s.games.likeGoal);
        if (document.activeElement !== boardInput) boardInput.value = String(s.games.board);
      }
      if (kind === 'wheel' || kind === 'state') {
        if (!slicesList.contains(document.activeElement)) renderSlices();
        wheelLast.textContent = s.wheel.lastSpin ? `Last spin: ${s.wheel.lastSpin.label} (${s.wheel.lastSpin.by})` : '';
      }
      if (kind === 'timer' || kind === 'state') {
        clockReadout.textContent = formatClock(getTimerRemainingSec()) + (s.timer.running ? '  ● LIVE' : '');
        if (document.activeElement !== rFollow.inp) rFollow.inp.value = String(s.timer.secPerFollow ?? 0);
        if (document.activeElement !== rSub.inp) rSub.inp.value = String(s.timer.secPerSub ?? 0);
        if (document.activeElement !== rDiam.inp) rDiam.inp.value = String(s.timer.secPerDiamond ?? 0);
      }
    });

    renderSlices();
    refreshUrls();
    mountPreview();
    return () => {
      clearInterval(clockInterval);
      off();
    };
  },
});
