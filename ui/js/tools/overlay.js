// SHOWDECK — Overlay maker (route #/overlay).
// Powered by core/editor-shell.js with 20 live-preview presets, saved layouts,
// 16:9 & 9:16 vertical TikTok canvas toggle, and multi-resolution PNG export.

import { registerTool, emitStatus } from '../main.js';
import * as brand from '../store/brand.js';
import { cloneLayers, LAYER_TYPES } from '../core/layers.js';
import { renderDOM } from '../core/render-dom.js';
import { PRESETS, PRESET_META } from '../core/presets.js';
import { mountLayerEditor, createJsonFilePicker } from '../core/editor-shell.js';

const STORE_KEY = 'showdeck.overlays';
const GROUP_ORDER = ['screens', 'lower-thirds', 'alerts', 'counters', 'frames'];
const GROUP_TITLES = {
  screens: 'SCREENS',
  'lower-thirds': 'LOWER THIRDS',
  alerts: 'ALERTS',
  counters: 'COUNTERS',
  frames: 'FRAMES',
};

function ensureGalleryStyles() {
  if (document.getElementById('ov-gallery-css')) return;
  const style = document.createElement('style');
  style.id = 'ov-gallery-css';
  style.textContent = `
.ov-gallery-backdrop {
  position: fixed; inset: 0; z-index: 60;
  background: rgba(0, 0, 0, 0.65);
  display: flex; align-items: center; justify-content: center; padding: 24px;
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
.ov-gallery-title { font-size: 14px; font-weight: 700; }
.ov-gallery-body { overflow-y: auto; padding: 4px 16px 18px; }
.ov-gallery-group-label {
  font-size: 10px; font-weight: 600; letter-spacing: 0.12em;
  color: var(--muted); margin: 14px 0 8px;
}
.ov-gallery-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(196px, 1fr)); gap: 10px; }
.ov-gallery-card {
  display: flex; flex-direction: column; gap: 6px; text-align: left;
  background: var(--panel-2); color: var(--text);
  border: 1px solid var(--border); border-radius: 10px;
  padding: 8px; font: inherit; cursor: pointer;
}
.ov-gallery-card:hover { border-color: var(--accent); background: var(--accent-dim); }
.ov-gallery-preview {
  width: 176px; height: 99px; flex: none; align-self: center;
  border-radius: 6px; overflow: hidden; background: #000;
}
.ov-gallery-card-label { font-size: 12.5px; font-weight: 700; }
.ov-gallery-card-blurb { font-size: 11px; line-height: 1.35; color: var(--muted); }
`;
  document.head.appendChild(style);
}

function readOverlays() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}

function writeOverlays(store) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
    return true;
  } catch {
    return false;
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

registerTool('overlay', {
  title: 'Overlay',
  group: 'MAKE',
  mount(panel) {
    ensureGalleryStyles();

    let galleryOpen = false;
    let saveFailed = false;
    function onBeforeUnload(e) {
      if (!saveFailed) return;
      e.preventDefault();
      e.returnValue = '';
    }
    window.addEventListener('beforeunload', onBeforeUnload);
    function onEsc(e) {
      if (e.key === 'Escape') closeGallery();
    }
    function closeGallery() {
      if (!galleryOpen) return;
      window.removeEventListener('keydown', onEsc);
      galleryOpen = false;
      const b = document.getElementById('ov-gallery');
      if (b) b.remove();
    }

    const ed = mountLayerEditor(panel, {
      title: 'Overlay',
      toolName: 'overlay',
      initialLayers: PRESETS['starting-soon'],
      allowVertical: true,
      emitStatus,
      isModalOpen: () => galleryOpen,
      onUnmount() {
        window.removeEventListener('beforeunload', onBeforeUnload);
        closeGallery();
      },
    });

    // Toolbar: Preset Gallery button
    const galleryBtn = document.createElement('button');
    galleryBtn.type = 'button';
    galleryBtn.className = 'ed-btn active';
    galleryBtn.textContent = '✦ Preset Gallery (20)';
    galleryBtn.addEventListener('click', openGallery);
    ed.toolbarSlot.appendChild(galleryBtn);

    // Center top: Save / Load layout row
    const layoutRow = document.createElement('div');
    layoutRow.className = 'ed-inline';
    const lbl = document.createElement('label');
    lbl.textContent = 'layout';
    const layoutName = document.createElement('input');
    layoutName.type = 'text';
    layoutName.placeholder = 'layout name';
    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'ed-btn';
    saveBtn.textContent = 'Save';
    const loadSelect = document.createElement('select');
    const newBtn = document.createElement('button');
    newBtn.type = 'button';
    newBtn.className = 'ed-btn';
    newBtn.textContent = 'Clear';
    newBtn.addEventListener('click', () => {
      ed.setLayers([]);
      emitStatus('overlay: empty layout', 'ok');
    });
    const brandLink = document.createElement('a');
    brandLink.href = '#/brand';
    brandLink.className = 'ed-btn';
    brandLink.style.textDecoration = 'none';
    brandLink.textContent = 'Edit Brand Kit →';

    layoutRow.append(lbl, layoutName, saveBtn, loadSelect, newBtn, brandLink);
    ed.centerTopSlot.appendChild(layoutRow);

    function refreshSaved(keep) {
      loadSelect.replaceChildren();
      const first = document.createElement('option');
      first.value = '';
      first.textContent = '— load saved —';
      loadSelect.appendChild(first);
      for (const name of Object.keys(readOverlays()).sort()) {
        const o = document.createElement('option');
        o.value = name;
        o.textContent = name;
        loadSelect.appendChild(o);
      }
      if (keep && readOverlays()[keep]) loadSelect.value = keep;
    }

    saveBtn.addEventListener('click', () => {
      const name = layoutName.value.trim();
      if (!name) { emitStatus('overlay: enter a layout name first', 'warn'); return; }
      const store = readOverlays();
      store[name] = cloneLayers(ed.getLayers());
      if (!writeOverlays(store)) {
        saveFailed = true;
        emitStatus('overlay: could not save "' + name + '" — browser storage is full or unavailable', 'err');
        return;
      }
      saveFailed = false;
      refreshSaved(name);
      emitStatus('overlay: saved "' + name + '"', 'ok');
    });

    loadSelect.addEventListener('change', () => {
      const name = loadSelect.value;
      if (!name) return;
      const store = readOverlays();
      if (!Array.isArray(store[name])) return;
      ed.setLayers(store[name]);
      layoutName.value = name;
      emitStatus('overlay: loaded "' + name + '"', 'ok');
    });
    refreshSaved();

    // Center bottom: Export PNGs + JSON
    const exportRow = document.createElement('div');
    exportRow.className = 'ed-exports';
    const expLbl = document.createElement('div');
    expLbl.className = 'ed-section-label';
    expLbl.textContent = 'EXPORT';
    exportRow.appendChild(expLbl);

    for (const [w, h] of [[1920, 1080], [1280, 720], [1080, 1920]]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ed-btn';
      b.textContent = 'PNG ' + w + '×' + h;
      b.addEventListener('click', () => {
        const slug = (layoutName.value.trim() || 'overlay').replace(/[^a-z0-9_-]+/gi, '-');
        ed.exportAt(w, h, `${slug}-${w}x${h}.png`);
      });
      exportRow.appendChild(b);
    }

    const expJson = document.createElement('button');
    expJson.type = 'button';
    expJson.className = 'ed-btn';
    expJson.textContent = 'Export JSON';
    expJson.addEventListener('click', () => {
      downloadText(JSON.stringify(ed.getLayers(), null, 2), 'showdeck-overlay.json', 'application/json');
      emitStatus('overlay: layout JSON downloaded', 'ok');
    });

    const { button: impBtn, input: impIn } = createJsonFilePicker((f) => {
      f.text().then((txt) => {
        const data = JSON.parse(txt);
        const arr = Array.isArray(data) ? data : (data && Array.isArray(data.layers) ? data.layers : null);
        const clean = (arr || []).filter((x) => x && typeof x === 'object' && LAYER_TYPES.includes(x.type));
        if (!clean.length) throw new Error('no valid layers found');
        for (const x of clean) if (!x.id) x.id = 'imp-' + Math.random().toString(36).slice(2, 9);
        ed.setLayers(clean);
        emitStatus('overlay: imported ' + clean.length + ' layers', 'ok');
      }).catch((err) => emitStatus('overlay: ' + err.message, 'err'));
    });

    exportRow.append(expJson, impBtn, impIn);
    ed.centerBottomSlot.appendChild(exportRow);

    // Preset Gallery Modal
    function openGallery() {
      if (galleryOpen) return;
      galleryOpen = true;
      const backdrop = document.createElement('div');
      backdrop.className = 'ov-gallery-backdrop';
      backdrop.id = 'ov-gallery';
      const dialog = document.createElement('div');
      dialog.className = 'ov-gallery';
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');

      const head = document.createElement('div');
      head.className = 'ov-gallery-head';
      const t = document.createElement('div');
      t.className = 'ov-gallery-title';
      t.textContent = 'Overlay Preset Gallery';
      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'ed-btn';
      closeBtn.textContent = '✕ Close';
      closeBtn.addEventListener('click', closeGallery);
      head.append(t, closeBtn);

      const body = document.createElement('div');
      body.className = 'ov-gallery-body';
      for (const group of GROUP_ORDER) {
        const keys = Object.keys(PRESETS).filter((k) => PRESET_META[k].group === group);
        if (!keys.length) continue;
        const gl = document.createElement('div');
        gl.className = 'ov-gallery-group-label';
        gl.textContent = GROUP_TITLES[group];
        const grid = document.createElement('div');
        grid.className = 'ov-gallery-grid';
        for (const key of keys) {
          const meta = PRESET_META[key];
          const card = document.createElement('button');
          card.type = 'button';
          card.className = 'ov-gallery-card';
          const prev = document.createElement('div');
          prev.className = 'ov-gallery-preview';
          renderDOM(cloneLayers(PRESETS[key]), { w: 176, h: 99, brand: brand.get() }, prev);
          const cl = document.createElement('div');
          cl.className = 'ov-gallery-card-label';
          cl.textContent = meta.label;
          const cb = document.createElement('div');
          cb.className = 'ov-gallery-card-blurb';
          cb.textContent = meta.blurb;
          card.append(prev, cl, cb);
          card.addEventListener('click', () => {
            ed.setLayers(PRESETS[key]);
            layoutName.value = key;
            if (key === 'vertical-hero') ed.setAspect('9:16');
            emitStatus('overlay: preset "' + meta.label + '" loaded', 'ok');
            closeGallery();
          });
          grid.appendChild(card);
        }
        body.append(gl, grid);
      }

      dialog.append(head, body);
      backdrop.appendChild(dialog);
      backdrop.addEventListener('click', (e) => { if (e.target === backdrop) closeGallery(); });
      document.body.appendChild(backdrop);
      window.addEventListener('keydown', onEsc);
      closeBtn.focus();
    }
    return ed.unmount;
  },
});
