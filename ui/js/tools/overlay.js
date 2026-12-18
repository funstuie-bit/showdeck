// BACKSTAGE — Overlay maker (Phase 2, tasks 2.1 + 2.2).
//
// Three-column editor on the shared layer engine: palette + layer list
// (left), scaled 1280x720 DOM stage (center), props panel (right). Presets
// come from core/presets.js, brand placeholders resolve at render time via
// the store, undo/redo runs on core/history.js, and PNG export re-renders
// the same fraction layout through core/render-canvas.js at any size.
//
// Plain ES module: no build step, no network, DOM built with
// document.createElement exactly like main.js, styles scoped to this tool
// and injected as <style id="overlay-styles">.

import { registerTool, emitStatus } from '../main.js';
import * as brand from '../store/brand.js';
import { emit as busEmit } from '../core/bus.js';
import { push as histPush, undo as histUndo, redo as histRedo } from '../core/history.js';
import { newLayer, sortLayers, cloneLayers, layerBox, LAYER_TYPES } from '../core/layers.js';
import { renderDOM } from '../core/render-dom.js';
import { imagesReady, exportPNG } from '../core/render-canvas.js';
import { PRESETS, PRESET_META } from '../core/presets.js';

// ---- constants -----------------------------------------------------------

const STORE_KEY = 'backstage.overlays';
const DESIGN_W = 1280;
const DESIGN_H = 720;
const ICONS = { text: 'T', image: '\u25A3', bars: '\u25AC', rect: '\u25A2' };
const MOVE_THRESHOLD = 0.0025; // pointer travel (fractions) before a press counts as a drag

// ---- scoped styles -------------------------------------------------------

const CSS = `
/* Overlay tool — every rule is scoped under .ov-* / #ov-stage. */
.ov-toolbar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 14px; }
.ov-toolbar .panel-title { margin: 0 14px 0 0; }
.ov-toolbar select, .ov-inline select {
  background: var(--panel-2); color: var(--text);
  border: 1px solid var(--border); border-radius: 7px; padding: 5px 8px; font: inherit;
}
.ov-main { display: grid; grid-template-columns: 205px minmax(0, 1fr) 285px; gap: 14px; align-items: start; }
/* Narrow windows: slim the side columns first, then stack (stage on top). */
@media (max-width: 1240px) {
  .ov-main { grid-template-columns: 170px minmax(0, 1fr) 240px; gap: 10px; }
}
@media (max-width: 980px) {
  .ov-main { grid-template-columns: 1fr; }
  .ov-col { min-width: 0; }
  .ov-center { order: -1; } /* stage first, palette + props below */
}
.ov-btn { white-space: nowrap; }
.ov-col { background: var(--panel); border: 1px solid var(--border); border-radius: 10px; padding: 12px 14px 14px; }
.ov-center { display: flex; flex-direction: column; min-width: 0; }
.ov-section-label {
  font-size: 10px; font-weight: 600; letter-spacing: 0.12em;
  color: var(--muted); margin: 0 0 8px;
}
.ov-col .ov-section-label + .ov-section-label { margin-top: 16px; }
.ov-palette { display: flex; flex-wrap: wrap; gap: 6px; }
.ov-btn {
  background: var(--panel-2); color: var(--text);
  border: 1px solid var(--border); border-radius: 7px;
  padding: 5px 10px; font-size: 12.5px; font-family: inherit; cursor: pointer;
}
.ov-btn:hover { border-color: var(--accent); color: #fff; background: var(--accent-dim); }
.ov-btn.ov-danger:hover { color: var(--accent); }
.ov-layers { display: flex; flex-direction: column; gap: 2px; }
.ov-layer-row {
  display: flex; align-items: center; gap: 6px; padding: 4px 7px;
  border: 1px solid transparent; border-radius: 6px; cursor: pointer;
}
.ov-layer-row:hover { background: var(--panel-2); }
.ov-layer-row.sel { border-color: var(--accent); background: var(--accent-dim); }
.ov-icon { width: 16px; flex: none; text-align: center; font-size: 11px; color: var(--muted); }
.ov-preview {
  flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis;
  white-space: nowrap; font-size: 12px;
}
.ov-mini {
  background: none; border: none; color: var(--muted); font-size: 10px;
  font-family: inherit; padding: 1px 4px; border-radius: 4px; cursor: pointer; flex: none;
}
.ov-mini:hover { color: #fff; background: var(--panel-2); }
.ov-empty { color: var(--muted); font-size: 12px; padding: 6px 2px; }
.ov-inline { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
.ov-inline > label { font-size: 11px; color: var(--muted); }
.ov-inline input[type="text"] {
  background: var(--bg); color: var(--text); border: 1px solid var(--border);
  border-radius: 6px; padding: 4px 8px; font: inherit; font-size: 12.5px; width: 122px;
}
.ov-inline input[type="color"] {
  width: 34px; height: 24px; padding: 0; border: 1px solid var(--border);
  border-radius: 5px; background: var(--bg); cursor: pointer;
}
.ov-stage-wrap {
  position: relative; overflow: hidden;
  border: 1px solid var(--border); border-radius: 8px; margin-bottom: 10px;
}
.ov-stage { transform-origin: 0 0; background: #000; cursor: crosshair; }
.ov-stage > div { cursor: move; }
.ov-stage > .sel {
  outline: 2px dashed #ffffff; outline-offset: 1px;
  box-shadow: 0 0 0 3px rgba(0, 0, 0, 0.45);
}
.ov-exports { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.ov-exports .ov-section-label { margin: 0 6px 0 0; }
.ov-props { display: flex; flex-direction: column; }
.ov-prop {
  display: grid; grid-template-columns: 74px 1fr auto; gap: 8px;
  align-items: center; margin: 6px 0; font-size: 12.5px;
}
.ov-prop > label { color: var(--muted); font-size: 12px; }
.ov-prop input[type="range"] { width: 100%; accent-color: var(--accent); }
.ov-prop input[type="color"] {
  width: 42px; height: 24px; padding: 0; border: 1px solid var(--border);
  border-radius: 5px; background: var(--bg); cursor: pointer; justify-self: start;
}
.ov-prop input[type="number"] {
  background: var(--bg); color: var(--text); border: 1px solid var(--border);
  border-radius: 6px; padding: 3px 6px; font: inherit; width: 64px;
}
.ov-prop select {
  background: var(--panel-2); color: var(--text); border: 1px solid var(--border);
  border-radius: 6px; padding: 3px 6px; font: inherit;
}
.ov-prop input[type="checkbox"] { accent-color: var(--accent); justify-self: start; }
.ov-prop textarea {
  grid-column: 2 / -1; background: var(--bg); color: var(--text);
  border: 1px solid var(--border); border-radius: 6px; padding: 6px 8px;
  font: inherit; font-size: 12.5px; resize: vertical; min-height: 44px;
}
.ov-prop textarea::placeholder { color: var(--muted); }
.ov-val {
  color: var(--muted); font-size: 11px; font-variant-numeric: tabular-nums;
  min-width: 34px; text-align: right;
}
.ov-props-footer { margin-top: 12px; display: flex; gap: 6px; }
.ov-hidden { display: none; }
/* Preset gallery modal — same tokens as the rest of the editor. */
.ov-gallery-backdrop {
  position: fixed; inset: 0; z-index: 60;
  background: rgba(0, 0, 0, 0.62);
  display: flex; align-items: center; justify-content: center;
  padding: 24px;
}
.ov-gallery {
  background: var(--panel); border: 1px solid var(--border); border-radius: 12px;
  width: min(880px, 100%); max-height: min(84vh, 760px);
  display: flex; flex-direction: column; overflow: hidden;
  box-shadow: 0 18px 60px rgba(0, 0, 0, 0.55);
}
.ov-gallery-head {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 12px 16px; border-bottom: 1px solid var(--border); flex: none;
}
.ov-gallery-title { font-size: 14px; font-weight: 700; letter-spacing: 0.02em; }
.ov-gallery-body { overflow-y: auto; padding: 4px 16px 18px; }
.ov-gallery-group-label {
  font-size: 10px; font-weight: 600; letter-spacing: 0.12em;
  color: var(--muted); margin: 14px 0 8px;
}
.ov-gallery-group-label:first-child { margin-top: 10px; }
.ov-gallery-grid {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(196px, 1fr));
  gap: 10px;
}
.ov-gallery-card {
  display: flex; flex-direction: column; gap: 6px; text-align: left;
  background: var(--panel-2); color: var(--text);
  border: 1px solid var(--border); border-radius: 10px;
  padding: 8px; font: inherit; cursor: pointer;
}
.ov-gallery-card:hover { border-color: var(--accent); background: var(--accent-dim); }
.ov-gallery-card:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.ov-gallery-preview {
  width: 176px; height: 99px; flex: none; align-self: center;
  border-radius: 6px; overflow: hidden; background: #000;
}
.ov-gallery-card-label { font-size: 12.5px; font-weight: 700; }
.ov-gallery-card-blurb { font-size: 11px; line-height: 1.35; color: var(--muted); }
`;

function ensureStyles() {
  if (document.getElementById('overlay-styles')) return;
  const style = document.createElement('style');
  style.id = 'overlay-styles';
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

// ---- localStorage layout store -------------------------------------------

function readOverlays() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {}; // storage unavailable or corrupt — behave like nothing is saved
  }
}

function writeOverlays(store) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
  } catch {
    // storage unavailable — the in-memory layout keeps working
  }
}

function downloadText(text, filename, type) {
  const blob = new Blob([text], { type: type + '; charset=utf-8' });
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

function buildOverlay(panel) {
  ensureStyles();

  // -- state --------------------------------------------------------------
  let layers = cloneLayers(PRESETS['starting-soon']);
  let selId = null;
  let drag = null;
  let galleryOpen = false; // preset gallery modal is open (it owns Esc while true)
  let geomRefs = {}; // x/y range inputs in the props panel (synced while dragging)

  // -- listener bookkeeping: everything on window/document removes itself
  //    once this panel is no longer connected (the router wipes #panel). --
  const root = el('div', 'ov-root');
  const bound = [];
  function bind(target, type, fn) {
    target.addEventListener(type, fn);
    bound.push([target, type, fn]);
  }
  function stillMounted() {
    if (root.isConnected) return true;
    for (const [target, type, fn] of bound) target.removeEventListener(type, fn);
    bound.length = 0;
    closeGallery(); // never leave an orphaned modal on document.body
    return false;
  }

  // ---- toolbar: preset gallery button + undo/redo ------------------------
  const toolbar = el('div', 'ov-toolbar');
  toolbar.appendChild(el('h1', 'panel-title', 'Overlay'));

  const galleryBtn = btn('ov-btn', '\u2726 Add from preset', openGallery, 'browse the preset gallery');
  galleryBtn.id = 'ov-gallery-btn';
  toolbar.appendChild(galleryBtn);

  const undoBtn = btn('ov-btn', '\u21B6 undo', doUndo, 'undo (ctrl/cmd+z)');
  undoBtn.id = 'ov-undo';
  toolbar.appendChild(undoBtn);
  const redoBtn = btn('ov-btn', '\u21B7 redo', doRedo, 'redo (ctrl/cmd+shift+z or ctrl+y)');
  redoBtn.id = 'ov-redo';
  toolbar.appendChild(redoBtn);

  // ---- main 3-column grid ------------------------------------------------
  const main = el('div', 'ov-main');

  // == left column: palette + layer list ==
  const left = el('div', 'ov-col');
  left.appendChild(el('div', 'ov-section-label', 'ADD LAYER'));
  const palette = el('div', 'ov-palette');
  const addTextBtn = btn('ov-btn', '+ text', () => addLayer(
    Object.assign(newLayer('text'), { text: 'NEW TEXT', w: 0.5, h: 0.08 }),
  ), 'add a text layer');
  addTextBtn.id = 'ov-add-text';
  palette.appendChild(addTextBtn);
  const addBarBtn = btn('ov-btn', '+ bar', () => addLayer(
    Object.assign(newLayer('bars'), { w: 0.4, h: 0.012 }),
  ), 'add a bar');
  addBarBtn.id = 'ov-add-bar';
  palette.appendChild(addBarBtn);
  const addRectBtn = btn('ov-btn', '+ rect', () => addLayer(
    Object.assign(newLayer('rect'), { w: 0.3, h: 0.15 }),
  ), 'add a rectangle');
  addRectBtn.id = 'ov-add-rect';
  palette.appendChild(addRectBtn);
  const addImageBtn = btn('ov-btn', '+ image', () => imageInput.click(), 'add an image layer');
  addImageBtn.id = 'ov-add-image';
  palette.appendChild(addImageBtn);
  left.appendChild(palette);

  left.appendChild(el('div', 'ov-section-label', 'LAYERS'));
  const listBox = el('div', 'ov-layers');
  left.appendChild(listBox);

  const imageInput = document.createElement('input');
  imageInput.type = 'file';
  imageInput.accept = 'image/*';
  imageInput.className = 'ov-hidden';
  imageInput.id = 'ov-image-input';
  imageInput.addEventListener('change', () => {
    const file = imageInput.files && imageInput.files[0];
    imageInput.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onerror = () => emitStatus('overlay: could not read image file', 'err');
    reader.onload = () => {
      addLayer(Object.assign(newLayer('image'), { src: String(reader.result), w: 0.3, h: 0.2 }));
      emitStatus('overlay: image layer added', 'ok');
    };
    reader.readAsDataURL(file);
  });
  left.appendChild(imageInput);

  // == center column: brand row, layout row, stage, exports ==
  const center = el('div', 'ov-col ov-center');

  const brandRow = el('div', 'ov-inline');
  brandRow.appendChild(el('label', null, 'brand'));
  const brandName = document.createElement('input');
  brandName.type = 'text';
  brandName.id = 'ov-brand-name';
  brandName.placeholder = 'name';
  const brandTagline = document.createElement('input');
  brandTagline.type = 'text';
  brandTagline.id = 'ov-brand-tagline';
  brandTagline.placeholder = 'tagline';
  const brandAccent = document.createElement('input');
  brandAccent.type = 'color';
  brandAccent.id = 'ov-brand-accent';
  brandAccent.title = 'brand accent color (drives accent:true layers + {brand.accent})';
  brandAccent.addEventListener('input', () => renderStage()); // live preview while picking
  function onBrandChange() {
    brand.save({
      ...brand.get(),
      name: brandName.value,
      tagline: brandTagline.value,
      accent: brandAccent.value,
    });
    busEmit('brand:changed', brand.get());
    renderStage(); // placeholders + accent layers re-resolve instantly
    emitStatus('overlay: brand saved', 'ok');
  }
  brandName.addEventListener('change', onBrandChange);
  brandTagline.addEventListener('change', onBrandChange);
  brandAccent.addEventListener('change', onBrandChange);
  brandRow.appendChild(brandName);
  brandRow.appendChild(brandTagline);
  brandRow.appendChild(brandAccent);
  brandRow.appendChild(btn('ov-btn', 'export brand', () => brand.exportFile(), 'download backstage-brand.json'));

  const brandImportInput = document.createElement('input');
  brandImportInput.type = 'file';
  brandImportInput.accept = 'application/json,.json';
  brandImportInput.className = 'ov-hidden';
  brandImportInput.id = 'ov-brand-import-input';
  brandImportInput.addEventListener('change', () => {
    const file = brandImportInput.files && brandImportInput.files[0];
    brandImportInput.value = '';
    if (!file) return;
    brand.importFile(file)
      .then(() => {
        syncBrandInputs();
        renderStage();
        emitStatus('overlay: brand imported', 'ok');
      })
      .catch((err) => emitStatus('overlay: ' + (err && err.message ? err.message : 'import failed'), 'err'));
  });
  brandRow.appendChild(btn('ov-btn', 'import brand', () => brandImportInput.click(), 'import a brand JSON file'));
  brandRow.appendChild(brandImportInput);
  center.appendChild(brandRow);

  const layoutRow = el('div', 'ov-inline');
  layoutRow.appendChild(el('label', null, 'layout'));
  const layoutName = document.createElement('input');
  layoutName.type = 'text';
  layoutName.id = 'ov-layout-name';
  layoutName.placeholder = 'layout name';
  const saveBtn = btn('ov-btn', 'save', saveLayout, 'save this layout under the name above (localStorage)');
  saveBtn.id = 'ov-save';
  const loadSelect = document.createElement('select');
  loadSelect.id = 'ov-load';
  loadSelect.title = 'load a saved layout';
  loadSelect.addEventListener('change', () => loadLayout(loadSelect.value));
  const newBtn = btn('ov-btn', 'new', () => {
    layers = [];
    selId = null;
    commit();
    renderAll();
    emitStatus('overlay: new empty layout', 'ok');
  }, 'start from an empty layout');
  newBtn.id = 'ov-new';
  layoutRow.appendChild(layoutName);
  layoutRow.appendChild(saveBtn);
  layoutRow.appendChild(loadSelect);
  layoutRow.appendChild(newBtn);
  center.appendChild(layoutRow);

  const stageWrap = el('div', 'ov-stage-wrap');
  const stage = el('div', 'ov-stage');
  stage.id = 'ov-stage';
  stage.style.background = '#000';
  stageWrap.appendChild(stage);
  center.appendChild(stageWrap);

  const exportRow = el('div', 'ov-exports');
  exportRow.appendChild(el('div', 'ov-section-label', 'EXPORT'));
  for (const [w, h] of [[1920, 1080], [1280, 720], [1080, 1920]]) {
    const b = btn('ov-btn', 'PNG ' + w + '\u00D7' + h, exportAt(w, h), 'export PNG at ' + w + 'x' + h);
    b.id = 'ov-export-' + w + 'x' + h;
    exportRow.appendChild(b);
  }
  exportRow.appendChild(btn('ov-btn', 'layout JSON', () => {
    downloadText(JSON.stringify(layers, null, 2), 'backstage-overlay.json', 'application/json');
    emitStatus('overlay: layout JSON downloaded', 'ok');
  }, 'download the current layer list as JSON'));
  exportRow.appendChild(btn('ov-btn', 'import JSON', () => layoutImportInput.click(), 'import a layout JSON file'));
  center.appendChild(exportRow);

  const layoutImportInput = document.createElement('input');
  layoutImportInput.type = 'file';
  layoutImportInput.accept = 'application/json,.json';
  layoutImportInput.className = 'ov-hidden';
  layoutImportInput.id = 'ov-layout-import-input';
  layoutImportInput.addEventListener('change', () => {
    const file = layoutImportInput.files && layoutImportInput.files[0];
    layoutImportInput.value = '';
    if (!file) return;
    file.text()
      .then((txt) => {
        let data;
        try {
          data = JSON.parse(txt);
        } catch {
          throw new Error('not valid JSON');
        }
        const arr = Array.isArray(data)
          ? data
          : (data && typeof data === 'object' && Array.isArray(data.layers) ? data.layers : null);
        if (!arr) throw new Error('expected a layer array or {layers:[\u2026]}');
        const clean = arr.filter((x) => x && typeof x === 'object' && LAYER_TYPES.includes(x.type));
        if (!clean.length) throw new Error('no valid layers found');
        for (const x of clean) {
          if (!x.id) x.id = 'imp-' + Math.random().toString(36).slice(2, 9);
        }
        layers = cloneLayers(clean);
        selId = null;
        commit();
        renderAll();
        emitStatus('overlay: layout imported (' + clean.length + ' layers)', 'ok');
      })
      .catch((err) => emitStatus('overlay: ' + (err && err.message ? err.message : 'import failed'), 'err'));
  });
  center.appendChild(layoutImportInput);

  // == right column: props panel ==
  const right = el('div', 'ov-col');
  right.appendChild(el('div', 'ov-section-label', 'SELECTED LAYER'));
  const propsBox = el('div', 'ov-props');
  right.appendChild(propsBox);

  main.appendChild(left);
  main.appendChild(center);
  main.appendChild(right);
  root.appendChild(toolbar);
  root.appendChild(main);
  panel.appendChild(root);

  // ---- rendering ---------------------------------------------------------

  function renderStage() {
    renderDOM(layers, { w: DESIGN_W, h: DESIGN_H, brand: brand.get() }, stage, { editable: true });
    for (const child of stage.children) {
      if (child.dataset.layerId === selId) child.classList.add('sel');
    }
  }

  function previewOf(l) {
    if (l.type === 'text') return l.text || '(empty text)';
    if (l.type === 'image') return 'image \u00B7 ' + (l.fit || 'cover');
    return (l.accent ? 'accent ' : '') + l.type + (l.fill ? ' ' + l.fill : '');
  }

  function renderList() {
    listBox.replaceChildren();
    const sorted = sortLayers(layers).reverse(); // topmost z first, like a layer stack
    if (!sorted.length) {
      listBox.appendChild(el('div', 'ov-empty', 'No layers yet \u2014 add one above or load a preset.'));
      return;
    }
    for (const l of sorted) {
      const rowEl = el('div', 'ov-layer-row' + (l.id === selId ? ' sel' : ''));
      rowEl.appendChild(el('span', 'ov-icon', ICONS[l.type] || '?'));
      rowEl.appendChild(el('span', 'ov-preview', previewOf(l)));
      rowEl.title = previewOf(l);
      rowEl.addEventListener('click', () => select(l.id));
      rowEl.appendChild(btn('ov-mini', '\u25B2', (ev) => { ev.stopPropagation(); moveZ(l.id, +1); }, 'raise'));
      rowEl.appendChild(btn('ov-mini', '\u25BC', (ev) => { ev.stopPropagation(); moveZ(l.id, -1); }, 'lower'));
      rowEl.appendChild(btn('ov-mini', '\u2715', (ev) => { ev.stopPropagation(); removeLayer(l.id); }, 'delete layer'));
      listBox.appendChild(rowEl);
    }
  }

  function renderProps() {
    geomRefs = {};
    propsBox.replaceChildren();
    const l = layers.find((x) => x.id === selId);
    if (!l) {
      propsBox.appendChild(el('div', 'ov-empty', 'Click a layer on the stage (or in the list) to edit it here.'));
      return;
    }
    propsBox.appendChild(el('div', 'ov-section-label', l.type.toUpperCase() + ' \u00B7 ' + l.id));

    // One wiring rule for every control: 'input' updates the layer live
    // (stage + list re-render), 'change' commits a history entry.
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
      const r = el('div', 'ov-prop');
      r.appendChild(el('label', null, labelText));
      r.appendChild(control);
      r.appendChild(valueEl || el('span', 'ov-val', ''));
      propsBox.appendChild(r);
    }
    function rangeRow(labelText, field, min, max, step) {
      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      input.value = String(l[field] ?? 0);
      const val = el('span', 'ov-val', fmt(Number(input.value)));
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

    if (l.type === 'text') {
      const ta = document.createElement('textarea');
      ta.rows = 2;
      ta.value = l.text ?? '';
      ta.placeholder = 'placeholders: {brand.name} {brand.tagline} {handle.twitch}';
      wire(ta, (c) => { l.text = c.value; });
      row('text', ta);
    }

    if (l.type !== 'image') {
      const color = document.createElement('input');
      color.type = 'color';
      color.value = hex6(l.fill); // color inputs only take #rrggbb
      wire(color, (c) => { l.fill = c.value; });
      row('fill', color);

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = !!l.accent;
      cb.title = 'use the brand accent color instead of fill';
      wire(cb, (c) => { l.accent = c.checked; });
      row('accent', cb);
    }

    if (l.type === 'text') {
      selectRow('align', ['left', 'center', 'right'], l.align ?? 'center', (v) => { l.align = v; });
      rangeRow('size', 'size', 0.01, 0.3, 0.005);
      selectRow('weight', [400, 700, 900], l.weight ?? 900, (v) => { l.weight = Number(v); });
    }
    if (l.type === 'image') {
      selectRow('fit', ['cover', 'contain'], l.fit ?? 'cover', (v) => { l.fit = v; });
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

    const foot = el('div', 'ov-props-footer');
    foot.appendChild(btn('ov-btn ov-danger', '\u2715 delete layer', () => removeLayer(l.id), 'the Delete key works too'));
    propsBox.appendChild(foot);
  }

  function renderAll() {
    renderStage();
    renderList();
    renderProps();
  }

  // ---- history (layer arrays only; brand has its own store) ---------------
  function commit() {
    histPush(cloneLayers(layers));
  }
  function applyHist(fn, label) {
    const state = fn();
    if (!state) {
      emitStatus('overlay: nothing to ' + label, 'warn');
      return;
    }
    layers = state;
    selId = null;
    renderAll();
  }
  function doUndo() { applyHist(histUndo, 'undo'); }
  function doRedo() { applyHist(histRedo, 'redo'); }

  // ---- selection / mutation ----------------------------------------------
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
    l.z = maxZ + 1; // new layers land on top
    layers.push(l);
    commit();
    select(l.id);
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
      // tie: nudge one step past instead of a no-op swap
      b.z = za;
      a.z = za + (dir > 0 ? 1 : -1);
    } else {
      a.z = zb;
      b.z = za;
    }
    commit();
    renderAll();
  }

  function loadPreset(name) {
    if (!name || !PRESETS[name]) return;
    layers = cloneLayers(PRESETS[name]);
    selId = null;
    commit();
    renderAll();
    layoutName.value = name;
    emitStatus('overlay: preset "' + name + '" loaded', 'ok');
  }

  // ---- preset gallery modal ----------------------------------------------
  // The toolbar dropdown grew into a modal: cards grouped by PRESET_META
  // group, each with a live 176x99 mini preview rendered through the same
  // renderDOM the stage uses — what the card shows is what an apply lands.
  // Esc and backdrop clicks dismiss without applying; a card click runs the
  // exact apply path the dropdown used (cloneLayers + history + rerender),
  // so one undo steps back to the pre-apply layout.
  const PREVIEW_W = 176; // 16:9 thumbnail of the 1280x720 design frame
  const PREVIEW_H = 99;
  const GROUP_ORDER = ['screens', 'lower-thirds', 'alerts', 'counters', 'frames'];
  const GROUP_TITLES = {
    screens: 'SCREENS',
    'lower-thirds': 'LOWER THIRDS',
    alerts: 'ALERTS',
    counters: 'COUNTERS',
    frames: 'FRAMES',
  };

  function closeGallery() {
    if (!galleryOpen) return;
    galleryOpen = false;
    const backdrop = document.getElementById('ov-gallery');
    if (backdrop) backdrop.remove();
  }

  function galleryCard(key) {
    const meta = PRESET_META[key];
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'ov-gallery-card';
    card.title = 'apply the "' + meta.label + '" preset';
    const preview = el('div', 'ov-gallery-preview');
    preview.setAttribute('aria-hidden', 'true');
    card.appendChild(preview);
    card.appendChild(el('div', 'ov-gallery-card-label', meta.label));
    card.appendChild(el('div', 'ov-gallery-card-blurb', meta.blurb));
    renderDOM(
      cloneLayers(PRESETS[key]),
      { w: PREVIEW_W, h: PREVIEW_H, brand: brand.get() },
      preview,
    );
    card.addEventListener('click', () => {
      loadPreset(key); // the apply path the dropdown used, history included
      closeGallery();
    });
    return card;
  }

  function openGallery() {
    if (galleryOpen) return;
    galleryOpen = true;
    const backdrop = el('div', 'ov-gallery-backdrop');
    backdrop.id = 'ov-gallery';
    const dialog = el('div', 'ov-gallery');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', 'Preset gallery');

    const head = el('div', 'ov-gallery-head');
    head.appendChild(el('div', 'ov-gallery-title', 'Preset gallery'));
    const closeBtn = btn('ov-btn', '\u2715 close', closeGallery, 'close without applying (esc)');
    closeBtn.id = 'ov-gallery-close';
    head.appendChild(closeBtn);
    dialog.appendChild(head);

    const body = el('div', 'ov-gallery-body');
    for (const group of GROUP_ORDER) {
      const keys = Object.keys(PRESETS).filter((k) => PRESET_META[k].group === group);
      if (!keys.length) continue;
      body.appendChild(el('div', 'ov-gallery-group-label', GROUP_TITLES[group]));
      const grid = el('div', 'ov-gallery-grid');
      for (const key of keys) grid.appendChild(galleryCard(key));
      body.appendChild(grid);
    }
    dialog.appendChild(body);
    backdrop.appendChild(dialog);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeGallery(); // backdrop: dismiss, no apply
    });
    document.body.appendChild(backdrop);
    closeBtn.focus(); // esc is one keypress away; enter closes, never applies
  }

  // ---- localStorage layouts ----------------------------------------------
  function refreshLoadSelect(keep) {
    loadSelect.replaceChildren(option('', '— load saved —'));
    for (const name of Object.keys(readOverlays()).sort()) loadSelect.appendChild(option(name, name));
    loadSelect.value = keep || '';
  }
  function saveLayout() {
    const name = layoutName.value.trim() || 'untitled';
    const store = readOverlays();
    store[name] = cloneLayers(layers);
    writeOverlays(store);
    refreshLoadSelect(name);
    emitStatus('overlay: layout "' + name + '" saved', 'ok');
  }
  function loadLayout(name) {
    if (!name) return;
    const store = readOverlays();
    if (!store[name]) {
      emitStatus('overlay: no saved layout "' + name + '"', 'err');
      return;
    }
    layers = cloneLayers(store[name]);
    selId = null;
    commit();
    renderAll();
    layoutName.value = name;
    emitStatus('overlay: layout "' + name + '" loaded', 'ok');
  }

  // ---- stage fit + pointer interactions ----------------------------------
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
  // Media-query relayouts (column stacking) change the wrap size without a
  // window resize; watch the wrap itself so the stage always refits.
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => {
      if (!stillMounted()) { ro.disconnect(); return; }
      fitStage();
    });
    ro.observe(stageWrap);
  }

  // ---- keyboard: undo/redo, delete, escape --------------------------------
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
    if (galleryOpen) {
      // the modal owns the keyboard while open: esc dismisses, all else idle
      if (e.key === 'Escape') {
        e.preventDefault();
        closeGallery();
      }
      return;
    }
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
    if (e.key === 'Escape') select(null);
  }
  bind(document, 'keydown', onKey);

  // ---- PNG + JSON export --------------------------------------------------
  function exportAt(w, h) {
    return async () => {
      try {
        await imagesReady(layers);
        await exportPNG(layers, { w, h, brand: brand.get() }, 'backstage-' + w + 'x' + h + '.png');
        emitStatus('overlay: exported ' + w + 'x' + h + ' PNG', 'ok');
      } catch (err) {
        emitStatus('overlay: export failed \u2014 ' + (err && err.message ? err.message : err), 'err');
      }
    };
  }

  // ---- brand input sync ---------------------------------------------------
  function syncBrandInputs() {
    const b = brand.get();
    brandName.value = b.name;
    brandTagline.value = b.tagline;
    brandAccent.value = hex6(b.accent);
  }

  // ---- boot ---------------------------------------------------------------
  syncBrandInputs();
  layoutName.value = 'starting-soon';
  refreshLoadSelect('');
  commit(); // initial state, so undo() has something to step back to
  renderAll();
  fitStage();
  requestAnimationFrame(fitStage); // once layout/paint settles
  emitStatus('overlay: ready \u2014 load a preset or click a layer', 'ok');
}

registerTool('overlay', {
  title: 'Overlay',
  group: 'MAKE',
  mount(panel) {
    buildOverlay(panel);
  },
});
