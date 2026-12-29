// SHOWDECK — Clips tool: the clip planner (Phase 5).
//
// Mark clips on a local recording by hand, auto-mark them from a bridge
// session log, generate plain-text ffmpeg cut scripts (.bat / .sh), and
// attempt best-effort realtime 9:16 crop capture; clip state lives at module
// level so flipping routes and coming back keeps your marks.

import { registerTool, emitStatus } from '../main.js';
import {
  formatTC,
  parseTC,
  parseSession,
  computeOffset,
  scoreMoments,
  buildCutScript,
} from '../core/clips-core.js';

// ---- module state (survives route flips, dies with the page) ------------

const state = {
  url: null,        // object URL of the loaded recording
  fileName: '',     // its file name (default for the recording path input)
  fileKey: '',      // name + size + mtime identity to distinguish switching files
  duration: 0,
  clips: [],        // {label, inSec, outSec}
  selected: -1,     // selected clip row (click a row: seek + select)
  pendingIn: null,  // set by IN MARK, consumed by OUT MARK
  events: [],       // parsed session log
  baseTs: null,     // ts of the session's first event
  offset: null,     // alignment offset once ALIGN has run
  moments: [],      // last scored moments (rendered onto the visual spike bar)
  lastGen: { bat: null, sh: null }, // text of the last GENERATE
};

// ---- scoped styles -------------------------------------------------------

const CSS = `
/* Clips tool — every rule is scoped under .cl-*. */
.cl-root { max-width: 900px; }
.cl-lede { color: var(--muted); max-width: 640px; }
.cl-section {
  background: var(--panel); border: 1px solid var(--border);
  border-radius: 10px; padding: 14px 16px 16px; margin: 16px 0;
}
.cl-section-label {
  font-size: 10px; font-weight: 600; letter-spacing: 0.12em;
  color: var(--muted); margin: 0 0 10px;
}
.cl-video-wrap {
  position: relative; background: #000; border: 1px solid var(--border);
  border-radius: 8px; overflow: hidden; margin-bottom: 10px;
}
.cl-video { display: block; width: 100%; max-height: 380px; background: #000; }
.cl-empty {
  padding: 26px 10px; text-align: center; color: var(--muted); font-size: 13px;
}
.cl-row-line { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.cl-btn {
  background: var(--panel-2); color: var(--text);
  border: 1px solid var(--border); border-radius: 7px;
  padding: 5px 10px; font-size: 12.5px; font-family: inherit; cursor: pointer;
}
.cl-btn:hover { border-color: var(--accent); color: #fff; background: var(--accent-dim); }
.cl-btn:disabled { opacity: 0.45; cursor: default; }
.cl-btn:disabled:hover { border-color: var(--border); color: var(--text); background: var(--panel-2); }
.cl-btn.cl-primary { border-color: var(--accent); color: var(--accent); }
.cl-btn.cl-primary:hover { color: #fff; }
.cl-time { font-variant-numeric: tabular-nums; font-size: 12.5px; color: var(--muted); }
.cl-scrub { width: 100%; accent-color: var(--accent); }
.cl-spikes-wrap {
  position: relative; height: 42px; margin: 4px 0 4px;
  background: var(--bg); border: 1px solid var(--border); border-radius: 6px;
  overflow: hidden; cursor: pointer;
}
.cl-spikes-canvas { display: block; width: 100%; height: 100%; }
.cl-spikes-hint {
  position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
  font-size: 11px; color: var(--muted); pointer-events: none;
}
.cl-sess-select {
  background: var(--bg); color: var(--text); border: 1px solid var(--border);
  border-radius: 6px; padding: 5px 8px; font: inherit; font-size: 12.5px;
}
.cl-inline > label { font-size: 11.5px; color: var(--muted); }
.cl-pad { accent-color: var(--accent); }
.cl-pend { font-size: 12px; color: var(--ok); }
.cl-note { font-size: 12px; color: var(--muted); max-width: 640px; }
.cl-note strong { color: var(--text); }
.cl-clip-rows { display: flex; flex-direction: column; gap: 4px; margin-top: 8px; }
.cl-clip-row {
  display: grid; grid-template-columns: 1fr auto auto auto auto;
  gap: 10px; align-items: center; padding: 5px 8px;
  border: 1px solid transparent; border-radius: 6px; cursor: pointer;
  font-size: 12.5px;
}
.cl-clip-row:hover { background: var(--panel-2); }
.cl-clip-row.sel { border-color: var(--accent); background: var(--accent-dim); }
.cl-clip-row input[type="text"] {
  background: var(--bg); color: var(--text); border: 1px solid var(--border);
  border-radius: 6px; padding: 3px 8px; font: inherit; font-size: 12.5px; width: 100%;
}
.cl-tc { font-variant-numeric: tabular-nums; color: var(--muted); white-space: nowrap; }
.cl-dur { font-variant-numeric: tabular-nums; color: var(--ok); white-space: nowrap; }
.cl-mini {
  background: none; border: none; color: var(--muted); font-size: 10px;
  font-family: inherit; padding: 1px 4px; border-radius: 4px; cursor: pointer;
}
.cl-mini:hover { color: #fff; background: var(--panel-2); }
.cl-path {
  background: var(--bg); color: var(--text); border: 1px solid var(--border);
  border-radius: 6px; padding: 4px 8px; font: inherit; font-size: 12.5px;
  width: 100%; margin-bottom: 8px;
}
.cl-pre {
  background: var(--bg); border: 1px solid var(--border); border-radius: 8px;
  padding: 10px 12px; margin: 10px 0; overflow: auto; max-height: 300px;
  font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 11.5px;
  line-height: 1.45; white-space: pre; color: var(--text);
}
.cl-moment {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  padding: 6px 8px; border: 1px solid var(--border); border-radius: 6px;
  margin-bottom: 4px; font-size: 12.5px;
}
.cl-score { color: var(--accent); font-weight: 700; font-variant-numeric: tabular-nums; }
.cl-window { color: var(--muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.cl-status { font-size: 12px; color: var(--ok); margin-top: 8px; min-height: 1.2em; }
.cl-status.warn { color: var(--warn); }
.cl-status.err { color: var(--accent); }
`;

function ensureStyles() {
  if (document.getElementById('clips-styles')) return;
  const style = document.createElement('style');
  style.id = 'clips-styles';
  style.textContent = CSS;
  document.head.appendChild(style);
}

// ---- tiny DOM helpers (createElement only, like main.js) -----------------

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

function btn(cls, text, onClick, title) {
  const b = el('button', cls, text);
  if (title) b.title = title;
  if (onClick) b.addEventListener('click', onClick);
  return b;
}

function downloadText(text, filename) {
  const blob = new Blob([text], { type: 'text/plain; charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---- the tool ------------------------------------------------------------

function buildClips(panel) {
  ensureStyles();
  const root = el('div', 'cl-root');
  panel.appendChild(root);

  root.appendChild(el('h1', 'panel-title', 'Clips'));
  const lede = el('p', 'cl-lede');
  lede.textContent =
    'Plan clips on a local recording: mark in and out by hand, auto-mark the ' +
    'best moments from a session log, then generate a plain-text ffmpeg cut ' +
    'script. Nothing is uploaded; the video never leaves this machine.';
  root.appendChild(lede);

  // == (a) load recording ==================================================

  const secRec = el('div', 'cl-section');
  secRec.appendChild(el('div', 'cl-section-label', 'RECORDING'));
  root.appendChild(secRec);

  const fileInput = document.createElement('input');
  fileInput.id = 'cl-file';
  fileInput.type = 'file';
  fileInput.accept = 'video/*';
  secRec.appendChild(fileInput);

  const videoWrap = el('div', 'cl-video-wrap');
  const video = document.createElement('video');
  video.id = 'cl-video';
  video.className = 'cl-video';
  video.preload = 'auto';
  video.playsInline = true;
  videoWrap.appendChild(video);
  const emptyHint = el('div', 'cl-empty', 'load a recording to start marking');
  videoWrap.appendChild(emptyHint);
  secRec.appendChild(videoWrap);

  const spikesWrap = el('div', 'cl-spikes-wrap');
  spikesWrap.title = 'Session hype-spike waveform — click anywhere to seek';
  const spikesCanvas = document.createElement('canvas');
  spikesCanvas.className = 'cl-spikes-canvas';
  const spikesHint = el('div', 'cl-spikes-hint', 'Load a session log below to plot diamond & chat hype spikes on the timeline');
  spikesWrap.append(spikesCanvas, spikesHint);
  secRec.appendChild(spikesWrap);

  const scrub = document.createElement('input');
  scrub.id = 'cl-scrub';
  scrub.type = 'range';
  scrub.min = '0';
  scrub.max = '1000';
  scrub.step = 'any';
  scrub.value = '0';
  scrub.className = 'cl-scrub';
  scrub.disabled = true;
  secRec.appendChild(scrub);

  const transport = el('div', 'cl-row-line');
  transport.style.marginTop = '8px';
  const playBtn = btn('cl-btn', 'PLAY / PAUSE', () => {
    if (!video.src) return;
    if (video.paused) video.play().catch(() => {});
    else video.pause();
  }, 'play / pause the recording');
  playBtn.id = 'cl-play';
  transport.appendChild(playBtn);
  transport.appendChild(el('span', 'cl-time cl-tc', '00:00:00.000 / 00:00:00.000'));
  transport.children[1].id = 'cl-time';
  const inBtn = btn('cl-btn cl-primary', 'IN MARK', () => {
    if (!video.src) return setStatus('load a recording first', 'warn');
    state.pendingIn = video.currentTime;
    pendEl.textContent = 'IN at ' + formatTC(state.pendingIn) + ' - now scrub and hit OUT MARK';
    setStatus('IN marked at ' + formatTC(state.pendingIn));
  }, 'mark the clip start at the playhead');
  inBtn.id = 'cl-mark-in';
  transport.appendChild(inBtn);
  const outBtn = btn('cl-btn cl-primary', 'OUT MARK', () => {
    if (!video.src) return setStatus('load a recording first', 'warn');
    if (state.pendingIn == null) {
      return setStatus('hit IN MARK first, then scrub to the end point', 'warn');
    }
    const out = video.currentTime;
    if (out <= state.pendingIn) {
      return setStatus('OUT must be after IN (' + formatTC(state.pendingIn) + ')', 'warn');
    }
    const inSec = state.pendingIn;
    state.clips.push({
      label: 'clip ' + (state.clips.length + 1),
      inSec,
      outSec: out,
    });
    state.pendingIn = null;
    pendEl.textContent = '';
    invalidateGenerated();
    renderClips();
    setStatus('clip added: ' + formatTC(inSec) + ' to ' + formatTC(out));
  }, 'mark the clip end and add the clip');
  outBtn.id = 'cl-mark-out';
  transport.appendChild(outBtn);
  const pendEl = el('span', 'cl-pend');
  pendEl.id = 'cl-pend';
  transport.appendChild(pendEl);
  secRec.appendChild(transport);

  const padLine = el('div', 'cl-row-line');
  padLine.style.marginTop = '8px';
  const padLabel = el('label', 'cl-inline');
  const pad = document.createElement('input');
  pad.id = 'cl-pad';
  pad.type = 'checkbox';
  pad.className = 'cl-pad';
  pad.checked = true;
  padLabel.appendChild(pad);
  padLabel.appendChild(document.createTextNode(' 0.5s pad on every cut (IN - 0.5s, OUT + 0.5s)'));
  padLine.appendChild(padLabel);
  secRec.appendChild(padLine);

  const recStatus = el('div', 'cl-status');
  recStatus.id = 'cl-status';
  secRec.appendChild(recStatus);

  function setStatus(text, cls) {
    recStatus.textContent = text;
    recStatus.className = 'cl-status' + (cls ? ' ' + cls : '');
  }

  fileInput.addEventListener('change', () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    const nextKey = `${file.name}:${file.size}:${file.lastModified}`;
    const replacingRecording = Boolean(state.url) && state.fileKey !== nextKey;
    if (state.url) URL.revokeObjectURL(state.url);
    state.url = URL.createObjectURL(file);
    state.fileName = file.name;
    state.fileKey = nextKey;
    state.duration = 0;
    state.pendingIn = null;
    pendEl.textContent = '';
    if (replacingRecording) {
      state.clips = [];
      state.selected = -1;
      state.offset = null;
      renderClips();
      if (state.events.length) doFind();
    }
    invalidateGenerated();
    emptyHint.style.display = 'none';
    video.src = state.url;
    pathInput.value = file.name;
    scrub.disabled = false;
    setStatus(
      'loaded ' + file.name + ' (' + (file.size / 1048576).toFixed(1) + ' MB)' +
      (replacingRecording ? ' — cleared previous recording clips' : ''),
    );
  });

  video.addEventListener('loadedmetadata', () => {
    state.duration = video.duration || 0;
    syncTimeDisplay();
    setStatus('recording loaded: ' + formatTC(0) + ' to ' + formatTC(state.duration));
  });

  // Loading a log replaces the events array. Scrubbing, resizing and scoring
  // moments change the drawing, but only timing or a new log changes the bins.
  let cachedBins;
  function spikeBins(totalDur, offset) {
    const { events, baseTs } = state;
    if (cachedBins && cachedBins.events === events && cachedBins.baseTs === baseTs &&
        cachedBins.totalDur === totalDur && cachedBins.offset === offset) return cachedBins;

    const bins = 96;
    const scores = new Array(bins).fill(0);
    for (const ev of events) {
      const t = (ev.ts - baseTs) / 1000 - offset;
      if (t < 0 || t > totalDur) continue;
      const b = Math.min(bins - 1, Math.floor((t / totalDur) * bins));
      let weight = 1;
      if (ev.type === 'gift') weight = 6 + Math.min(40, (Number(ev.diamonds) || 0) * 0.5);
      else if (ev.type === 'comment') weight = 3;
      else if (ev.type === 'follow' || ev.type === 'share') weight = 4;
      scores[b] += weight;
    }
    const maxS = Math.max(1, ...scores);
    cachedBins = { events, baseTs, totalDur, offset, scores, maxS };
    return cachedBins;
  }

  function drawSpikes() {
    const w = Math.max(300, spikesWrap.clientWidth || 640);
    const h = 42;
    if (spikesCanvas.width !== w || spikesCanvas.height !== h) {
      spikesCanvas.width = w;
      spikesCanvas.height = h;
    }
    const ctx = spikesCanvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);

    const hasEvents = state.events.length > 0 && state.baseTs != null;
    spikesHint.style.display = hasEvents ? 'none' : '';
    if (!hasEvents) {
      cachedBins = null;
      return;
    }

    const lastTs = state.events[state.events.length - 1].ts;
    const sessDur = Math.max(1, (lastTs - state.baseTs) / 1000);
    const totalDur = state.duration > 0 ? state.duration : sessDur;
    const offset = state.offset != null ? state.offset : 0;

    const { scores, maxS } = spikeBins(totalDur, offset);
    const bins = scores.length;
    const barW = w / bins;
    for (let i = 0; i < bins; i++) {
      if (scores[i] <= 0) continue;
      const norm = scores[i] / maxS;
      const bh = Math.max(3, norm * (h - 6));
      ctx.fillStyle = norm > 0.65 ? '#e63946' : norm > 0.3 ? '#ffd166' : 'rgba(154,154,162,0.55)';
      ctx.fillRect(i * barW + 1, h - bh, Math.max(1, barW - 2), bh);
    }

    // Highlight scored top moments
    for (const m of state.moments || []) {
      const x0 = Math.max(0, (m.startSec / totalDur) * w);
      const x1 = Math.min(w, (m.endSec / totalDur) * w);
      if (x1 > x0) {
        ctx.fillStyle = 'rgba(230, 57, 70, 0.22)';
        ctx.fillRect(x0, 0, Math.max(2, x1 - x0), h);
      }
    }

    // Draw playhead line when video is loaded
    if (state.duration > 0) {
      const px = Math.max(0, Math.min(w, ((video.currentTime || 0) / state.duration) * w));
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(px - 1, 0, 2, h);
    }
  }

  spikesWrap.addEventListener('click', (e) => {
    if (!state.duration && !state.events.length) return;
    const rect = spikesWrap.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    if (state.duration > 0 && video.src) {
      video.currentTime = frac * state.duration;
      syncTimeDisplay();
    }
  });

  function syncTimeDisplay() {
    const cur = formatTC(video.currentTime || 0);
    const dur = formatTC(state.duration || video.duration || 0);
    const timeEl = document.getElementById('cl-time');
    if (timeEl) timeEl.textContent = cur + ' / ' + dur;
    if (state.duration && !seekDrag) {
      scrub.value = String(Math.round((video.currentTime / state.duration) * 1000));
    }
    drawSpikes();
  }

  let seekDrag = false;
  scrub.addEventListener('pointerdown', () => { seekDrag = true; });
  scrub.addEventListener('pointerup', () => { seekDrag = false; });
  scrub.addEventListener('input', () => {
    if (!state.duration) return;
    video.currentTime = (Number(scrub.value) / 1000) * state.duration;
    syncTimeDisplay();
  });
  video.addEventListener('timeupdate', syncTimeDisplay);
  video.addEventListener('seeked', syncTimeDisplay);
  video.addEventListener('pause', syncTimeDisplay);

  // == (b) clip list =======================================================

  const secList = el('div', 'cl-section');
  secList.appendChild(el('div', 'cl-section-label', 'CLIPS'));
  root.appendChild(secList);

  const listBox = el('div', 'cl-clip-rows');
  listBox.id = 'cl-list';
  secList.appendChild(listBox);

  function renderClips() {
    listBox.textContent = '';
    if (state.clips.length === 0) {
      const empty = el('div', 'cl-empty', 'no clips yet - mark IN and OUT above, or auto-mark from a session log');
      listBox.appendChild(empty);
      return;
    }
    state.clips.forEach((clip, i) => {
      const row = el('div', 'cl-clip-row');
      if (i === state.selected) row.classList.add('sel');

      const label = document.createElement('input');
      label.type = 'text';
      label.value = clip.label;
      label.title = 'clip label (used in the generated file names)';
      label.addEventListener('input', () => { clip.label = label.value; invalidateGenerated(); });
      label.addEventListener('click', (ev) => ev.stopPropagation());
      row.appendChild(label);

      const inTc = el('span', 'cl-tc cl-in', formatTC(clip.inSec));
      row.appendChild(inTc);
      const outTc = el('span', 'cl-tc cl-out', formatTC(clip.outSec));
      row.appendChild(outTc);
      row.appendChild(el('span', 'cl-dur', (clip.outSec - clip.inSec).toFixed(1) + 's'));

      const del = btn('cl-mini', '\u2715', (ev) => {
        ev.stopPropagation();
        state.clips.splice(i, 1);
        if (state.selected === i) state.selected = -1;
        else if (state.selected > i) state.selected -= 1;
        invalidateGenerated();
        renderClips();
        setStatus('clip removed');
      }, 'delete this clip');
      row.appendChild(del);

      // click anywhere else on the row: seek to the in-point and select
      row.addEventListener('click', () => {
        state.selected = i;
        if (video.src) video.currentTime = Math.max(0, clip.inSec);
        renderClips();
        setStatus('clip ' + (i + 1) + ' selected at ' + formatTC(clip.inSec) + ' - capture records this span');
      });

      listBox.appendChild(row);
    });
  }

  // == (c) cut script ======================================================

  const secCut = el('div', 'cl-section');
  secCut.appendChild(el('div', 'cl-section-label', 'CUT SCRIPT'));
  root.appendChild(secCut);

  const pathLine = el('div', 'cl-inline');
  pathLine.style.marginBottom = '8px';
  pathLine.appendChild(el('label', null, 'recording path (as ffmpeg on this machine sees it):'));
  secCut.appendChild(pathLine);

  const pathInput = document.createElement('input');
  pathInput.id = 'cl-path';
  pathInput.type = 'text';
  pathInput.className = 'cl-path';
  pathInput.placeholder = '/full/path/to/recording.mp4';
  pathInput.value = state.fileName;
  pathInput.spellcheck = false;
  secCut.appendChild(pathInput);

  const genLine = el('div', 'cl-row-line');
  const batBox = document.createElement('input');
  batBox.id = 'cl-bat';
  batBox.type = 'checkbox';
  batBox.checked = true;
  const batLabel = el('label', 'cl-inline');
  batLabel.appendChild(batBox);
  batLabel.appendChild(document.createTextNode(' .bat (Windows)'));
  genLine.appendChild(batLabel);
  const shBox = document.createElement('input');
  shBox.id = 'cl-sh';
  shBox.type = 'checkbox';
  shBox.checked = true;
  const shLabel = el('label', 'cl-inline');
  shLabel.appendChild(shBox);
  shLabel.appendChild(document.createTextNode(' .sh (mac / Linux)'));
  genLine.appendChild(shLabel);
  const genBtn = btn('cl-btn cl-primary', 'GENERATE', doGenerate, 'build the cut script text');
  genBtn.id = 'cl-generate';
  genLine.appendChild(genBtn);
  const dlBat = btn('cl-btn', 'DOWNLOAD .BAT', () => {
    if (state.lastGen.bat != null) downloadText(state.lastGen.bat, 'cut-clips.bat');
  }, 'download the .bat script');
  dlBat.id = 'cl-dl-bat';
  dlBat.disabled = true;
  genLine.appendChild(dlBat);
  const dlSh = btn('cl-btn', 'DOWNLOAD .SH', () => {
    if (state.lastGen.sh != null) downloadText(state.lastGen.sh, 'cut-clips.sh');
  }, 'download the .sh script');
  dlSh.id = 'cl-dl-sh';
  dlSh.disabled = true;
  genLine.appendChild(dlSh);
  secCut.appendChild(genLine);

  const pre = el('pre', 'cl-pre');
  pre.id = 'cl-out';
  const DEFAULT_PRE_TEXT = 'GENERATE fills this box. Plain text: read it before you run it.';
  pre.textContent = DEFAULT_PRE_TEXT;
  secCut.appendChild(pre);

  function syncGeneratedUI() {
    const parts = [state.lastGen.bat, state.lastGen.sh].filter((t) => t != null);
    pre.textContent = parts.length ? parts.join('\n') : DEFAULT_PRE_TEXT;
    dlBat.disabled = state.lastGen.bat == null;
    dlSh.disabled = state.lastGen.sh == null;
  }

  function invalidateGenerated() {
    state.lastGen.bat = null;
    state.lastGen.sh = null;
    syncGeneratedUI();
  }

  pathInput.addEventListener('input', invalidateGenerated);
  pad.addEventListener('change', invalidateGenerated);

  const cutNote = el('p', 'cl-note');
  const cutNoteStrong = el('strong', null, 'Plain text. ');
  cutNote.appendChild(cutNoteStrong);
  cutNote.appendChild(document.createTextNode(
    'Read it before you run it. The script calls ffmpeg once per clip with ' +
    '-c copy (no re-encode, instant, but cuts snap to keyframes); the ' +
    'templates in scripts/cut-template.sh / .bat explain the frame-exact ' +
    're-encode alternative.',
  ));
  secCut.appendChild(cutNote);

  function doGenerate() {
    if (state.clips.length === 0) {
      setStatus('nothing to generate: mark some clips first', 'warn');
      return;
    }
    const wantBat = batBox.checked;
    const wantSh = shBox.checked;
    if (!wantBat && !wantSh) {
      setStatus('check at least one of .bat / .sh', 'warn');
      return;
    }
    const path = pathInput.value.trim() || 'recording.mp4';
    const padSec = pad.checked ? 0.5 : 0;
    let built;
    try {
      built = buildCutScript(state.clips, path, padSec, { bat: wantBat, sh: wantSh });
    } catch (err) {
      invalidateGenerated();
      setStatus(err.message, 'err');
      return;
    }
    state.lastGen.bat = wantBat ? built.bat : null;
    state.lastGen.sh = wantSh ? built.sh : null;
    syncGeneratedUI();
    setStatus(
      'generated: ' + state.clips.length + ' clip' +
      (state.clips.length === 1 ? '' : 's') + ', one ffmpeg line per clip per script' +
      (padSec ? ', 0.5s pad applied' : ''),
    );
  }

  // == (d) auto-mark from the session log ==================================

  const secAuto = el('div', 'cl-section');
  secAuto.appendChild(el('div', 'cl-section-label', 'AUTO-MARK (FROM SESSION LOG)'));
  root.appendChild(secAuto);

  const logRow = el('div', 'cl-row-line');
  const sessSelect = document.createElement('select');
  sessSelect.className = 'cl-sess-select';
  sessSelect.innerHTML = '<option value="">— pick a recent bridge session —</option>';
  const loadSessBtn = btn('cl-btn', 'LOAD SESSION', () => {
    if (sessSelect.value) loadSessionFromBridge(sessSelect.value);
  }, 'load selected session log straight from the bridge');
  const logInput = document.createElement('input');
  logInput.id = 'cl-log';
  logInput.type = 'file';
  logInput.accept = '.jsonl,.json,.txt';
  logRow.append(sessSelect, loadSessBtn, logInput);
  secAuto.appendChild(logRow);

  const alignLine = el('div', 'cl-row-line');
  alignLine.style.marginTop = '8px';
  alignLine.appendChild(el('label', null, 'flash timecode in the recording:'));
  const alignTc = document.createElement('input');
  alignTc.id = 'cl-align-tc';
  alignTc.type = 'text';
  alignTc.placeholder = '00:00:08.000 or 8';
  alignTc.size = 14;
  alignTc.className = 'cl-path';
  alignTc.style.width = '170px';
  alignLine.appendChild(alignTc);
  const alignBtn = btn('cl-btn', 'ALIGN', doAlign, 'sync the session log to the recording');
  alignBtn.id = 'cl-align';
  alignLine.appendChild(alignBtn);
  const findBtn = btn('cl-btn cl-primary', 'FIND MOMENTS', doFind, 'score the log and list the best windows');
  findBtn.id = 'cl-find';
  alignLine.appendChild(findBtn);
  secAuto.appendChild(alignLine);

  const autoStatus = el('div', 'cl-status');
  autoStatus.id = 'cl-auto-status';
  secAuto.appendChild(autoStatus);

  const momentBox = el('div', 'cl-clip-rows');
  momentBox.id = 'cl-moments';
  momentBox.style.marginTop = '8px';
  secAuto.appendChild(momentBox);

  function setAuto(text, cls) {
    autoStatus.textContent = text;
    autoStatus.className = 'cl-status' + (cls ? ' ' + cls : '');
  }

  function ingestSessionText(text, labelName) {
    state.events = parseSession(text);
    state.baseTs = state.events.length ? state.events[0].ts : null;
    state.offset = null;
    state.moments = [];
    if (!state.events.length) {
      momentBox.textContent = '';
      setAuto('no usable events in ' + labelName + ' (needs one JSON object per line)', 'err');
      drawSpikes();
      return;
    }
    doFind();
    drawSpikes();
  }

  async function loadSessionFromBridge(filename) {
    try {
      const r = await fetch('/api/sessions/' + encodeURIComponent(filename));
      if (!r.ok) throw new Error('HTTP ' + r.status);
      ingestSessionText(await r.text(), filename);
    } catch (err) {
      setAuto('could not load ' + filename + ': ' + err.message, 'err');
    }
  }

  // Populate recent bridge sessions dropdown & honor ?session= query param
  if (location.protocol === 'http:' || location.protocol === 'https:') {
    fetch('/api/sessions')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data || !Array.isArray(data.sessions)) return;
        for (const s of data.sessions) {
          const o = document.createElement('option');
          o.value = s.name;
          o.textContent = s.name + ' (' + Math.max(1, Math.round((s.size || 0) / 1024)) + ' KB)';
          sessSelect.appendChild(o);
        }
        const q = location.hash.indexOf('?') >= 0 ? new URLSearchParams(location.hash.slice(location.hash.indexOf('?'))) : null;
        const wanted = q ? q.get('session') : null;
        if (wanted) {
          sessSelect.value = wanted;
          loadSessionFromBridge(wanted);
        }
      })
      .catch(() => {});
  }

  logInput.addEventListener('change', async () => {
    const file = logInput.files && logInput.files[0];
    if (!file) return;
    try {
      ingestSessionText(await file.text(), file.name);
    } catch {
      ingestSessionText('', file.name);
    }
  });

  function flashEvent() {
    return state.events.find(
      (e) => e.type === 'system' && /flash/i.test(String(e.text || '')),
    ) || null;
  }

  function doAlign() {
    if (!state.events.length) {
      setAuto('load a session log (.jsonl) first', 'warn');
      return;
    }
    const flash = flashEvent();
    if (!flash) {
      setAuto('no flash marker in this log: ALIGN requires a {"type":"system","text":"flash","ts":...} event in the imported session log', 'err');
      return;
    }
    const v = parseTC(alignTc.value);
    if (v == null) {
      setAuto('type the flash timecode first, e.g. 00:00:08.000', 'warn');
      return;
    }
    state.offset = computeOffset(flash.ts, state.baseTs, v);
    doFind();
    setAuto(
      'aligned: flash (session ' + formatTC((flash.ts - state.baseTs) / 1000) +
      ') sits at video ' + formatTC(v) + ', offset ' +
      (state.offset >= 0 ? '+' : '') + state.offset.toFixed(1) + 's. ' +
      state.moments.length + ' moment' + (state.moments.length === 1 ? '' : 's') +
      ' updated to recording timecodes.',
    );
  }

  function doFind() {
    if (!state.events.length) {
      setAuto('load a session log (.jsonl) first', 'warn');
      return;
    }
    const aligned = state.offset != null;
    const moments = scoreMoments(state.events, {
      windowSec: 30,
      zThreshold: 2.5,
      topN: 8,
      baseTs: state.baseTs,
      offsetSec: aligned ? state.offset : 0,
    });
    state.moments = moments;
    drawSpikes();
    momentBox.textContent = '';
    if (!moments.length) {
      const empty = el('div', 'cl-empty', 'no moments scored: this log has no gifts, follows, shares or comment spikes');
      momentBox.appendChild(empty);
      setAuto('no moments worth clipping in this log', aligned ? '' : 'warn');
      return;
    }
    const head = el('div', 'cl-note');
    if (!aligned) {
      head.textContent = 'not aligned yet: these windows are session-relative. ALIGN with the flash timecode for true recording timecodes.';
      head.style.color = 'var(--warn)';
    } else {
      head.textContent = 'top ' + moments.length + ' moment' + (moments.length === 1 ? '' : 's') +
        ' (gift diamonds x10, follow/share x5, comment-rate spikes x5), 30s windows';
    }
    momentBox.appendChild(head);

    moments.forEach((m, idx) => {
      const row = el('div', 'cl-moment');
      row.appendChild(el('span', 'cl-score', String(Math.round(m.score))));
      row.appendChild(el('span', 'cl-reason', m.top));
      row.appendChild(el('span', 'cl-window', formatTC(m.startSec) + ' - ' + formatTC(m.endSec)));
      const add = btn('cl-mini', 'ADD AS CLIP', () => {
        state.clips.push({
          label: 'moment ' + (state.clips.length + 1),
          inSec: Math.max(0, m.startSec),
          outSec: m.endSec,
        });
        invalidateGenerated();
        renderClips();
        setStatus('moment added as clip: ' + formatTC(m.startSec) + ' - ' + formatTC(m.endSec));
      }, 'append this window to the clip list');
      row.appendChild(add);
      momentBox.appendChild(row);
    });
    setAuto(
      moments.length + ' moment' + (moments.length === 1 ? '' : 's') + ' found' +
      (aligned ? ' (aligned, video timecodes)' : ' (NOT aligned: session-relative timecodes)'),
    );
  }

  // == (e) capture: best-effort realtime 9:16 crop =========================

  const secCap = el('div', 'cl-section');
  secCap.appendChild(el('div', 'cl-section-label', 'CAPTURE (BEST EFFORT)'));
  root.appendChild(secCap);

  const capNote = el('p', 'cl-note');
  const capStrong = el('strong', null, 'Realtime capture. ');
  capNote.appendChild(capStrong);
  capNote.appendChild(document.createTextNode(
    'A 30s clip takes 30s of wall clock: the browser records the crop while ' +
    'it plays, so keep this tab in front and let it run, or frames drop. ' +
    'mp4 when the browser supports it, webm otherwise; audio rides along ' +
    'when the element exposes it. This is the convenience path - the ffmpeg ' +
    'cut script above is the primary one.',
  ));
  secCap.appendChild(capNote);

  const capLine = el('div', 'cl-row-line');
  capLine.style.marginTop = '6px';
  const capBtn = btn('cl-btn cl-primary', 'RECORD CROP 9:16', doCapture,
    'record the selected clip span (or a 5s test) as a 1080x1920 crop');
  capBtn.id = 'cl-capture';
  capLine.appendChild(capBtn);
  const capSpanNote = el('span', 'cl-note', 'records the selected clip; with nothing selected it records a 5s test from the playhead');
  capLine.appendChild(capSpanNote);
  secCap.appendChild(capLine);

  const capStatus = el('div', 'cl-status');
  capStatus.id = 'cl-cap-status';
  secCap.appendChild(capStatus);

  function setCap(text, cls) {
    capStatus.textContent = text;
    capStatus.className = 'cl-status' + (cls ? ' ' + cls : '');
  }

  let recording = false;

  async function doCapture() {
    if (recording) return;
    if (!video.src || !state.duration) {
      setCap('load a recording first', 'warn');
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      setCap('this browser has no MediaRecorder - use the ffmpeg cut script', 'err');
      return;
    }

    let span;
    if (state.selected >= 0 && state.clips[state.selected]) {
      span = state.clips[state.selected];
    } else {
      span = {
        label: 'test',
        inSec: Math.max(0, video.currentTime),
        outSec: Math.min(state.duration, (video.currentTime || 0) + 5),
      };
      setCap('no clip selected - recording a 5s test from the playhead...');
    }
    const outSec = Math.min(span.outSec, state.duration);
    if (outSec - span.inSec <= 0.05) {
      setCap('that span is empty - pick a longer clip', 'warn');
      return;
    }

    recording = true;
    setCap('recording ' + (outSec - span.inSec).toFixed(1) + 's in REALTIME - keep this tab in front...');

    const origMuted = video.muted;
    let stream = null;
    let timer = null;
    let stopFn = null;
    let cleaned = false;
    function finishCleanup() {
      if (cleaned) return;
      cleaned = true;
      clearTimeout(timer);
      timer = null;
      if (stopFn) video.removeEventListener('ended', stopFn);
      stopFn = null;
      recording = false;
      if (stream) {
        for (const t of stream.getTracks()) t.stop();
      }
      video.pause();
      video.muted = origMuted;
    }

    // offscreen 1080x1920 canvas: blurred stretched background fill, then
    // the video cover-cropped to 9:16 on top of it
    const W = 1080;
    const H = 1920;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    function drawFrame() {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      if (!video.videoWidth) return;
      try {
        ctx.filter = 'blur(24px)';
        ctx.drawImage(video, 0, 0, W, H); // stretched fill, blurred
        ctx.filter = 'none';
        const target = W / H;
        const vw = video.videoWidth;
        const vh = video.videoHeight;
        let sw, sh, sx, sy;
        if (vw / vh > target) {
          sh = vh; sw = vh * target; sx = (vw - sw) / 2; sy = 0;
        } else {
          sw = vw; sh = vw / target; sx = 0; sy = (vh - sh) / 2;
        }
        ctx.drawImage(video, sx, sy, sw, sh, 0, 0, W, H); // cover crop
      } catch {
        // a frame not ready yet is fine: the black fill holds the canvas
      }
    }

    let audioNote = 'with element audio';
    let mime = '';
    let ext = 'webm';
    let recorder;
    try {
      if (typeof canvas.captureStream !== 'function') {
        throw new Error('canvas.captureStream is unavailable in this browser');
      }
      stream = canvas.captureStream(30);
      try {
        const ms = video.captureStream ? video.captureStream() : null;
        if (ms) {
          for (const track of ms.getAudioTracks()) stream.addTrack(track);
          if (!ms.getAudioTracks().length) audioNote = 'no audio track in the element stream';
        } else {
          audioNote = 'no audio (element captureStream unavailable here)';
        }
      } catch {
        audioNote = 'no audio (element captureStream failed here)';
      }

      const candidates = [
        'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
        'video/mp4;codecs=avc1',
        'video/mp4',
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm',
      ];
      mime = typeof MediaRecorder.isTypeSupported === 'function'
        ? (candidates.find((t) => MediaRecorder.isTypeSupported(t)) || '')
        : '';
      ext = mime.startsWith('video/mp4') ? 'mp4' : 'webm';

      recorder = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 8000000 } : undefined);
    } catch {
      finishCleanup();
      setCap('MediaRecorder refused to start (' + (mime || 'no supported mime') + ') - use the ffmpeg cut script', 'err');
      return;
    }

    const chunks = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size) chunks.push(ev.data);
    };
    recorder.onerror = () => {
      finishCleanup();
      setCap('capture failed - use the ffmpeg cut script', 'err');
    };
    recorder.onstop = () => {
      finishCleanup();
      const blob = new Blob(chunks, { type: mime || 'video/webm' });
      const kb = blob.size / 1024;
      if (!blob.size) {
        setCap('capture produced an empty file - the tab likely lost foreground. The ffmpeg cut script is the reliable path.', 'err');
        return;
      }
      const name = 'showdeck-crop-' + String(span.label || 'clip').toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.' + ext;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      setCap(
        'captured ' + (outSec - span.inSec).toFixed(1) + 's -> ' + name + ': ' +
        (kb >= 1024 ? (kb / 1024).toFixed(1) + ' MB' : kb.toFixed(1) + ' KB') +
        ' (' + (mime || 'webm') + ', ' + audioNote + ')',
      );
    };

    // play from the in-point; a muted fallback beats no capture at all
    video.currentTime = Math.max(0, span.inSec);
    try {
      await video.play();
    } catch {
      video.muted = true;
      try {
        await video.play();
        audioNote = 'no audio (had to play muted)';
      } catch {
        finishCleanup();
        setCap('the browser would not play the video - click RECORD CROP again in the foreground tab', 'err');
        return;
      }
    }

    stopFn = () => {
      if (recorder.state !== 'inactive') recorder.stop();
    };
    timer = setTimeout(stopFn, (outSec - span.inSec) * 1000 + 250);
    video.addEventListener('ended', stopFn, { once: true });

    try {
      recorder.start(250);
    } catch {
      finishCleanup();
      setCap('MediaRecorder refused to start (' + (mime || 'no supported mime') + ') - use the ffmpeg cut script', 'err');
      return;
    }

    const drawLoop = () => {
      if (recorder.state === 'inactive') return;
      drawFrame();
      requestAnimationFrame(drawLoop);
    };
    drawFrame();
    requestAnimationFrame(drawLoop);
  }

  // ---- boot --------------------------------------------------------------

  if (state.url) {
    // coming back from another route: same recording, keep the marks
    emptyHint.style.display = 'none';
    video.src = state.url;
    scrub.disabled = false;
  }
  syncGeneratedUI();
  renderClips();
  emitStatus('clips: ready - load a recording to start marking', 'ok');
}

registerTool('clips', {
  title: 'Clips',
  group: 'POST',
  mount: buildClips,
});
