// SHOWDECK — Shared visual layer editor shell.
//
// Deduplicates Overlay, Scene, and Thumbnail editors while giving ALL THREE:
// - Drag-to-move with magnetic center/thirds snap guides (Alt disables snap)
// - 4-corner drag-to-resize handles on the selected layer
// - Arrow-key nudging (1% / Shift = 0.1%), wheel scaling, Cmd/Ctrl+D duplicate
// - Text FX controls (outline stroke width & color, drop shadow, pill backdrop)
// - Optional 16:9 / 9:16 vertical stage toggle + TikTok safe-zone guide

import * as brand from '../store/brand.js';
import { on as busOn } from './bus.js';
import { push as histPush, undo as histUndo, redo as histRedo } from './history.js';
import { newLayer, sortLayers, cloneLayers, layerBox } from './layers.js';
import { renderDOM, setLayerGeometry } from './render-dom.js';
import { exportPNG } from './render-canvas.js';

const ICONS = { text: 'T', image: '\u25A3', bars: '\u25AC', rect: '\u25A2' };
const MOVE_THRESHOLD = 0.0025;
const NUDGE_STEP = 0.01;
const NUDGE_STEP_FINE = 0.001;
const WHEEL_FACTOR = 1.03;
const WHEEL_COMMIT_MS = 300;
const SNAP_POINTS = [0.5, 1 / 3, 2 / 3];
const SNAP_THRESH = 0.012;

function ensureStyles() {
  if (document.getElementById('ed-shell-styles')) return;
  const style = document.createElement('style');
  style.id = 'ed-shell-styles';
  style.textContent = `
.ed-toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 14px; }
.ed-toolbar .panel-title { margin: 0 12px 0 0; }
.ed-toolbar select, .ed-inline select {
  background: var(--panel-2); color: var(--text);
  border: 1px solid var(--border); border-radius: 7px; padding: 5px 8px; font: inherit; font-size: 12.5px;
}
.ed-main { display: grid; grid-template-columns: 220px minmax(0, 1fr) 290px; gap: 14px; align-items: start; }
@media (max-width: 1240px) { .ed-main { grid-template-columns: 185px minmax(0, 1fr) 250px; gap: 10px; } }
@media (max-width: 980px) {
  .ed-main { grid-template-columns: 1fr; }
  .ed-center { order: -1; }
}
.ed-col { background: var(--panel); border: 1px solid var(--border); border-radius: 12px; padding: 13px 15px 15px; min-width: 0; box-shadow: var(--card-shadow); }
.ed-center { display: flex; flex-direction: column; min-width: 0; }
.ed-section-label {
  font-family: var(--font-mono); font-size: 9.5px; font-weight: 700; letter-spacing: 0.14em;
  color: var(--muted); margin: 0 0 8px; text-transform: uppercase;
}
.ed-col .ed-section-label + .ed-section-label,
.ed-gap-top { margin-top: 14px; }
.ed-palette { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 14px; }
.ed-btn {
  background: var(--panel-2); color: var(--text);
  border: 1px solid var(--border); border-radius: 7px;
  padding: 5px 10px; font-size: 12.5px; font-family: inherit; cursor: pointer;
  white-space: nowrap;
}
.ed-btn:hover { border-color: var(--accent); color: #fff; background: var(--accent-dim); }
.ed-btn.active { border-color: var(--accent); color: #fff; background: var(--accent-dim); font-weight: 600; }
.ed-btn.ed-danger:hover { color: var(--accent); }
.ed-layers { display: flex; flex-direction: column; gap: 2px; margin-bottom: 12px; }
.ed-layer-row {
  display: flex; align-items: center; gap: 6px; padding: 4px 7px;
  border: 1px solid transparent; border-radius: 6px; cursor: pointer;
}
.ed-layer-row:hover { background: var(--panel-2); }
.ed-layer-row.sel { border-color: var(--accent); background: var(--accent-dim); }
.ed-icon { width: 16px; flex: none; text-align: center; font-size: 11px; color: var(--muted); }
.ed-preview {
  flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis;
  white-space: nowrap; font-size: 12px;
}
.ed-mini {
  background: none; border: none; color: var(--muted); font-size: 10px;
  font-family: inherit; padding: 1px 4px; border-radius: 4px; cursor: pointer; flex: none;
}
.ed-mini:hover { color: #fff; background: var(--panel-2); }
.ed-empty { color: var(--muted); font-size: 12px; padding: 6px 2px; line-height: 1.45; }
.ed-inline { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
.ed-inline > label { font-size: 11px; color: var(--muted); }
.ed-inline input[type="text"] {
  background: var(--bg); color: var(--text); border: 1px solid var(--border);
  border-radius: 6px; padding: 4px 8px; font: inherit; font-size: 12.5px; width: 130px;
}
.ed-stage-outer {
  display: flex; justify-content: center; margin-bottom: 12px;
  padding: 14px; border-radius: 10px; border: 1px solid var(--border);
  background-color: #090a0e;
  background-image: radial-gradient(rgba(255, 255, 255, 0.085) 1px, transparent 1px);
  background-size: 16px 16px;
}
.ed-stage-wrap {
  position: relative; overflow: hidden; width: 100%;
  border: 1px solid rgba(255, 255, 255, 0.14); border-radius: 8px; background: #000;
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.55);
}
.ed-stage-wrap.vertical { max-width: 340px; }
.ed-stage { transform-origin: 0 0; background: #000; cursor: crosshair; }
.ed-stage > div { cursor: move; }
.ed-stage > .sel {
  outline: 2px dashed #ffffff; outline-offset: 1px;
  box-shadow: 0 0 0 3px rgba(0, 0, 0, 0.45);
}

/* Overlay chrome inside stage-wrap (handles, snap guides, safe zone) */
.ed-overlay-layer {
  position: absolute; inset: 0; pointer-events: none; z-index: 30;
}
.ed-handle {
  position: absolute; width: 12px; height: 12px; margin: -6px 0 0 -6px;
  background: #ffffff; border: 2px solid var(--accent); border-radius: 3px;
  pointer-events: auto; box-shadow: 0 1px 4px rgba(0,0,0,0.6);
}
.ed-handle[data-corner="nw"] { cursor: nwse-resize; }
.ed-handle[data-corner="se"] { cursor: nwse-resize; }
.ed-handle[data-corner="ne"] { cursor: nesw-resize; }
.ed-handle[data-corner="sw"] { cursor: nesw-resize; }
.ed-guide {
  position: absolute; background: rgba(56, 189, 248, 0.9);
  box-shadow: 0 0 6px rgba(56, 189, 248, 0.7);
  display: none;
}
.ed-guide-x { top: 0; bottom: 0; width: 1px; }
.ed-guide-y { left: 0; right: 0; height: 1px; }
.ed-sz-box {
  position: absolute; pointer-events: none;
  border: 1.5px dashed rgba(255, 209, 102, 0.75);
  background: rgba(255, 209, 102, 0.12);
  color: #ffd166; font-size: 9.5px; font-weight: 700;
  display: flex; align-items: center; justify-content: center; letter-spacing: 0.05em;
}

.ed-exports { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.ed-exports .ed-section-label { margin: 0 6px 0 0; }
.ed-props { display: flex; flex-direction: column; }
.ed-prop {
  display: grid; grid-template-columns: 74px 1fr auto; gap: 8px;
  align-items: center; margin: 5px 0; font-size: 12.5px;
}
.ed-prop > label { color: var(--muted); font-size: 12px; }
.ed-prop input[type="range"] { width: 100%; accent-color: var(--accent); }
.ed-prop input[type="color"] {
  width: 38px; height: 24px; padding: 0; border: 1px solid var(--border);
  border-radius: 5px; background: var(--bg); cursor: pointer; justify-self: start;
}
.ed-prop input[type="number"] {
  background: var(--bg); color: var(--text); border: 1px solid var(--border);
  border-radius: 6px; padding: 3px 6px; font: inherit; width: 64px;
}
.ed-prop select {
  background: var(--panel-2); color: var(--text); border: 1px solid var(--border);
  border-radius: 6px; padding: 3px 6px; font: inherit;
}
.ed-prop input[type="checkbox"] { accent-color: var(--accent); justify-self: start; }
.ed-prop textarea {
  grid-column: 2 / -1; background: var(--bg); color: var(--text);
  border: 1px solid var(--border); border-radius: 6px; padding: 6px 8px;
  font: inherit; font-size: 12.5px; resize: vertical; min-height: 44px;
}
.ed-val { color: var(--muted); font-size: 11px; font-variant-numeric: tabular-nums; min-width: 32px; text-align: right; }
.ed-props-footer { margin-top: 10px; display: flex; gap: 6px; flex-wrap: wrap; }
.ed-hint { font-size: 11px; color: var(--muted); margin-top: 8px; line-height: 1.4; }
.ed-hidden { display: none; }
`;
  document.head.appendChild(style);
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function btn(cls, text, onClick, title) {
  const b = el('button', cls, text);
  b.type = 'button';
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
function clamp01(v) { return Math.max(0, Math.min(1, v)); }
function fmt(v) { return String(Math.round(v * 1000) / 1000); }

/**
 * Pure snap helper (unit-testable): snaps a fraction value to center / thirds
 * when within threshold. Returns { value, guide: number | null }.
 */
export function snapFraction(v, threshold = SNAP_THRESH) {
  for (const pt of SNAP_POINTS) {
    if (Math.abs(v - pt) <= threshold) return { value: pt, guide: pt };
  }
  return { value: v, guide: null };
}

/**
 * Shared hidden file input + button pair for importing a JSON file.
 * Resets input.value before dispatching so re-selecting the same file works.
 */
export function createJsonFilePicker(onFile, label = 'Import JSON') {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'application/json,.json';
  input.className = 'ed-hidden';
  const button = btn('ed-btn', label, () => input.click());
  input.addEventListener('change', () => {
    const f = input.files && input.files[0];
    input.value = '';
    if (f) onFile(f);
  });
  return { button, input };
}

/**
 * Mount a full 3-column layer editor into `panel`.
 *
 * @param {HTMLElement} panel
 * @param {object} opts
 * @param {string} opts.title
 * @param {string} opts.toolName        prefix for status messages (e.g. 'overlay')
 * @param {object[]} [opts.initialLayers]
 * @param {boolean} [opts.allowVertical=true]  show 16:9 / 9:16 + safe-zone toggles
 * @param {boolean} [opts.showPalette=true]    show +text/+bar/+rect/+image in left col
 * @param {boolean} [opts.layersInRight=false] put layer list in right col (used by Thumb)
 * @param {() => void} [opts.onAfterChange]
 * @param {() => boolean} [opts.isModalOpen]   if true, editor yields Esc key
 * @param {(text: string, cls?: string) => void} opts.emitStatus
 */
export function mountLayerEditor(panel, opts) {
  ensureStyles();

  const toolName = opts.toolName || 'editor';
  const allowVertical = opts.allowVertical !== false;
  const showPalette = opts.showPalette !== false;
  const layersInRight = Boolean(opts.layersInRight);
  const emitStatus = opts.emitStatus || (() => {});

  let layers = cloneLayers(opts.initialLayers || []);
  let selId = null;
  let drag = null;
  let resize = null;
  let geomRefs = {};
  let aspect = '16:9'; // '16:9' | '9:16'
  let showSafeZone = false;
  let wheelTimer = null;

  function designDims() {
    return aspect === '9:16' ? { w: 720, h: 1280 } : { w: 1280, h: 720 };
  }

  const root = el('div', 'ed-root');
  const bound = [];
  function bind(target, type, fn, opt) {
    target.addEventListener(type, fn, opt);
    bound.push([target, type, fn, opt]);
  }
  let disposed = false;
  function unmount() {
    if (disposed) return;
    disposed = true;
    clearTimeout(wheelTimer);
    ro.disconnect();
    offBrand();
    for (const [target, type, fn, opt] of bound) target.removeEventListener(type, fn, opt);
    bound.length = 0;
    if (typeof opts.onUnmount === 'function') opts.onUnmount();
  }
  function stillMounted() {
    if (!root.isConnected) unmount();
    return !disposed;
  }

  // ---- Toolbar -----------------------------------------------------------
  const toolbar = el('div', 'ed-toolbar');
  toolbar.appendChild(el('h1', 'panel-title', opts.title || 'Editor'));
  const toolbarSlot = el('div', 'ed-inline');
  toolbarSlot.style.marginBottom = '0';
  toolbar.appendChild(toolbarSlot);

  const undoBtn = btn('ed-btn', '\u21B6 Undo', doUndo, 'Undo (Cmd/Ctrl+Z)');
  const redoBtn = btn('ed-btn', '\u21B7 Redo', doRedo, 'Redo (Cmd/Ctrl+Shift+Z)');
  const dupBtn = btn('ed-btn', 'Duplicate', duplicateSelected, 'Duplicate selected layer (Cmd/Ctrl+D)');
  toolbar.append(undoBtn, redoBtn, dupBtn);

  let aspect16Btn = null;
  let aspect9Btn = null;
  let szBtn = null;
  if (allowVertical) {
    aspect16Btn = btn('ed-btn active', '16:9', () => setAspect('16:9'), 'Horizontal 16:9 canvas');
    aspect9Btn = btn('ed-btn', '9:16 TikTok', () => setAspect('9:16'), 'Vertical 9:16 canvas');
    szBtn = btn('ed-btn', 'Safe zone', () => {
      showSafeZone = !showSafeZone;
      szBtn.classList.toggle('active', showSafeZone);
      renderOverlayChrome();
    }, 'Toggle TikTok LIVE safe-zone overlay');
    szBtn.style.display = 'none';
    toolbar.append(aspect16Btn, aspect9Btn, szBtn);
  }

  // ---- 3-Column Grid -----------------------------------------------------
  const main = el('div', 'ed-main');
  const left = el('div', 'ed-col');
  const center = el('div', 'ed-col ed-center');
  const right = el('div', 'ed-col');

  const leftTopSlot = el('div');
  left.appendChild(leftTopSlot);

  const imageInput = document.createElement('input');
  imageInput.type = 'file';
  imageInput.accept = 'image/*';
  imageInput.className = 'ed-hidden';
  imageInput.addEventListener('change', () => {
    const file = imageInput.files && imageInput.files[0];
    imageInput.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onerror = () => emitStatus(toolName + ': could not read image file', 'err');
    reader.onload = () => {
      addLayer(Object.assign(newLayer('image'), { src: String(reader.result), w: 0.35, h: 0.25 }));
      emitStatus(toolName + ': image layer added', 'ok');
    };
    reader.readAsDataURL(file);
  });
  left.appendChild(imageInput);

  if (showPalette) {
    left.appendChild(el('div', 'ed-section-label', 'ADD LAYER'));
    const palette = el('div', 'ed-palette');
    palette.append(
      btn('ed-btn', '+ text', () => addLayer(Object.assign(newLayer('text'), { text: 'NEW TEXT', w: 0.55, h: 0.1, strokeWidth: 4, shadow: true }))),
      btn('ed-btn', '+ bar', () => addLayer(Object.assign(newLayer('bars'), { w: 0.45, h: 0.015, accent: true }))),
      btn('ed-btn', '+ rect', () => addLayer(Object.assign(newLayer('rect'), { w: 0.32, h: 0.18, fill: '#111213cc' }))),
      btn('ed-btn', '+ image', () => imageInput.click()),
    );
    left.appendChild(palette);
  }

  const listLabel = el('div', 'ed-section-label', 'LAYERS');
  const listBox = el('div', 'ed-layers');
  if (layersInRight) {
    right.append(listLabel, listBox);
  } else {
    left.append(listLabel, listBox);
  }

  // Center slots + stage
  const centerTopSlot = el('div');
  center.appendChild(centerTopSlot);

  const stageOuter = el('div', 'ed-stage-outer');
  const stageWrap = el('div', 'ed-stage-wrap');
  const stage = el('div', 'ed-stage');
  const overlayLayer = el('div', 'ed-overlay-layer');
  const guideX = el('div', 'ed-guide ed-guide-x');
  const guideY = el('div', 'ed-guide ed-guide-y');
  overlayLayer.append(guideX, guideY);
  stageWrap.append(stage, overlayLayer);
  stageOuter.appendChild(stageWrap);
  center.appendChild(stageOuter);

  const centerBottomSlot = el('div');
  center.appendChild(centerBottomSlot);

  // Right column: props
  right.appendChild(el('div', 'ed-section-label', 'SELECTED LAYER'));
  const propsBox = el('div', 'ed-props');
  right.appendChild(propsBox);
  right.appendChild(el('div', 'ed-hint', 'Tips: drag corners to resize · arrow keys nudge (Shift = fine) · scroll wheel scales · Cmd+D duplicates · hold Alt to disable snap.'));

  main.append(left, center, right);
  root.append(toolbar, main);
  panel.appendChild(root);

  // ---- Stage fitting -----------------------------------------------------
  function fitStage() {
    const { w, h } = designDims();
    const wrapW = stageWrap.clientWidth || 640;
    const scale = wrapW / w;
    stage.style.transform = `scale(${scale})`;
    stageWrap.style.height = Math.round(h * scale) + 'px';
  }

  function setAspect(next) {
    aspect = next === '9:16' ? '9:16' : '16:9';
    if (aspect16Btn) aspect16Btn.classList.toggle('active', aspect === '16:9');
    if (aspect9Btn) aspect9Btn.classList.toggle('active', aspect === '9:16');
    if (szBtn) szBtn.style.display = aspect === '9:16' ? '' : 'none';
    if (aspect !== '9:16') showSafeZone = false;
    stageWrap.classList.toggle('vertical', aspect === '9:16');
    renderStage();
    fitStage();
    renderOverlayChrome();
  }

  // ---- Rendering ---------------------------------------------------------
  function renderStage() {
    const { w, h } = designDims();
    renderDOM(layers, { w, h, brand: brand.get() }, stage, { editable: true });
    for (const child of stage.children) {
      if (child.dataset.layerId === selId) child.classList.add('sel');
    }
    renderOverlayChrome();
  }

  function renderOverlayChrome() {
    // Keep guideX / guideY; rebuild handles + safe-zone markers
    for (const node of Array.from(overlayLayer.children)) {
      if (node !== guideX && node !== guideY) node.remove();
    }

    if (showSafeZone && aspect === '9:16') {
      const top = el('div', 'ed-sz-box', 'TIKTOK TOP BAR');
      top.style.cssText = 'top:0;left:0;right:0;height:9.6%;border-top:0';
      const bot = el('div', 'ed-sz-box', 'TIKTOK CHAT & GIFT AREA');
      bot.style.cssText = 'bottom:0;left:0;right:0;height:27%;border-bottom:0';
      const rt = el('div', 'ed-sz-box', 'BTN');
      rt.style.cssText = 'top:27%;right:0;width:12%;bottom:27%;border-right:0';
      overlayLayer.append(top, bot, rt);
    }

    const l = layers.find((x) => x.id === selId);
    if (!l) return;
    for (const corner of ['nw', 'ne', 'sw', 'se']) {
      const h = el('div', 'ed-handle');
      h.dataset.corner = corner;
      h.addEventListener('pointerdown', (e) => startResize(e, l, corner));
      overlayLayer.appendChild(h);
    }
    positionHandles(l);
  }

  function positionHandles(l) {
    const box = layerBox(l);
    for (const h of overlayLayer.querySelectorAll('.ed-handle')) {
      const corner = h.dataset.corner;
      h.style.left = ((corner[1] === 'w' ? box.x0 : box.x1) * 100) + '%';
      h.style.top = ((corner[0] === 'n' ? box.y0 : box.y1) * 100) + '%';
    }
  }

  // Geometry-only edits keep existing text, decoded images and controls alive.
  function updateGeometry(l) {
    const node = stage.querySelector('.sel');
    if (node && node.dataset.layerId === l.id) {
      setLayerGeometry(node, l);
      positionHandles(l);
    } else {
      renderStage();
    }
    syncGeomSliders(l);
  }

  function showGuides(gx, gy) {
    if (gx !== null) {
      guideX.style.left = (gx * 100) + '%';
      guideX.style.display = 'block';
    } else {
      guideX.style.display = 'none';
    }
    if (gy !== null) {
      guideY.style.top = (gy * 100) + '%';
      guideY.style.display = 'block';
    } else {
      guideY.style.display = 'none';
    }
  }

  function previewOf(l) {
    if (l.type === 'text') return l.text || '(empty text)';
    if (l.type === 'image') return 'image · ' + (l.fit || 'cover');
    return (l.accent ? 'accent ' : '') + l.type + (l.fill ? ' ' + l.fill : '');
  }

  function renderList() {
    listBox.replaceChildren();
    const sorted = sortLayers(layers).reverse();
    if (!sorted.length) {
      listBox.appendChild(el('div', 'ed-empty', 'No layers yet.'));
      return;
    }
    for (const l of sorted) {
      const rowEl = el('div', 'ed-layer-row' + (l.id === selId ? ' sel' : ''));
      rowEl.append(
        el('span', 'ed-icon', ICONS[l.type] || '?'),
        el('span', 'ed-preview', previewOf(l)),
      );
      rowEl.title = previewOf(l);
      rowEl.addEventListener('click', () => select(l.id));
      rowEl.append(
        btn('ed-mini', '\u25B2', (e) => { e.stopPropagation(); moveZ(l.id, +1); }, 'Raise'),
        btn('ed-mini', '\u25BC', (e) => { e.stopPropagation(); moveZ(l.id, -1); }, 'Lower'),
        btn('ed-mini', '\u2715', (e) => { e.stopPropagation(); removeLayer(l.id); }, 'Delete'),
      );
      listBox.appendChild(rowEl);
    }
  }

  function renderProps() {
    geomRefs = {};
    propsBox.replaceChildren();
    const l = layers.find((x) => x.id === selId);
    if (!l) {
      propsBox.appendChild(el('div', 'ed-empty', 'Click a layer on the canvas or layer stack to edit properties & text FX.'));
      return;
    }
    propsBox.appendChild(el('div', 'ed-section-label', l.type + ' · ' + l.id.slice(0, 12)));

    function wire(ctrl, apply) {
      ctrl.addEventListener('input', () => { apply(ctrl); renderStage(); renderList(); });
      ctrl.addEventListener('change', () => { apply(ctrl); commit(); });
    }
    function row(labelText, control, valueEl) {
      const r = el('div', 'ed-prop');
      r.append(el('label', null, labelText), control, valueEl || el('span', 'ed-val', ''));
      propsBox.appendChild(r);
    }
    function rangeRow(labelText, field, min, max, step, defVal = 0) {
      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      input.value = String(l[field] ?? defVal);
      const val = el('span', 'ed-val', fmt(Number(input.value)));
      wire(input, (c) => {
        l[field] = Number(c.value);
        val.textContent = fmt(l[field]);
      });
      row(labelText, input, val);
      return { input, val };
    }
    function selectRow(labelText, values, current, apply) {
      const sel = document.createElement('select');
      for (const v of values) sel.appendChild(option(String(v), String(v)));
      sel.value = String(current);
      wire(sel, (c) => apply(c.value));
      row(labelText, sel);
    }
    function checkRow(labelText, field, title) {
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = !!l[field];
      if (title) cb.title = title;
      wire(cb, (c) => { l[field] = c.checked; });
      row(labelText, cb);
    }

    if (l.type === 'text') {
      const ta = document.createElement('textarea');
      ta.rows = 2;
      ta.value = l.text ?? '';
      ta.placeholder = '{brand.name} {brand.tagline} {handle.tiktok}';
      wire(ta, (c) => { l.text = c.value; });
      row('text', ta);
    }

    if (l.type !== 'image') {
      const color = document.createElement('input');
      color.type = 'color';
      color.value = hex6(l.fill);
      wire(color, (c) => { l.fill = c.value; });
      row('fill', color);
      checkRow('accent', 'accent', 'Use Brand Kit accent color');
    }

    if (l.type === 'text') {
      selectRow(
        'font',
        ['Montserrat', 'Anton', 'Bebas Neue', 'Bangers', 'Space Grotesk', 'Oswald', 'Permanent Marker'],
        l.font || 'Montserrat',
        (v) => { l.font = v; },
      );
      selectRow('align', ['left', 'center', 'right'], l.align ?? 'center', (v) => { l.align = v; });
      rangeRow('size', 'size', 0.01, 0.3, 0.005, 0.08);
      selectRow('weight', [400, 700, 900], l.weight ?? 900, (v) => { l.weight = Number(v); });

      // Text FX controls: outline stroke, drop shadow, backdrop pill
      rangeRow('outline', 'strokeWidth', 0, 14, 1, 0);
      const sc = document.createElement('input');
      sc.type = 'color';
      sc.value = hex6(l.strokeColor || '#000000');
      wire(sc, (c) => { l.strokeColor = c.value; });
      row('stroke', sc);
      checkRow('shadow', 'shadow', 'Broadcast drop shadow');
      checkRow('pill bg', 'pillBg', 'Dark rounded pill behind text');
    }

    if (l.type === 'image') {
      selectRow('fit', ['cover', 'contain'], l.fit ?? 'cover', (v) => { l.fit = v; });
    }

    geomRefs.x = rangeRow('x', 'x', 0, 1, 0.005);
    geomRefs.y = rangeRow('y', 'y', 0, 1, 0.005);
    geomRefs.w = rangeRow('w', 'w', 0.02, 1, 0.005);
    geomRefs.h = rangeRow('h', 'h', 0.01, 1, 0.005);
    rangeRow('rot', 'rot', -180, 180, 1);
    rangeRow('opacity', 'opacity', 0, 1, 0.01, 1);

    const zIn = document.createElement('input');
    zIn.type = 'number';
    zIn.step = '1';
    zIn.value = String(l.z ?? 0);
    wire(zIn, (c) => { const n = Number(c.value); if (Number.isFinite(n)) l.z = n; });
    row('z', zIn);

    const foot = el('div', 'ed-props-footer');
    foot.append(
      btn('ed-btn', 'Duplicate', duplicateSelected),
      btn('ed-btn ed-danger', '\u2715 Delete', () => removeLayer(l.id)),
    );
    propsBox.appendChild(foot);
  }

  function renderAll() {
    renderStage();
    renderList();
    renderProps();
  }

  function syncGeomSliders(l) {
    for (const k of ['x', 'y', 'w', 'h']) {
      if (geomRefs[k]) {
        const { input, val } = geomRefs[k];
        if (input.valueAsNumber !== l[k]) input.value = String(l[k]);
        const text = fmt(l[k]);
        if (val.textContent !== text) val.textContent = text;
      }
    }
  }

  // ---- History & Mutations -----------------------------------------------
  function commit() {
    histPush(layers);
    if (typeof opts.onAfterChange === 'function') opts.onAfterChange(layers);
  }
  function applyHist(fn, label) {
    const state = fn();
    if (!state) { emitStatus(toolName + ': nothing to ' + label, 'warn'); return; }
    layers = state;
    selId = null;
    renderAll();
  }
  function doUndo() { applyHist(histUndo, 'undo'); }
  function doRedo() { applyHist(histRedo, 'redo'); }

  function select(id) {
    selId = id;
    renderStage();
    renderList();
    renderProps();
  }

  function removeLayer(id) {
    layers = layers.filter((x) => x.id !== id);
    if (selId === id) selId = null;
    commit();
    renderAll();
  }

  function addLayer(l) {
    const maxZ = layers.reduce((m, x) => Math.max(m, x.z ?? 0), -1);
    l.z = maxZ + 1;
    layers.push(l);
    commit();
    select(l.id);
    return l;
  }

  function duplicateSelected() {
    const src = layers.find((x) => x.id === selId);
    if (!src) return;
    const copy = cloneLayers([src])[0];
    copy.id = 'dup-' + Math.random().toString(36).slice(2, 9);
    copy.x = clamp01(copy.x + 0.03);
    copy.y = clamp01(copy.y + 0.03);
    addLayer(copy);
    emitStatus(toolName + ': layer duplicated', 'ok');
  }

  function moveZ(id, dir) {
    const asc = sortLayers(layers);
    const i = asc.findIndex((x) => x.id === id);
    const j = dir > 0 ? i + 1 : i - 1;
    if (i < 0 || j < 0 || j >= asc.length) return;
    const a = layers.find((x) => x.id === asc[i].id);
    const b = layers.find((x) => x.id === asc[j].id);
    const za = a.z ?? 0, zb = b.z ?? 0;
    if (za === zb) { b.z = za; a.z = za + (dir > 0 ? 1 : -1); }
    else { a.z = zb; b.z = za; }
    commit();
    renderAll();
  }

  function setLayers(nextLayers, { selectId = null, recordHistory = true } = {}) {
    layers = cloneLayers(nextLayers || []);
    selId = selectId;
    if (recordHistory) commit();
    renderAll();
  }

  // ---- Pointer Drag (Move) & Resize Handles ------------------------------
  function stageFraction(e) {
    const rect = stageWrap.getBoundingClientRect();
    return {
      fx: (e.clientX - rect.left) / Math.max(1, rect.width),
      fy: (e.clientY - rect.top) / Math.max(1, rect.height),
    };
  }

  stage.addEventListener('pointerdown', (e) => {
    const node = e.target.closest('[data-layer-id]');
    if (!node) { select(null); return; }
    const id = node.dataset.layerId;
    const l = layers.find((x) => x.id === id);
    if (!l) return;
    if (id !== selId) select(id);
    const { fx, fy } = stageFraction(e);
    drag = { id, startFx: fx, startFy: fy, origX: l.x, origY: l.y, moved: false };
    e.preventDefault();
  });

  function startResize(e, l, corner) {
    e.stopPropagation();
    e.preventDefault();
    const { fx, fy } = stageFraction(e);
    resize = {
      id: l.id, corner,
      startFx: fx, startFy: fy,
      origX: l.x, origY: l.y, origW: l.w, origH: l.h,
      moved: false,
    };
  }

  bind(window, 'pointermove', (e) => {
    if (!stillMounted()) return;
    if (drag) {
      const l = layers.find((x) => x.id === drag.id);
      if (!l) return;
      const { fx, fy } = stageFraction(e);
      const dx = fx - drag.startFx;
      const dy = fy - drag.startFy;
      if (!drag.moved && Math.hypot(dx, dy) < MOVE_THRESHOLD) return;
      drag.moved = true;
      let nx = clamp01(drag.origX + dx);
      let ny = clamp01(drag.origY + dy);
      if (!e.altKey) {
        const sx = snapFraction(nx);
        const sy = snapFraction(ny);
        nx = sx.value;
        ny = sy.value;
        showGuides(sx.guide, sy.guide);
      } else {
        showGuides(null, null);
      }
      l.x = nx;
      l.y = ny;
      updateGeometry(l);
      return;
    }
    if (resize) {
      const l = layers.find((x) => x.id === resize.id);
      if (!l) return;
      const { fx, fy } = stageFraction(e);
      const dx = fx - resize.startFx;
      const dy = fy - resize.startFy;
      resize.moved = true;

      const x0 = resize.origX - resize.origW / 2;
      const x1 = resize.origX + resize.origW / 2;
      const y0 = resize.origY - resize.origH / 2;
      const y1 = resize.origY + resize.origH / 2;

      let nx0 = x0, nx1 = x1, ny0 = y0, ny1 = y1;
      if (resize.corner.includes('w')) nx0 = Math.min(x1 - 0.02, clamp01(x0 + dx));
      if (resize.corner.includes('e')) nx1 = Math.max(x0 + 0.02, clamp01(x1 + dx));
      if (resize.corner.includes('n')) ny0 = Math.min(y1 - 0.015, clamp01(y0 + dy));
      if (resize.corner.includes('s')) ny1 = Math.max(y0 + 0.015, clamp01(y1 + dy));

      l.w = clamp01(nx1 - nx0);
      l.h = clamp01(ny1 - ny0);
      l.x = clamp01((nx0 + nx1) / 2);
      l.y = clamp01((ny0 + ny1) / 2);
      updateGeometry(l);
    }
  });

  bind(window, 'pointerup', () => {
    if (!stillMounted()) return;
    showGuides(null, null);
    if (drag) {
      const moved = drag.moved;
      drag = null;
      if (moved) commit();
    }
    if (resize) {
      const moved = resize.moved;
      resize = null;
      if (moved) commit();
    }
  });

  // Wheel scaling on selected layer
  stageWrap.addEventListener('wheel', (e) => {
    if (!selId) return;
    const l = layers.find((x) => x.id === selId);
    if (!l) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? WHEEL_FACTOR : 1 / WHEEL_FACTOR;
    l.w = Math.max(0.02, Math.min(1, l.w * factor));
    l.h = Math.max(0.01, Math.min(1, l.h * factor));
    updateGeometry(l);
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => commit(), WHEEL_COMMIT_MS);
  }, { passive: false });

  // Keyboard shortcuts
  bind(window, 'keydown', (e) => {
    if (!stillMounted()) return;
    if (typeof opts.isModalOpen === 'function' && opts.isModalOpen()) return;
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) doRedo(); else doUndo();
      return;
    }
    if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      doRedo();
      return;
    }
    if (mod && e.key.toLowerCase() === 'd' && selId) {
      e.preventDefault();
      duplicateSelected();
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && selId) {
      e.preventDefault();
      removeLayer(selId);
      return;
    }
    if (e.key === 'Escape' && selId) {
      select(null);
      return;
    }
    if (selId && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
      const l = layers.find((x) => x.id === selId);
      if (!l) return;
      e.preventDefault();
      const step = e.shiftKey ? NUDGE_STEP_FINE : NUDGE_STEP;
      if (e.key === 'ArrowLeft') l.x = clamp01(l.x - step);
      if (e.key === 'ArrowRight') l.x = clamp01(l.x + step);
      if (e.key === 'ArrowUp') l.y = clamp01(l.y - step);
      if (e.key === 'ArrowDown') l.y = clamp01(l.y + step);
      updateGeometry(l);
      commit();
    }
  });

  // ResizeObserver keeps stage scaled smoothly
  const ro = new ResizeObserver(() => {
    if (stillMounted()) fitStage();
  });
  ro.observe(stageWrap);

  const offBrand = busOn('brand:changed', () => {
    if (stillMounted()) renderStage();
  });

  commit();
  renderAll();
  fitStage();

  return {
    root,
    unmount,
    toolbarSlot,
    leftTopSlot,
    centerTopSlot,
    centerBottomSlot,
    getLayers: () => layers,
    setLayers,
    getSelectedId: () => selId,
    select,
    addLayer,
    removeLayer,
    commit,
    renderAll,
    renderStage,
    renderList,
    renderProps,
    setAspect,
    exportAt(w, h, filename) {
      return exportPNG(layers, { w, h, brand: brand.get() }, filename)
        .then(() => emitStatus(`${toolName}: exported ${filename} (${w}×${h})`, 'ok'))
        .catch((err) => emitStatus(`${toolName}: export failed — ${err.message}`, 'err'));
    },
  };
}
