// BACKSTAGE — Thumbnail maker (Phase 4.2).
//
// A fixed 1280x720 thumbnail builder on the shared layer engine, same
// skeleton as the overlay maker: three columns (source + keying controls,
// scaled DOM stage, layers + props), undo/redo on core/history.js, PNG
// export through core/render-canvas.js.
//
// What is specific to this tool:
//   * BACKGROUND drop  -> image layer stretched to the full frame.
//   * SUBJECT drop     -> decoded to raw pixels; core/keying.js keys it
//     (chroma plane or corner flood), and the keyed result becomes its own
//     image layer at ~40% width right of center, draggable like any layer.
//     Keying re-applies live on every mode/preset/slider change.
//   * SPLIT preset     -> background full frame, subject right half (tilted
//     -4deg: the engine renders `rot` in both DOM and canvas), and a big
//     brand text over each half ({brand.name} / {brand.tagline} resolve at
//     render time from the store).
//
// Plain ES module: no build step, no network, DOM built with
// document.createElement exactly like main.js, styles scoped under .th-* /
// #th-stage and injected as <style id="thumb-styles">.

import { registerTool, emitStatus } from '../main.js';
import * as brand from '../store/brand.js';
import { on as busOn } from '../core/bus.js';
import { push as histPush, undo as histUndo, redo as histRedo } from '../core/history.js';
import { newLayer, sortLayers, cloneLayers, layerBox } from '../core/layers.js';
import { renderDOM } from '../core/render-dom.js';
import { imagesReady, exportPNG } from '../core/render-canvas.js';
import { keyChroma, floodFromCorners, toCanvasData } from '../core/keying.js';

// ---- constants -----------------------------------------------------------

const DESIGN_W = 1280;
const DESIGN_H = 720;
const MOVE_THRESHOLD = 0.0025; // pointer travel (fractions) before a press counts as a drag
const ICONS = { text: 'T', image: '\u25A3', bars: '\u25AC', rect: '\u25A2' };
const GREEN_KEY = [0, 177, 64]; // 0x00B140 — classic chroma green
const BLUE_KEY = [0, 71, 187];  // 0x0047BB — classic chroma blue

// ---- scoped styles -------------------------------------------------------

const CSS = `
/* Thumbnail tool — every rule scoped under .th-* / #th-stage. */
.th-toolbar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 14px; }
.th-toolbar .panel-title { margin: 0 14px 0 0; }
.th-toolbar select, .th-key select {
  background: var(--panel-2); color: var(--text);
  border: 1px solid var(--border); border-radius: 7px; padding: 5px 8px; font: inherit;
}
.th-main { display: grid; grid-template-columns: 252px minmax(0, 1fr) 272px; gap: 14px; align-items: start; }
@media (max-width: 1240px) {
  .th-main { grid-template-columns: 210px minmax(0, 1fr) 240px; gap: 10px; }
}
@media (max-width: 980px) {
  .th-main { grid-template-columns: 1fr; }
  .th-center { order: -1; }
}
.th-col { background: var(--panel); border: 1px solid var(--border); border-radius: 10px; padding: 12px 14px 14px; }
.th-center { display: flex; flex-direction: column; min-width: 0; }
.th-section-label {
  font-size: 10px; font-weight: 600; letter-spacing: 0.12em;
  color: var(--muted); margin: 0 0 8px;
}
.th-col .th-section-label + .th-section-label { margin-top: 16px; }
.th-btn {
  background: var(--panel-2); color: var(--text);
  border: 1px solid var(--border); border-radius: 7px;
  padding: 5px 10px; font-size: 12.5px; font-family: inherit; cursor: pointer;
  white-space: nowrap;
}
.th-btn:hover { border-color: var(--accent); color: #fff; background: var(--accent-dim); }
.th-btn.th-danger:hover { color: var(--accent); }
.th-btn.th-armed { border-color: var(--accent); color: #fff; background: var(--accent-dim); }
.th-key-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin: 8px 0; }
.th-swatch {
  width: 22px; height: 22px; flex: none; border: 1px solid var(--border);
  border-radius: 5px; display: inline-block; vertical-align: middle;
}
.th-note { font-size: 11.5px; color: var(--muted); margin: 8px 0 2px; line-height: 1.45; }
.th-subj-canvas {
  width: 100%; height: auto; display: block; margin: 8px 0 4px;
  border: 1px solid var(--border); border-radius: 6px; background: #000;
}
.th-subj-canvas.th-picking { cursor: crosshair; outline: 2px dashed var(--accent); outline-offset: 1px; }
.th-drop-hint { font-size: 11px; color: var(--muted); margin: 4px 0 8px; }
.th-slider-row {
  display: grid; grid-template-columns: 46px 1fr 38px; gap: 8px;
  align-items: center; margin: 6px 0; font-size: 12px;
}
.th-slider-row > label { color: var(--muted); }
.th-slider-row input[type="range"] { width: 100%; accent-color: var(--accent); }
.th-val {
  color: var(--muted); font-size: 11px; font-variant-numeric: tabular-nums;
  text-align: right;
}
.th-layers { display: flex; flex-direction: column; gap: 2px; }
.th-layer-row {
  display: flex; align-items: center; gap: 6px; padding: 4px 7px;
  border: 1px solid transparent; border-radius: 6px; cursor: pointer;
}
.th-layer-row:hover { background: var(--panel-2); }
.th-layer-row.sel { border-color: var(--accent); background: var(--accent-dim); }
.th-icon { width: 16px; flex: none; text-align: center; font-size: 11px; color: var(--muted); }
.th-preview {
  flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis;
  white-space: nowrap; font-size: 12px;
}
.th-mini {
  background: none; border: none; color: var(--muted); font-size: 10px;
  font-family: inherit; padding: 1px 4px; border-radius: 4px; cursor: pointer; flex: none;
}
.th-mini:hover { color: #fff; background: var(--panel-2); }
.th-empty { color: var(--muted); font-size: 12px; padding: 6px 2px; }
.th-stage-wrap {
  position: relative; overflow: hidden;
  border: 1px solid var(--border); border-radius: 8px; margin-bottom: 10px;
}
.th-stage { transform-origin: 0 0; background: #000; cursor: crosshair; }
.th-stage > div { cursor: move; }
.th-stage > .sel {
  outline: 2px dashed #ffffff; outline-offset: 1px;
  box-shadow: 0 0 0 3px rgba(0, 0, 0, 0.45);
}
.th-inline { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
.th-exports { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.th-exports .th-section-label { margin: 0 6px 0 0; }
.th-props { display: flex; flex-direction: column; }
.th-prop {
  display: grid; grid-template-columns: 64px 1fr auto; gap: 8px;
  align-items: center; margin: 6px 0; font-size: 12.5px;
}
.th-prop > label { color: var(--muted); font-size: 12px; }
.th-prop input[type="range"] { width: 100%; accent-color: var(--accent); }
.th-prop input[type="color"] {
  width: 42px; height: 24px; padding: 0; border: 1px solid var(--border);
  border-radius: 5px; background: var(--bg); cursor: pointer; justify-self: start;
}
.th-prop input[type="number"] {
  background: var(--bg); color: var(--text); border: 1px solid var(--border);
  border-radius: 6px; padding: 3px 6px; font: inherit; width: 64px;
}
.th-prop select {
  background: var(--panel-2); color: var(--text); border: 1px solid var(--border);
  border-radius: 6px; padding: 3px 6px; font: inherit;
}
.th-prop input[type="checkbox"] { accent-color: var(--accent); justify-self: start; }
.th-prop textarea {
  grid-column: 2 / -1; background: var(--bg); color: var(--text);
  border: 1px solid var(--border); border-radius: 6px; padding: 6px 8px;
  font: inherit; font-size: 12.5px; resize: vertical; min-height: 44px;
}
.th-prop textarea::placeholder { color: var(--muted); }
.th-props-footer { margin-top: 12px; display: flex; gap: 6px; }
.th-hidden { display: none; }
`;

function ensureStyles() {
  if (document.getElementById('thumb-styles')) return;
  const style = document.createElement('style');
  style.id = 'thumb-styles';
  style.textContent = CSS;
  document.head.appendChild(style);
}

// ---- tiny DOM helpers (createElement only, like main.js) ------------------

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

function option(value, text) {
  const o = el('option', null, text);
  o.value = value;
  return o;
}

function hex6(c) {
  return typeof c === 'string' && /^#[0-9a-fA-F]{6}/.test(c) ? c.slice(0, 7) : '#ffffff';
}
function rgbHex(rgb) {
  return '#' + rgb.map((v) => String(Math.max(0, Math.min(255, Math.round(v))).toString(16)).padStart(2, '0')).join('');
}
function clamp01(v) { return Math.max(0, Math.min(1, v)); }
function fmt(v) { return String(Math.round(v * 1000) / 1000); }

// ---- the tool ------------------------------------------------------------

function buildThumb(panel) {
  ensureStyles();

  // -- state --------------------------------------------------------------
  let layers = [];
  let selId = null;
  let drag = null;
  let geomRefs = {}; // x/y range inputs in the props panel (synced while dragging)

  let subject = null;   // { raw: {data,width,height}, layerId } once a subject loads
  let bgLayerId = null; // full-frame background layer
  let armed = false;    // eyedropper: next click on the subject canvas picks

  const key = {
    mode: 'chroma',      // 'off' | 'chroma' | 'wall'
    rgb: [...GREEN_KEY], // chroma key color
    t1: 30,              // chroma: fully-transparent distance
    t2: 60,              // chroma: fully-opaque distance
    tol: 40,             // wall: flood tolerance
  };

  // -- listener bookkeeping: everything on window/document removes itself
  //    once this panel is no longer connected (the router wipes #panel). --
  const root = el('div', 'th-root');
  const bound = [];
  function bind(target, type, fn) {
    target.addEventListener(type, fn);
    bound.push([target, type, fn]);
  }
  function stillMounted() {
    if (root.isConnected) return true;
    for (const [target, type, fn] of bound) target.removeEventListener(type, fn);
    bound.length = 0;
    return false;
  }

  // ---- toolbar -----------------------------------------------------------
  const toolbar = el('div', 'th-toolbar');
  toolbar.appendChild(el('h1', 'panel-title', 'Thumbnail'));

  const undoBtn = btn('th-btn', '\u21B6 undo', doUndo, 'undo (ctrl/cmd+z)');
  undoBtn.id = 'th-undo';
  toolbar.appendChild(undoBtn);
  const redoBtn = btn('th-btn', '\u21B7 redo', doRedo, 'redo (ctrl/cmd+shift+z or ctrl+y)');
  redoBtn.id = 'th-redo';
  toolbar.appendChild(redoBtn);

  // ---- main 3-column grid ------------------------------------------------
  const main = el('div', 'th-main');

  // == left column: background + subject + keying ==
  const left = el('div', 'th-col');

  left.appendChild(el('div', 'th-section-label', 'BACKGROUND'));
  const bgBtn = btn('th-btn', '+ background image', () => bgInput.click(),
    'gameplay still or photo, stretched to the full 1280\u00D7720 frame');
  bgBtn.id = 'th-bg-btn';
  left.appendChild(bgBtn);
  left.appendChild(el('div', 'th-drop-hint', 'Gameplay still or photo \u2014 fills the whole 1280\u00D7720 frame.'));

  left.appendChild(el('div', 'th-section-label', 'SUBJECT'));
  const subjBtn = btn('th-btn', '+ subject image', () => subjInput.click(),
    'webcam still or any subject; keyed on load, re-keyed live');
  subjBtn.id = 'th-subj-btn';
  left.appendChild(subjBtn);

  const subjCanvas = document.createElement('canvas');
  subjCanvas.id = 'th-subj-canvas';
  subjCanvas.title = 'raw subject \u2014 arm the eyedropper, then click a pixel to key on it';
  subjCanvas.addEventListener('click', onSubjCanvasClick);
  subjCanvas.className = 'th-subj-canvas';
  subjCanvas.width = 2; // 2x2 black until a subject loads
  subjCanvas.height = 2;
  left.appendChild(subjCanvas);

  // key mode select
  const modeRow = el('div', 'th-key-row');
  modeRow.appendChild(el('label', null, 'key'));
  const modeSelect = document.createElement('select');
  modeSelect.id = 'th-mode';
  modeSelect.title = 'how the subject backdrop is removed';
  modeSelect.appendChild(option('off', 'off \u2014 no key'));
  modeSelect.appendChild(option('chroma', 'chroma \u2014 green/blue screen'));
  modeSelect.appendChild(option('wall', 'wall \u2014 plain background'));
  modeSelect.value = key.mode;
  modeSelect.addEventListener('change', () => {
    key.mode = modeSelect.value;
    renderKeyControls();
    if (subject) { applyKey(); commit(); }
    emitStatus('thumb: key mode "' + key.mode + '"', 'ok');
  });
  modeRow.appendChild(modeSelect);
  left.appendChild(modeRow);

  // key controls (rebuilt per mode) + the static AI note
  const keyControls = el('div');
  keyControls.id = 'th-key-controls';
  left.appendChild(keyControls);
  const aiNote = el('div', 'th-note', 'AI cutout: not in this build.');
  aiNote.id = 'th-ai-note';
  left.appendChild(aiNote);

  // hidden file inputs
  const bgInput = document.createElement('input');
  bgInput.type = 'file';
  bgInput.accept = 'image/*';
  bgInput.className = 'th-hidden';
  bgInput.id = 'th-bg-input';
  bgInput.addEventListener('change', () => {
    const file = bgInput.files && bgInput.files[0];
    bgInput.value = '';
    if (!file) return;
    loadBackground(file);
  });
  left.appendChild(bgInput);

  const subjInput = document.createElement('input');
  subjInput.type = 'file';
  subjInput.accept = 'image/*';
  subjInput.className = 'th-hidden';
  subjInput.id = 'th-subj-input';
  subjInput.addEventListener('change', () => {
    const file = subjInput.files && subjInput.files[0];
    subjInput.value = '';
    if (!file) return;
    loadSubject(file);
  });
  left.appendChild(subjInput);

  // == center column: layout row, stage, exports ==
  const center = el('div', 'th-col th-center');

  const layoutRow = el('div', 'th-inline');
  layoutRow.appendChild(el('label', null, 'layout'));
  const splitBtn = btn('th-btn', 'SPLIT', applySplit,
    'background full frame, subject on the right half (tilted), brand text over each half');
  splitBtn.id = 'th-split';
  layoutRow.appendChild(splitBtn);
  const clearBtn = btn('th-btn', 'clear', () => {
    layers = [];
    selId = null;
    bgLayerId = null;
    if (subject) subject.layerId = null;
    commit();
    renderAll();
    emitStatus('thumb: cleared', 'ok');
  }, 'remove every layer (files stay loaded)');
  clearBtn.id = 'th-clear';
  layoutRow.appendChild(clearBtn);
  center.appendChild(layoutRow);

  const stageWrap = el('div', 'th-stage-wrap');
  const stage = el('div', 'th-stage');
  stage.id = 'th-stage';
  stage.style.background = '#000';
  stageWrap.appendChild(stage);
  center.appendChild(stageWrap);

  const exportRow = el('div', 'th-exports');
  exportRow.appendChild(el('div', 'th-section-label', 'EXPORT'));
  const exportBtn = btn('th-btn', 'PNG 1280\u00D7720', doExport, 'download the thumbnail as PNG');
  exportBtn.id = 'th-export';
  exportRow.appendChild(exportBtn);
  center.appendChild(exportRow);

  // == right column: layers + props ==
  const right = el('div', 'th-col');
  right.appendChild(el('div', 'th-section-label', 'LAYERS'));
  const listBox = el('div', 'th-layers');
  listBox.id = 'th-layers';
  right.appendChild(listBox);
  right.appendChild(el('div', 'th-section-label', 'SELECTED LAYER'));
  const propsBox = el('div', 'th-props');
  right.appendChild(propsBox);

  main.appendChild(left);
  main.appendChild(center);
  main.appendChild(right);
  root.appendChild(toolbar);
  root.appendChild(main);
  panel.appendChild(root);

  // ---- subject + background loading ---------------------------------------

  function loadBackground(file) {
    const reader = new FileReader();
    reader.onerror = () => emitStatus('thumb: could not read background file', 'err');
    reader.onload = () => {
      const url = String(reader.result);
      let l = layers.find((x) => x.id === bgLayerId);
      if (!l) {
        l = Object.assign(newLayer('image'), { fit: 'cover' });
        bgLayerId = l.id;
        layers.push(l);
      }
      Object.assign(l, { src: url, x: 0.5, y: 0.5, w: 1, h: 1, z: -10 });
      commit();
      renderAll();
      emitStatus('thumb: background set \u2014 full frame', 'ok');
    };
    reader.readAsDataURL(file);
  }

  function loadSubject(file) {
    const reader = new FileReader();
    reader.onerror = () => emitStatus('thumb: could not read subject file', 'err');
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => emitStatus('thumb: could not decode subject image', 'err');
      img.onload = () => {
        // raw pixels into the subject canvas (also the eyedropper surface)
        subjCanvas.width = img.naturalWidth;
        subjCanvas.height = img.naturalHeight;
        const ctx = subjCanvas.getContext('2d');
        ctx.clearRect(0, 0, subjCanvas.width, subjCanvas.height);
        ctx.drawImage(img, 0, 0);
        subject = {
          raw: ctx.getImageData(0, 0, subjCanvas.width, subjCanvas.height),
          layerId: subject ? subject.layerId : null,
        };
        applyKey();     // keys (or passes through) on load, per the current mode
        commit();
        emitStatus(
          'thumb: subject ' + subjCanvas.width + 'x' + subjCanvas.height +
          ' \u2014 key "' + key.mode + '" applied', 'ok');
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  }

  // ---- keying -------------------------------------------------------------

  // Runs the current key over the raw subject and refreshes its layer.
  // Called on subject load and on every mode/preset/slider change.
  function applyKey() {
    if (!subject) return;
    let out = subject.raw; // ImageData already matches the {data,width,height} shape
    if (key.mode === 'chroma') out = keyChroma(subject.raw, key.rgb, key.t1, key.t2);
    else if (key.mode === 'wall') out = floodFromCorners(subject.raw, key.tol);

    const work = document.createElement('canvas');
    work.width = out.width;
    work.height = out.height;
    const wctx = work.getContext('2d');
    wctx.clearRect(0, 0, work.width, work.height);
    wctx.putImageData(toCanvasData(out), 0, 0);
    const url = work.toDataURL('image/png');
    upsertSubjectLayer(url);
    renderStage();
    renderList();
  }

  function upsertSubjectLayer(url) {
    let l = layers.find((x) => x.id === (subject && subject.layerId));
    if (l) {
      l.src = url; // re-key: keep position/size/rotation, swap pixels only
      return;
    }
    // ~40% frame width right of center, height keeps the subject's aspect
    const rw = subject.raw.width, rh = subject.raw.height;
    let w = 0.4;
    let h = w * (rh / rw) * (DESIGN_W / DESIGN_H);
    if (h > 0.96) {
      h = 0.96;
      w = h * (rw / rh) * (DESIGN_H / DESIGN_W);
    }
    l = Object.assign(newLayer('image'), { fit: 'contain', src: url, x: 0.75, y: 0.5, w, h });
    const maxZ = layers.reduce((m, x) => Math.max(m, x.z ?? 0), -1);
    l.z = maxZ + 1;
    subject.layerId = l.id;
    layers.push(l);
    select(l.id);
  }

  function pickPreset(rgb, label) {
    key.rgb = [...rgb];
    renderKeyControls(); // refresh swatch + label
    if (subject) { applyKey(); commit(); }
    emitStatus('thumb: ' + label + ' key ' + rgbHex(key.rgb), 'ok');
  }

  function onSubjCanvasClick(e) {
    if (!stillMounted()) return;
    if (!armed || !subject) return;
    const r = subjCanvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(subjCanvas.width - 1,
      Math.floor(((e.clientX - r.left) / r.width) * subjCanvas.width)));
    const y = Math.max(0, Math.min(subjCanvas.height - 1,
      Math.floor(((e.clientY - r.top) / r.height) * subjCanvas.height)));
    const px = subjCanvas.getContext('2d').getImageData(x, y, 1, 1).data;
    key.rgb = [px[0], px[1], px[2]];
    setArmed(false);
    renderKeyControls();
    applyKey();
    commit();
    emitStatus('thumb: picked key rgb(' + key.rgb.join(', ') + ') at (' + x + ',' + y + ')', 'ok');
  }

  function setArmed(on) {
    armed = on && !!subject;
    const eyeBtn = document.getElementById('th-eyedrop');
    if (eyeBtn) eyeBtn.classList.toggle('th-armed', armed);
    subjCanvas.classList.toggle('th-picking', armed);
  }

  // Key controls rebuilt per mode; sliders re-apply live on 'input' and
  // commit a history entry on 'change'.
  function renderKeyControls() {
    keyControls.replaceChildren();
    if (key.mode === 'chroma') {
      const row = el('div', 'th-key-row');
      const green = btn('th-btn', 'green', () => pickPreset(GREEN_KEY, 'green'), 'preset key 0x00B140');
      green.id = 'th-green';
      const blue = btn('th-btn', 'blue', () => pickPreset(BLUE_KEY, 'blue'), 'preset key 0x0047BB');
      blue.id = 'th-blue';
      const eye = btn('th-btn', '\u25CE eyedropper', () => {
        if (!subject) {
          emitStatus('thumb: load a subject first', 'warn');
          return;
        }
        setArmed(!armed);
        emitStatus(armed ? 'thumb: click the subject image to pick the key color' : 'thumb: eyedropper off', 'ok');
      }, 'pick the key color from one pixel of the subject');
      eye.id = 'th-eyedrop';
      if (armed) eye.classList.add('th-armed');
      const swatch = el('span', 'th-swatch');
      swatch.id = 'th-swatch';
      swatch.style.background = rgbHex(key.rgb);
      swatch.title = 'current key color';
      const label = el('span', 'th-val', 'rgb(' + key.rgb.join(', ') + ')');
      label.id = 'th-key-label';
      row.appendChild(green);
      row.appendChild(blue);
      row.appendChild(eye);
      row.appendChild(swatch);
      row.appendChild(label);
      keyControls.appendChild(row);

      keyControls.appendChild(el('div', 'th-note',
        'Chroma key: picks the backdrop color and makes it transparent. Softness ramps the edge.'));

      keyControls.appendChild(keySlider('th-t1', 't1', 't1', 0, 100, 1));
      keyControls.appendChild(keySlider('th-t2', 't2', 't2', 0, 200, 1));
    } else if (key.mode === 'wall') {
      keyControls.appendChild(el('div', 'th-note',
        'Plain wall: floods from the corners and keys the wall color. Needs a flat, evenly lit wall.'));
      keyControls.appendChild(keySlider('th-tol', 'tolerance', 'tol', 1, 150, 1));
    } else {
      keyControls.appendChild(el('div', 'th-note',
        'Key off: the subject image is used exactly as loaded.'));
    }
  }

  function keySlider(id, labelText, field, min, max, step) {
    const row = el('div', 'th-slider-row');
    const input = document.createElement('input');
    input.type = 'range';
    input.id = id;
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(key[field]);
    const val = el('span', 'th-val', key[field]);
    input.addEventListener('input', () => {
      key[field] = Number(input.value);
      val.textContent = String(key[field]);
      applyKey(); // live re-apply while dragging
    });
    input.addEventListener('change', () => commit());
    row.appendChild(el('label', null, labelText));
    row.appendChild(input);
    row.appendChild(val);
    return row;
  }

  // ---- SPLIT preset --------------------------------------------------------

  function applySplit() {
    // background: the loaded image, or a dark rect placeholder, full frame
    let bg = layers.find((x) => x.id === bgLayerId);
    if (!bg) {
      bg = Object.assign(newLayer('rect'), { fill: '#101014', radius: 0 });
      bgLayerId = bg.id;
      layers.push(bg);
    }
    Object.assign(bg, { x: 0.5, y: 0.5, w: 1, h: 1, z: -10 });

    // subject: right half, slightly tilted (the engine renders rot in both
    // DOM and canvas, so the tilt survives the PNG export)
    const subj = layers.find((x) => x.id === (subject && subject.layerId));
    if (subj && subject) {
      const rw = subject.raw.width, rh = subject.raw.height;
      let w = 0.5;
      let h = w * (rh / rw) * (DESIGN_W / DESIGN_H);
      if (h > 0.92) {
        h = 0.92;
        w = h * (rw / rh) * (DESIGN_H / DESIGN_W);
      }
      Object.assign(subj, { x: 0.75, y: 0.5, w, h, rot: -4 });
    }

    // big brand texts over each half (placeholders resolve at render time
    // from brand.get()); re-running SPLIT replaces the previous pair
    layers = layers.filter((x) => !x.splitTag);
    const leftText = Object.assign(newLayer('text'), {
      text: '{brand.name}', size: 0.14, align: 'center', fill: '#ffffff',
      x: 0.25, y: 0.42, w: 0.46, h: 0.5, z: 50, splitTag: 'left',
    });
    const rightText = Object.assign(newLayer('text'), {
      text: '{brand.tagline}', size: 0.045, align: 'center', accent: true,
      x: 0.75, y: 0.9, w: 0.46, h: 0.14, z: 51, splitTag: 'right',
    });
    layers.push(leftText, rightText);

    selId = null;
    commit();
    renderAll();
    emitStatus('thumb: split preset \u2014 2 halves, brand text over each', 'ok');
  }

  // ---- rendering -----------------------------------------------------------

  function renderStage() {
    renderDOM(layers, { w: DESIGN_W, h: DESIGN_H, brand: brand.get() }, stage, { editable: true });
    for (const child of stage.children) {
      if (child.dataset.layerId === selId) child.classList.add('sel');
    }
  }

  function previewOf(l) {
    if (l.type === 'text') return l.text || '(empty text)';
    if (l.type === 'image') return 'image \u00B7 ' + (l.fit || 'cover');
    if (l.id === bgLayerId) return 'background ' + l.type;
    return (l.accent ? 'accent ' : '') + l.type + (l.fill ? ' ' + l.fill : '');
  }

  function renderList() {
    listBox.replaceChildren();
    const sorted = sortLayers(layers).reverse(); // topmost z first
    if (!sorted.length) {
      listBox.appendChild(el('div', 'th-empty',
        'No layers yet \u2014 drop a background and a subject, or hit SPLIT.'));
      return;
    }
    for (const l of sorted) {
      const rowEl = el('div', 'th-layer-row' + (l.id === selId ? ' sel' : ''));
      rowEl.appendChild(el('span', 'th-icon', ICONS[l.type] || '?'));
      rowEl.appendChild(el('span', 'th-preview', previewOf(l)));
      rowEl.title = previewOf(l);
      rowEl.addEventListener('click', () => select(l.id));
      rowEl.appendChild(btn('th-mini', '\u25B2', (ev) => { ev.stopPropagation(); moveZ(l.id, +1); }, 'raise'));
      rowEl.appendChild(btn('th-mini', '\u25BC', (ev) => { ev.stopPropagation(); moveZ(l.id, -1); }, 'lower'));
      rowEl.appendChild(btn('th-mini', '\u2715', (ev) => { ev.stopPropagation(); removeLayer(l.id); }, 'delete layer'));
      listBox.appendChild(rowEl);
    }
  }

  function renderProps() {
    geomRefs = {};
    propsBox.replaceChildren();
    const l = layers.find((x) => x.id === selId);
    if (!l) {
      propsBox.appendChild(el('div', 'th-empty',
        'Click a layer on the stage (or in the list) to edit it here.'));
      return;
    }
    propsBox.appendChild(el('div', 'th-section-label', l.type.toUpperCase() + ' \u00B7 ' + l.id));

    // Same wiring rule as the overlay tool: 'input' updates live,
    // 'change' commits a history entry.
    function wire(ctrl, apply) {
      ctrl.addEventListener('input', () => {
        apply(ctrl);
        renderStage();
        renderList();
      });
      ctrl.addEventListener('change', () => {
        apply(ctrl);
        commit();
      });
    }
    function row(labelText, control, valueEl) {
      const r = el('div', 'th-prop');
      r.appendChild(el('label', null, labelText));
      r.appendChild(control);
      r.appendChild(valueEl || el('span', 'th-val', ''));
      propsBox.appendChild(r);
    }
    function rangeRow(labelText, field, min, max, step) {
      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      input.value = String(l[field] ?? 0);
      const val = el('span', 'th-val', fmt(Number(input.value)));
      wire(input, (c) => {
        l[field] = Number(c.value);
        val.textContent = fmt(l[field]);
      });
      row(labelText, input, val);
      return { input, val };
    }

    if (l.type === 'text') {
      const ta = document.createElement('textarea');
      ta.rows = 2;
      ta.value = l.text ?? '';
      ta.placeholder = 'placeholders: {brand.name} {brand.tagline}';
      wire(ta, (c) => { l.text = c.value; });
      row('text', ta);

      const align = document.createElement('select');
      for (const v of ['left', 'center', 'right']) align.appendChild(option(v, v));
      align.value = l.align ?? 'center';
      wire(align, (c) => { l.align = c.value; });
      row('align', align);
      rangeRow('size', 'size', 0.01, 0.3, 0.005);
    }
    if (l.type === 'image') {
      const fit = document.createElement('select');
      for (const v of ['cover', 'contain']) fit.appendChild(option(v, v));
      fit.value = l.fit ?? 'cover';
      wire(fit, (c) => { l.fit = c.value; });
      row('fit', fit);
    }
    if (l.type !== 'image') {
      const color = document.createElement('input');
      color.type = 'color';
      color.value = hex6(l.fill);
      wire(color, (c) => { l.fill = c.value; });
      row('fill', color);

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = !!l.accent;
      cb.title = 'use the brand accent color instead of fill';
      wire(cb, (c) => { l.accent = c.checked; });
      row('accent', cb);
    }

    geomRefs.x = rangeRow('x', 'x', 0, 1, 0.005);
    geomRefs.y = rangeRow('y', 'y', 0, 1, 0.005);
    geomRefs.w = rangeRow('w', 'w', 0, 1, 0.005);
    geomRefs.h = rangeRow('h', 'h', 0, 1, 0.005);
    rangeRow('rot', 'rot', -180, 180, 1);
    rangeRow('opacity', 'opacity', 0, 1, 0.01);

    const zIn = document.createElement('input');
    zIn.type = 'number';
    zIn.step = '1';
    zIn.value = String(l.z ?? 0);
    wire(zIn, (c) => {
      const n = Number(c.value);
      if (Number.isFinite(n)) l.z = n;
    });
    row('z', zIn);

    const foot = el('div', 'th-props-footer');
    foot.appendChild(btn('th-btn th-danger', '\u2715 delete layer', () => removeLayer(l.id), 'the Delete key works too'));
    propsBox.appendChild(foot);
  }

  function renderAll() {
    renderStage();
    renderList();
    renderProps();
  }

  // ---- history --------------------------------------------------------------

  function commit() {
    histPush(cloneLayers(layers));
  }
  function applyHist(fn, label) {
    const state = fn();
    if (!state) {
      emitStatus('thumb: nothing to ' + label, 'warn');
      return;
    }
    layers = state;
    selId = null;
    renderAll();
  }
  function doUndo() { applyHist(histUndo, 'undo'); }
  function doRedo() { applyHist(histRedo, 'redo'); }

  // ---- selection / mutation --------------------------------------------------

  function select(id) {
    selId = id;
    renderStage();
    renderList();
    renderProps();
  }
  function removeLayer(id) {
    layers = layers.filter((x) => x.id !== id);
    if (bgLayerId === id) bgLayerId = null;
    if (subject && subject.layerId === id) subject.layerId = null;
    if (selId === id) selId = null;
    commit();
    renderAll();
  }
  function moveZ(id, dir) {
    const asc = sortLayers(layers);
    const i = asc.findIndex((x) => x.id === id);
    const j = dir > 0 ? i + 1 : i - 1;
    if (i < 0 || j < 0 || j >= asc.length) return;
    const a = layers.find((x) => x.id === asc[i].id);
    const b = layers.find((x) => x.id === asc[j].id);
    const za = a.z ?? 0;
    const zb = b.z ?? 0;
    if (za === zb) {
      b.z = za;
      a.z = za + (dir > 0 ? 1 : -1);
    } else {
      a.z = zb;
      b.z = za;
    }
    commit();
    renderAll();
  }

  // ---- stage fit + pointer interactions ---------------------------------------

  function fitStage() {
    const availW = Math.max(160, stageWrap.clientWidth - 2);
    const availH = Math.max(140, window.innerHeight - 340);
    let s = Math.min(availW / DESIGN_W, availH / DESIGN_H, 1);
    if (!Number.isFinite(s) || s <= 0) s = 0.2;
    stage.style.transform = 'scale(' + s + ')';
    stageWrap.style.height = Math.round(DESIGN_H * s) + 'px';
  }

  function stagePoint(e) {
    const r = stage.getBoundingClientRect(); // already transform-scaled
    return { fx: (e.clientX - r.left) / r.width, fy: (e.clientY - r.top) / r.height };
  }
  function pickLayer(fx, fy) {
    const sorted = sortLayers(layers); // ascending z: topmost is last
    for (let i = sorted.length - 1; i >= 0; i--) {
      const b = layerBox(sorted[i]);
      if (fx >= b.x0 && fx <= b.x1 && fy >= b.y0 && fy <= b.y1) return sorted[i];
    }
    return null;
  }

  function onDown(e) {
    if (!stillMounted()) return;
    if (e.button > 0) return;
    const { fx, fy } = stagePoint(e);
    const hit = pickLayer(fx, fy);
    if (!hit) {
      select(null); // clicked bare stage: deselect
      return;
    }
    select(hit.id);
    drag = { id: hit.id, offX: hit.x - fx, offY: hit.y - fy, startFx: fx, startFy: fy, moved: false };
    try {
      stage.setPointerCapture(e.pointerId);
    } catch {
      // synthetic events carry no active pointer; window listeners cover it
    }
  }
  function onMove(e) {
    if (!drag || !stillMounted()) return;
    const { fx, fy } = stagePoint(e);
    if (!drag.moved) {
      if (Math.abs(fx - drag.startFx) < MOVE_THRESHOLD && Math.abs(fy - drag.startFy) < MOVE_THRESHOLD) return;
      drag.moved = true;
    }
    const l = layers.find((x) => x.id === drag.id);
    if (!l) {
      drag = null;
      return;
    }
    l.x = clamp01(fx + drag.offX);
    l.y = clamp01(fy + drag.offY);
    renderStage();
    if (geomRefs.x) {
      geomRefs.x.input.value = String(l.x);
      geomRefs.x.val.textContent = fmt(l.x);
    }
    if (geomRefs.y) {
      geomRefs.y.input.value = String(l.y);
      geomRefs.y.val.textContent = fmt(l.y);
    }
  }
  function onUp() {
    if (!drag) return;
    const wasMoved = drag.moved;
    drag = null;
    if (wasMoved) {
      commit(); // drag end = a committed mutation
      renderProps(); // refresh the x/y sliders to the landed position
    }
  }

  stage.addEventListener('pointerdown', onDown);
  stage.addEventListener('pointermove', onMove);
  stage.addEventListener('pointerup', onUp);
  stage.addEventListener('pointercancel', onUp);
  bind(window, 'pointermove', onMove);
  bind(window, 'pointerup', onUp);
  bind(window, 'resize', () => {
    if (!stillMounted()) return;
    fitStage();
  });
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => {
      if (!stillMounted()) { ro.disconnect(); return; }
      fitStage();
    });
    ro.observe(stageWrap);
  }

  // ---- keyboard: undo/redo, delete, escape -----------------------------------

  function typingTarget(e) {
    const t = e.target;
    if (!t || typeof t.tagName !== 'string') return false;
    if (t.isContentEditable) return true;
    if (t.tagName === 'TEXTAREA') return true;
    if (t.tagName === 'INPUT') {
      const ty = (t.getAttribute('type') || 'text').toLowerCase();
      return ['text', 'search', 'email', 'url', 'password', 'tel', 'number'].includes(ty);
    }
    return false;
  }
  function onKey(e) {
    if (!stillMounted()) return;
    const typing = typingTarget(e);
    const k = (e.key || '').toLowerCase();
    if ((e.ctrlKey || e.metaKey) && !e.altKey && k === 'z' && !typing) {
      e.preventDefault();
      if (e.shiftKey) doRedo();
      else doUndo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && k === 'y' && !typing) {
      e.preventDefault();
      doRedo();
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && !typing && selId) {
      e.preventDefault();
      removeLayer(selId);
      return;
    }
    if (e.key === 'Escape') {
      if (armed) setArmed(false);
      else select(null);
    }
  }
  bind(document, 'keydown', onKey);

  // ---- brand: placeholders re-resolve live -----------------------------------

  const offBrand = busOn('brand:changed', () => {
    if (!stillMounted()) {
      offBrand();
      return;
    }
    renderStage();
  });

  // ---- PNG export --------------------------------------------------------------

  async function doExport() {
    try {
      await imagesReady(layers);
      await exportPNG(layers, { w: DESIGN_W, h: DESIGN_H, brand: brand.get() },
        'backstage-thumb-1280x720.png');
      emitStatus('thumb: exported 1280\u00D7720 PNG', 'ok');
    } catch (err) {
      emitStatus('thumb: export failed \u2014 ' + (err && err.message ? err.message : err), 'err');
    }
  }

  // ---- boot --------------------------------------------------------------------

  renderKeyControls();
  commit(); // initial state, so undo() has something to step back to
  renderAll();
  fitStage();
  requestAnimationFrame(fitStage); // once layout/paint settles
  emitStatus('thumb: ready \u2014 drop a background, then a subject', 'ok');
}

registerTool('thumb', {
  title: 'Thumbnail',
  group: 'MAKE',
  mount(panel) {
    buildThumb(panel);
  },
});
