// BACKSTAGE — Scene maker (Phase 4, task 4.1).
//
// A second full-scene editor on the shared layer engine, structured exactly
// like overlay.js: palette + layer list (left), scaled DOM stage (center),
// props panel (right). The design is a 1920x1080 scene; the editor stage is
// a 1280x720 DOM element transform-scaled to fit (identical 16:9, so the
// fraction geometry renders the same), and PNG export re-renders through
// core/render-canvas.js at the full 1920x1080.
//
// Built-in templates are plain layer arrays at the top of this file, in the
// EXACT layers.js schema. Saved templates round-trip through
// store/templates.js (localStorage 'backstage.templates' + JSON files).
// Interactions beyond overlay.js: arrow-key nudge (1% per press, 0.1% with
// shift) and wheel-over-selected-layer scaling (w and h together).
//
// Plain ES module: no build step, no network, DOM built with
// document.createElement, styles scoped under .sc-* and injected as
// <style id="scene-styles">.

import { registerTool, emitStatus } from '../main.js';
import * as brand from '../store/brand.js';
import * as templates from '../store/templates.js';
import { emit as busEmit } from '../core/bus.js';
import { push as histPush, undo as histUndo, redo as histRedo } from '../core/history.js';
import { newLayer, sortLayers, cloneLayers, layerBox } from '../core/layers.js';
import { renderDOM } from '../core/render-dom.js';
import { imagesReady, exportPNG } from '../core/render-canvas.js';

// ---- built-in templates ---------------------------------------------------
//
// Full-scene layouts for a 1920x1080 frame, expressed as center-anchored
// fractions (0..1) so they render identically on the 1280x720 stage and at
// every export size. Pure data: the editor loads them with cloneLayers().

const BUILT_INS = {
  // An empty stage.
  blank: [],

  // Full-width dark banner in the low third: accent strip along its top
  // edge, huge BREAKING plus a brand-name line, and a ticker bar across the
  // very bottom of the frame.
  'breaking-news': [
    {
      id: 'bn-banner', type: 'rect', x: 0.5, y: 0.78, w: 1.0, h: 0.2,
      rot: 0, opacity: 1, z: 1,
      fill: '#111213ee', accent: false, radius: 0,
    },
    {
      id: 'bn-strip', type: 'bars', x: 0.5, y: 0.686, w: 1.0, h: 0.012,
      rot: 0, opacity: 1, z: 2,
      fill: '#ffffff', accent: true, radius: 0,
    },
    {
      id: 'bn-breaking', type: 'text', x: 0.5, y: 0.75, w: 0.96, h: 0.11,
      rot: 0, opacity: 1, z: 3,
      text: 'BREAKING', size: 0.08, fill: '#ffffff', accent: false,
      align: 'center', weight: 900,
    },
    {
      id: 'bn-brand', type: 'text', x: 0.5, y: 0.845, w: 0.96, h: 0.06,
      rot: 0, opacity: 1, z: 4,
      text: '{brand.name}', size: 0.04, fill: '#cccccc', accent: false,
      align: 'center', weight: 700,
    },
    {
      id: 'bn-ticker', type: 'bars', x: 0.5, y: 0.965, w: 1.0, h: 0.05,
      rot: 0, opacity: 1, z: 5,
      fill: '#111213ee', accent: false, radius: 0,
    },
    {
      id: 'bn-ticker-text', type: 'text', x: 0.5, y: 0.965, w: 0.96, h: 0.05,
      rot: 0, opacity: 1, z: 6,
      text: 'LIVE NOW \u2014 {brand.tagline}', size: 0.026, fill: '#ffffff',
      accent: false, align: 'left', weight: 700,
    },
  ],

  // Two big semi-transparent plates left and right (the right one in the
  // brand accent), PLAYER 1 / PLAYER 2 labels, and a huge center VS.
  versus: [
    {
      id: 'vs-left', type: 'rect', x: 0.26, y: 0.5, w: 0.44, h: 0.72,
      rot: 0, opacity: 0.85, z: 1,
      fill: '#111213cc', accent: false, radius: 0.01,
    },
    {
      id: 'vs-right', type: 'rect', x: 0.74, y: 0.5, w: 0.44, h: 0.72,
      rot: 0, opacity: 0.85, z: 2,
      fill: '#ffffff', accent: true, radius: 0.01,
    },
    {
      id: 'vs-p1', type: 'text', x: 0.26, y: 0.5, w: 0.4, h: 0.14,
      rot: 0, opacity: 1, z: 3,
      text: 'PLAYER 1', size: 0.075, fill: '#ffffff', accent: false,
      align: 'center', weight: 900,
    },
    {
      id: 'vs-p2', type: 'text', x: 0.74, y: 0.5, w: 0.4, h: 0.14,
      rot: 0, opacity: 1, z: 4,
      text: 'PLAYER 2', size: 0.075, fill: '#ffffff', accent: false,
      align: 'center', weight: 900,
    },
    {
      id: 'vs-center', type: 'text', x: 0.5, y: 0.5, w: 0.26, h: 0.34,
      rot: 0, opacity: 1, z: 5,
      text: 'VS', size: 0.2, fill: '#ffffff', accent: false,
      align: 'center', weight: 900,
    },
  ],

  // A dark full-frame veil at low opacity, five thin vertical accent bars
  // spread across the frame, and a WAITING-FOR brand text on top.
  'behind-bars': [
    {
      id: 'bb-frame', type: 'rect', x: 0.5, y: 0.5, w: 1.0, h: 1.0,
      rot: 0, opacity: 0.55, z: 1,
      fill: '#0a0a0c', accent: false, radius: 0,
    },
    {
      id: 'bb-bar-1', type: 'bars', x: 0.2, y: 0.5, w: 0.02, h: 1.0,
      rot: 0, opacity: 0.9, z: 2,
      fill: '#ffffff', accent: true, radius: 0,
    },
    {
      id: 'bb-bar-2', type: 'bars', x: 0.35, y: 0.5, w: 0.02, h: 1.0,
      rot: 0, opacity: 0.9, z: 3,
      fill: '#ffffff', accent: true, radius: 0,
    },
    {
      id: 'bb-bar-3', type: 'bars', x: 0.5, y: 0.5, w: 0.02, h: 1.0,
      rot: 0, opacity: 0.9, z: 4,
      fill: '#ffffff', accent: true, radius: 0,
    },
    {
      id: 'bb-bar-4', type: 'bars', x: 0.65, y: 0.5, w: 0.02, h: 1.0,
      rot: 0, opacity: 0.9, z: 5,
      fill: '#ffffff', accent: true, radius: 0,
    },
    {
      id: 'bb-bar-5', type: 'bars', x: 0.8, y: 0.5, w: 0.02, h: 1.0,
      rot: 0, opacity: 0.9, z: 6,
      fill: '#ffffff', accent: true, radius: 0,
    },
    {
      id: 'bb-waiting', type: 'text', x: 0.5, y: 0.5, w: 0.9, h: 0.14,
      rot: 0, opacity: 1, z: 7,
      text: 'WAITING FOR {brand.name}', size: 0.08, fill: '#ffffff',
      accent: false, align: 'center', weight: 900,
    },
  ],

  // Hero STARTING SOON, brand tagline, accent bar, follow handle at bottom.
  'starting-soon': [
    {
      id: 'so-hero', type: 'text', x: 0.5, y: 0.42, w: 0.94, h: 0.18,
      rot: 0, opacity: 1, z: 1,
      text: 'STARTING SOON', size: 0.11, fill: '#ffffff', accent: false,
      align: 'center', weight: 900,
    },
    {
      id: 'so-tagline', type: 'text', x: 0.5, y: 0.56, w: 0.8, h: 0.07,
      rot: 0, opacity: 1, z: 2,
      text: '{brand.tagline}', size: 0.05, fill: '#cccccc', accent: false,
      align: 'center', weight: 400,
    },
    {
      id: 'so-bar', type: 'bars', x: 0.5, y: 0.65, w: 0.5, h: 0.012,
      rot: 0, opacity: 1, z: 3,
      fill: '#ffffff', accent: true, radius: 0,
    },
    {
      id: 'so-follow', type: 'text', x: 0.5, y: 0.92, w: 0.9, h: 0.05,
      rot: 0, opacity: 1, z: 4,
      text: 'FOLLOW @ {handle.twitch}', size: 0.028, fill: '#cccccc',
      accent: false, align: 'center', weight: 700,
    },
  ],
};

// ---- constants -------------------------------------------------------------

const DESIGN_W = 1280; // DOM stage px (16:9, same as overlay)
const DESIGN_H = 720;
const EXPORT_W = 1920; // PNG export px (the real design size)
const EXPORT_H = 1080;
const ICONS = { text: 'T', image: '\u25A3', bars: '\u25AC', rect: '\u25A2' };
const MOVE_THRESHOLD = 0.0025; // pointer travel (fractions) before a press counts as a drag
const NUDGE_STEP = 0.01; // arrow keys: 1% of the canvas per press
const NUDGE_STEP_FINE = 0.001; // with shift: one tenth
const WHEEL_FACTOR = 1.02; // wheel scaling per notch, w and h together
const WHEEL_COMMIT_MS = 300; // one history entry per wheel gesture

// ---- scoped styles ---------------------------------------------------------

const CSS = `
/* Scene tool — every rule is scoped under .sc-* / #sc-stage. */
.sc-toolbar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 14px; }
.sc-toolbar .panel-title { margin: 0 14px 0 0; }
.sc-toolbar select, .sc-inline select {
  background: var(--panel-2); color: var(--text);
  border: 1px solid var(--border); border-radius: 7px; padding: 5px 8px; font: inherit;
}
.sc-main { display: grid; grid-template-columns: 205px minmax(0, 1fr) 285px; gap: 14px; align-items: start; }
/* Narrow windows: slim the side columns first, then stack (stage on top). */
@media (max-width: 1240px) {
  .sc-main { grid-template-columns: 170px minmax(0, 1fr) 240px; gap: 10px; }
}
@media (max-width: 980px) {
  .sc-main { grid-template-columns: 1fr; }
  .sc-col { min-width: 0; }
  .sc-center { order: -1; } /* stage first, palette + props below */
}
.sc-btn { white-space: nowrap; }
.sc-col { background: var(--panel); border: 1px solid var(--border); border-radius: 10px; padding: 12px 14px 14px; }
.sc-center { display: flex; flex-direction: column; min-width: 0; }
.sc-section-label {
  font-size: 10px; font-weight: 600; letter-spacing: 0.12em;
  color: var(--muted); margin: 0 0 8px;
}
.sc-col .sc-section-label + .sc-section-label { margin-top: 16px; }
.sc-palette { display: flex; flex-wrap: wrap; gap: 6px; }
.sc-btn {
  background: var(--panel-2); color: var(--text);
  border: 1px solid var(--border); border-radius: 7px;
  padding: 5px 10px; font-size: 12.5px; font-family: inherit; cursor: pointer;
}
.sc-btn:hover { border-color: var(--accent); color: #fff; background: var(--accent-dim); }
.sc-btn.sc-danger:hover { color: var(--accent); }
.sc-layers { display: flex; flex-direction: column; gap: 2px; }
.sc-layer-row {
  display: flex; align-items: center; gap: 6px; padding: 4px 7px;
  border: 1px solid transparent; border-radius: 6px; cursor: pointer;
}
.sc-layer-row:hover { background: var(--panel-2); }
.sc-layer-row.sel { border-color: var(--accent); background: var(--accent-dim); }
.sc-icon { width: 16px; flex: none; text-align: center; font-size: 11px; color: var(--muted); }
.sc-preview {
  flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis;
  white-space: nowrap; font-size: 12px;
}
.sc-mini {
  background: none; border: none; color: var(--muted); font-size: 10px;
  font-family: inherit; padding: 1px 4px; border-radius: 4px; cursor: pointer; flex: none;
}
.sc-mini:hover { color: #fff; background: var(--panel-2); }
.sc-empty { color: var(--muted); font-size: 12px; padding: 6px 2px; }
.sc-inline { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
.sc-inline > label { font-size: 11px; color: var(--muted); }
.sc-inline input[type="text"] {
  background: var(--bg); color: var(--text); border: 1px solid var(--border);
  border-radius: 6px; padding: 4px 8px; font: inherit; font-size: 12.5px; width: 122px;
}
.sc-inline input[type="color"] {
  width: 34px; height: 24px; padding: 0; border: 1px solid var(--border);
  border-radius: 5px; background: var(--bg); cursor: pointer;
}
.sc-stage-wrap {
  position: relative; overflow: hidden;
  border: 1px solid var(--border); border-radius: 8px; margin-bottom: 10px;
}
.sc-stage { transform-origin: 0 0; background: #000; cursor: crosshair; }
.sc-stage > div { cursor: move; }
.sc-stage > .sel {
  outline: 2px dashed #ffffff; outline-offset: 1px;
  box-shadow: 0 0 0 3px rgba(0, 0, 0, 0.45);
}
.sc-exports { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.sc-exports .sc-section-label { margin: 0 6px 0 0; }
.sc-props { display: flex; flex-direction: column; }
.sc-prop {
  display: grid; grid-template-columns: 74px 1fr auto; gap: 8px;
  align-items: center; margin: 6px 0; font-size: 12.5px;
}
.sc-prop > label { color: var(--muted); font-size: 12px; }
.sc-prop input[type="range"] { width: 100%; accent-color: var(--accent); }
.sc-prop input[type="color"] {
  width: 42px; height: 24px; padding: 0; border: 1px solid var(--border);
  border-radius: 5px; background: var(--bg); cursor: pointer; justify-self: start;
}
.sc-prop input[type="number"] {
  background: var(--bg); color: var(--text); border: 1px solid var(--border);
  border-radius: 6px; padding: 3px 6px; font: inherit; width: 64px;
}
.sc-prop select {
  background: var(--panel-2); color: var(--text); border: 1px solid var(--border);
  border-radius: 6px; padding: 3px 6px; font: inherit;
}
.sc-prop input[type="checkbox"] { accent-color: var(--accent); justify-self: start; }
.sc-prop textarea {
  grid-column: 2 / -1; background: var(--bg); color: var(--text);
  border: 1px solid var(--border); border-radius: 6px; padding: 6px 8px;
  font: inherit; font-size: 12.5px; resize: vertical; min-height: 44px;
}
.sc-prop textarea::placeholder { color: var(--muted); }
.sc-val {
  color: var(--muted); font-size: 11px; font-variant-numeric: tabular-nums;
  min-width: 34px; text-align: right;
}
.sc-props-footer { margin-top: 12px; display: flex; gap: 6px; }
.sc-hidden { display: none; }
`;

function ensureStyles() {
  if (document.getElementById('scene-styles')) return;
  const style = document.createElement('style');
  style.id = 'scene-styles';
  style.textContent = CSS;
  document.head.appendChild(style);
}

// ---- tiny DOM helpers (createElement only, like main.js) -------------------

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

// ---- the tool --------------------------------------------------------------

function buildScene(panel) {
  ensureStyles();

  // -- state --------------------------------------------------------------
  let layers = cloneLayers(BUILT_INS['starting-soon']);
  let selId = null;
  let drag = null;
  let wheelTimer = null;
  let geomRefs = {}; // x/y/w/h range inputs in the props panel (synced live)

  // -- listener bookkeeping: everything on window/document removes itself
  //    once this panel is no longer connected (the router wipes #panel). --
  const root = el('div', 'sc-root');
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

  // ---- toolbar: built-in dropdown + undo/redo ----------------------------
  const toolbar = el('div', 'sc-toolbar');
  toolbar.appendChild(el('h1', 'panel-title', 'Scene'));

  const builtinSelect = document.createElement('select');
  builtinSelect.id = 'sc-builtin';
  builtinSelect.title = 'load a built-in scene template';
  builtinSelect.appendChild(option('', '\u2014 built-in \u2014'));
  for (const name of Object.keys(BUILT_INS)) builtinSelect.appendChild(option(name, name));
  builtinSelect.value = 'starting-soon';
  builtinSelect.addEventListener('change', () => loadBuiltIn(builtinSelect.value));
  toolbar.appendChild(builtinSelect);

  const undoBtn = btn('sc-btn', '\u21B6 undo', doUndo, 'undo (ctrl/cmd+z)');
  undoBtn.id = 'sc-undo';
  toolbar.appendChild(undoBtn);
  const redoBtn = btn('sc-btn', '\u21B7 redo', doRedo, 'redo (ctrl/cmd+shift+z or ctrl+y)');
  redoBtn.id = 'sc-redo';
  toolbar.appendChild(redoBtn);

  // ---- main 3-column grid ------------------------------------------------
  const main = el('div', 'sc-main');

  // == left column: palette + layer list ==
  const left = el('div', 'sc-col');
  left.appendChild(el('div', 'sc-section-label', 'ADD LAYER'));
  const palette = el('div', 'sc-palette');
  const addTextBtn = btn('sc-btn', '+ text', () => addLayer(
    Object.assign(newLayer('text'), { text: 'NEW TEXT', w: 0.5, h: 0.08 }),
  ), 'add a text layer');
  addTextBtn.id = 'sc-add-text';
  palette.appendChild(addTextBtn);
  const addBarBtn = btn('sc-btn', '+ bars', () => addLayer(
    Object.assign(newLayer('bars'), { w: 0.4, h: 0.012 }),
  ), 'add a bar');
  addBarBtn.id = 'sc-add-bars';
  palette.appendChild(addBarBtn);
  const addRectBtn = btn('sc-btn', '+ rect', () => addLayer(
    Object.assign(newLayer('rect'), { w: 0.3, h: 0.15 }),
  ), 'add a rectangle');
  addRectBtn.id = 'sc-add-rect';
  palette.appendChild(addRectBtn);
  const addImageBtn = btn('sc-btn', '+ image', () => imageInput.click(), 'add an image layer');
  addImageBtn.id = 'sc-add-image';
  palette.appendChild(addImageBtn);
  left.appendChild(palette);

  left.appendChild(el('div', 'sc-section-label', 'LAYERS'));
  const listBox = el('div', 'sc-layers');
  left.appendChild(listBox);

  const imageInput = document.createElement('input');
  imageInput.type = 'file';
  imageInput.accept = 'image/*';
  imageInput.className = 'sc-hidden';
  imageInput.id = 'sc-image-input';
  imageInput.addEventListener('change', () => {
    const file = imageInput.files && imageInput.files[0];
    imageInput.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onerror = () => emitStatus('scene: could not read image file', 'err');
    reader.onload = () => {
      addLayer(Object.assign(newLayer('image'), { src: String(reader.result), w: 0.3, h: 0.2 }));
      emitStatus('scene: image layer added', 'ok');
    };
    reader.readAsDataURL(file);
  });
  left.appendChild(imageInput);

  // == center column: brand row, template row, stage, exports ==
  const center = el('div', 'sc-col sc-center');

  // Brand quick-row: name / tagline / accent, same store as every tool.
  const brandRow = el('div', 'sc-inline');
  brandRow.appendChild(el('label', null, 'brand'));
  const brandName = document.createElement('input');
  brandName.type = 'text';
  brandName.id = 'sc-brand-name';
  brandName.placeholder = 'name';
  const brandTagline = document.createElement('input');
  brandTagline.type = 'text';
  brandTagline.id = 'sc-brand-tagline';
  brandTagline.placeholder = 'tagline';
  const brandAccent = document.createElement('input');
  brandAccent.type = 'color';
  brandAccent.id = 'sc-brand-accent';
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
    emitStatus('scene: brand saved', 'ok');
  }
  brandName.addEventListener('change', onBrandChange);
  brandTagline.addEventListener('change', onBrandChange);
  brandAccent.addEventListener('change', onBrandChange);
  brandRow.appendChild(brandName);
  brandRow.appendChild(brandTagline);
  brandRow.appendChild(brandAccent);
  center.appendChild(brandRow);

  // SAVE AS TEMPLATE row: name + save, load dropdown, delete, JSON in/out.
  const tplRow = el('div', 'sc-inline');
  tplRow.appendChild(el('label', null, 'template'));
  const tplName = document.createElement('input');
  tplName.type = 'text';
  tplName.id = 'sc-tpl-name';
  tplName.placeholder = 'template name';
  const tplSaveBtn = btn('sc-btn', 'save as template', saveTemplate, 'save the current scene under the name above (localStorage)');
  tplSaveBtn.id = 'sc-tpl-save';
  const tplSelect = document.createElement('select');
  tplSelect.id = 'sc-tpl-load';
  tplSelect.title = 'load a saved template';
  tplSelect.addEventListener('change', () => loadTemplate(tplSelect.value));
  const tplDeleteBtn = btn('sc-btn sc-danger', '\u2715 delete', deleteTemplate, 'delete the selected saved template');
  tplDeleteBtn.id = 'sc-tpl-delete';
  const tplExportBtn = btn('sc-btn', 'export JSON', () => {
    const name = tplSelect.value;
    if (!name) {
      emitStatus('scene: pick a saved template to export', 'warn');
      return;
    }
    if (templates.exportFile(name)) {
      emitStatus('scene: template "' + name + '" JSON downloaded', 'ok');
    } else {
      emitStatus('scene: no saved template "' + name + '"', 'err');
    }
  }, 'download the selected template as backstage-template-NAME.json');
  tplExportBtn.id = 'sc-tpl-export';
  const tplImportInput = document.createElement('input');
  tplImportInput.type = 'file';
  tplImportInput.accept = 'application/json,.json';
  tplImportInput.className = 'sc-hidden';
  tplImportInput.id = 'sc-tpl-import-input';
  tplImportInput.addEventListener('change', () => {
    const file = tplImportInput.files && tplImportInput.files[0];
    tplImportInput.value = '';
    if (!file) return;
    templates.importFile(file)
      .then((name) => {
        refreshTemplateSelect(name);
        emitStatus('scene: template "' + name + '" imported', 'ok');
      })
      .catch((err) => emitStatus('scene: ' + (err && err.message ? err.message : 'import failed'), 'err'));
  });
  const tplImportBtn = btn('sc-btn', 'import JSON', () => tplImportInput.click(), 'import a template JSON file');
  tplImportBtn.id = 'sc-tpl-import';
  tplRow.appendChild(tplName);
  tplRow.appendChild(tplSaveBtn);
  tplRow.appendChild(tplSelect);
  tplRow.appendChild(tplDeleteBtn);
  tplRow.appendChild(tplExportBtn);
  tplRow.appendChild(tplImportBtn);
  tplRow.appendChild(tplImportInput);
  center.appendChild(tplRow);

  const stageWrap = el('div', 'sc-stage-wrap');
  const stage = el('div', 'sc-stage');
  stage.id = 'sc-stage';
  stage.style.background = '#000';
  stageWrap.appendChild(stage);
  center.appendChild(stageWrap);

  const exportRow = el('div', 'sc-exports');
  exportRow.appendChild(el('div', 'sc-section-label', 'EXPORT'));
  const pngBtn = btn('sc-btn', 'PNG ' + EXPORT_W + '\u00D7' + EXPORT_H, exportScenePNG, 'export PNG at ' + EXPORT_W + 'x' + EXPORT_H);
  pngBtn.id = 'sc-export-png';
  exportRow.appendChild(pngBtn);
  center.appendChild(exportRow);

  // == right column: props panel ==
  const right = el('div', 'sc-col');
  right.appendChild(el('div', 'sc-section-label', 'SELECTED LAYER'));
  const propsBox = el('div', 'sc-props');
  propsBox.id = 'sc-props';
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
      listBox.appendChild(el('div', 'sc-empty', 'No layers yet \u2014 add one above or load a built-in.'));
      return;
    }
    for (const l of sorted) {
      const rowEl = el('div', 'sc-layer-row' + (l.id === selId ? ' sel' : ''));
      rowEl.appendChild(el('span', 'sc-icon', ICONS[l.type] || '?'));
      rowEl.appendChild(el('span', 'sc-preview', previewOf(l)));
      rowEl.title = previewOf(l);
      rowEl.addEventListener('click', () => select(l.id));
      rowEl.appendChild(btn('sc-mini', '\u25B2', (ev) => { ev.stopPropagation(); moveZ(l.id, +1); }, 'raise'));
      rowEl.appendChild(btn('sc-mini', '\u25BC', (ev) => { ev.stopPropagation(); moveZ(l.id, -1); }, 'lower'));
      rowEl.appendChild(btn('sc-mini', '\u2715', (ev) => { ev.stopPropagation(); removeLayer(l.id); }, 'delete layer'));
      listBox.appendChild(rowEl);
    }
  }

  function renderProps() {
    geomRefs = {};
    propsBox.replaceChildren();
    const l = layers.find((x) => x.id === selId);
    if (!l) {
      propsBox.appendChild(el('div', 'sc-empty', 'Click a layer on the stage (or in the list) to edit it here.'));
      return;
    }
    propsBox.appendChild(el('div', 'sc-section-label', l.type.toUpperCase() + ' \u00B7 ' + l.id));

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
      const r = el('div', 'sc-prop');
      r.appendChild(el('label', null, labelText));
      r.appendChild(control);
      r.appendChild(valueEl || el('span', 'sc-val', ''));
      propsBox.appendChild(r);
    }
    function rangeRow(labelText, field, min, max, step) {
      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      input.value = String(l[field] ?? 0);
      const val = el('span', 'sc-val', fmt(Number(input.value)));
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

    const foot = el('div', 'sc-props-footer');
    foot.appendChild(btn('sc-btn sc-danger', '\u2715 delete layer', () => removeLayer(l.id), 'the Delete key works too'));
    propsBox.appendChild(foot);
  }

  function renderAll() {
    renderStage();
    renderList();
    renderProps();
  }

  // Live-sync the x/y/w/h sliders while dragging, nudging or wheel-scaling
  // (the props panel is not rebuilt mid-gesture).
  function syncGeom(l) {
    for (const field of ['x', 'y', 'w', 'h']) {
      const ref = geomRefs[field];
      if (!ref) continue;
      ref.input.value = String(l[field]);
      ref.val.textContent = fmt(l[field]);
    }
  }

  // ---- history (layer arrays only; brand + templates have their own stores)
  function commit() {
    histPush(cloneLayers(layers));
  }
  function applyHist(fn, label) {
    const state = fn();
    if (!state) {
      emitStatus('scene: nothing to ' + label, 'warn');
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

  function loadBuiltIn(name) {
    if (!name || !Object.prototype.hasOwnProperty.call(BUILT_INS, name)) return;
    layers = cloneLayers(BUILT_INS[name]); // blank === [] is a valid load
    selId = null;
    commit();
    renderAll();
    emitStatus('scene: built-in "' + name + '" loaded', 'ok');
  }

  // ---- saved templates (store/templates.js) ------------------------------
  function refreshTemplateSelect(keep) {
    tplSelect.replaceChildren(option('', '\u2014 load saved \u2014'));
    for (const name of templates.list()) tplSelect.appendChild(option(name, name));
    tplSelect.value = keep || '';
  }
  function saveTemplate() {
    const name = tplName.value.trim();
    if (!name) {
      emitStatus('scene: name the template first', 'warn');
      return;
    }
    try {
      const saved = templates.save(name, layers);
      refreshTemplateSelect(saved);
      emitStatus('scene: template "' + saved + '" saved', 'ok');
    } catch (err) {
      emitStatus('scene: ' + (err && err.message ? err.message : 'save failed'), 'err');
    }
  }
  function loadTemplate(name) {
    if (!name) return;
    const loaded = templates.load(name);
    if (!loaded) {
      emitStatus('scene: no saved template "' + name + '"', 'err');
      return;
    }
    layers = loaded; // load() already returns a fresh clone
    selId = null;
    builtinSelect.value = '';
    commit();
    renderAll();
    emitStatus('scene: template "' + name + '" loaded', 'ok');
  }
  function deleteTemplate() {
    const name = tplSelect.value;
    if (!name) {
      emitStatus('scene: pick a saved template to delete', 'warn');
      return;
    }
    if (templates.remove(name)) {
      refreshTemplateSelect('');
      emitStatus('scene: template "' + name + '" deleted', 'ok');
    } else {
      emitStatus('scene: no saved template "' + name + '"', 'err');
    }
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
    syncGeom(l);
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

  // Wheel over the SELECTED layer scales w and h together; one history
  // entry per gesture (committed shortly after the last notch).
  function onWheel(e) {
    if (!stillMounted()) return;
    const l = layers.find((x) => x.id === selId);
    if (!l) return;
    const { fx, fy } = stagePoint(e);
    const b = layerBox(l);
    if (fx < b.x0 || fx > b.x1 || fy < b.y0 || fy > b.y1) return; // not over it
    e.preventDefault();
    const factor = e.deltaY < 0 ? WHEEL_FACTOR : 1 / WHEEL_FACTOR;
    l.w = clamp01(l.w * factor);
    l.h = clamp01(l.h * factor);
    renderStage();
    syncGeom(l);
    if (wheelTimer) clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => {
      wheelTimer = null;
      if (stillMounted()) commit();
    }, WHEEL_COMMIT_MS);
  }

  stage.addEventListener('pointerdown', onDown);
  stage.addEventListener('pointermove', onMove);
  stage.addEventListener('pointerup', onUp);
  stage.addEventListener('pointercancel', onUp);
  stage.addEventListener('wheel', onWheel, { passive: false });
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

  // ---- keyboard: undo/redo, delete, nudge, escape -------------------------
  function typingTarget(e) {
    const t = e.target;
    if (!t || typeof t.tagName !== 'string') return false;
    if (t.isContentEditable) return true;
    if (t.tagName === 'TEXTAREA') return true;
    if (t.tagName === 'SELECT') return true;
    if (t.tagName === 'INPUT') {
      const ty = (t.getAttribute('type') || 'text').toLowerCase();
      // range/number inputs take the arrow keys themselves — nudging the
      // layer underneath while a slider is focused would double-edit.
      return ['text', 'search', 'email', 'url', 'password', 'tel', 'number', 'range'].includes(ty);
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
    // Arrow-key nudge on the selected layer: 1% per press, one tenth with
    // shift. Each press is a committed mutation, so undo steps back one.
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      if (typing || !selId) return;
      e.preventDefault();
      const l = layers.find((x) => x.id === selId);
      if (!l) return;
      const step = e.shiftKey ? NUDGE_STEP_FINE : NUDGE_STEP;
      if (e.key === 'ArrowLeft') l.x = clamp01(l.x - step);
      if (e.key === 'ArrowRight') l.x = clamp01(l.x + step);
      if (e.key === 'ArrowUp') l.y = clamp01(l.y - step);
      if (e.key === 'ArrowDown') l.y = clamp01(l.y + step);
      renderStage();
      syncGeom(l);
      commit();
      return;
    }
    if (e.key === 'Escape') select(null);
  }
  bind(document, 'keydown', onKey);

  // ---- PNG export ---------------------------------------------------------
  async function exportScenePNG() {
    try {
      await imagesReady(layers);
      await exportPNG(
        layers,
        { w: EXPORT_W, h: EXPORT_H, brand: brand.get() },
        'backstage-scene-' + EXPORT_W + 'x' + EXPORT_H + '.png',
      );
      emitStatus('scene: exported ' + EXPORT_W + 'x' + EXPORT_H + ' PNG', 'ok');
    } catch (err) {
      emitStatus('scene: export failed \u2014 ' + (err && err.message ? err.message : err), 'err');
    }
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
  refreshTemplateSelect('');
  commit(); // initial state, so undo() has something to step back to
  renderAll();
  fitStage();
  requestAnimationFrame(fitStage); // once layout/paint settles
  emitStatus('scene: ready \u2014 load a built-in or click a layer', 'ok');
}

registerTool('scene', {
  title: 'Scene',
  group: 'MAKE',
  mount(panel) {
    buildScene(panel);
  },
});
