// SHOWDECK — Thumbnail maker (route #/thumb).
// Powered by core/editor-shell.js with chroma-key & corner-flood subject
// cutout, eyedropper color picker, SPLIT preset with bold outlined text FX,
// resize handles, snap guides, and 1280x720 PNG export.

import { registerTool, emitStatus } from '../main.js';
import { newLayer } from '../core/layers.js';
import { keyChroma, floodFromCorners, toCanvasData } from '../core/keying.js';
import { mountLayerEditor } from '../core/editor-shell.js';

const GREEN_KEY = [0, 177, 64];
const BLUE_KEY = [0, 71, 187];

function ensureThumbStyles() {
  if (document.getElementById('th-extra-css')) return;
  const style = document.createElement('style');
  style.id = 'th-extra-css';
  style.textContent = `
.th-subj-canvas {
  width: 100%; height: auto; display: block; margin: 8px 0 4px;
  border: 1px solid var(--border); border-radius: 6px; background: #000;
}
.th-subj-canvas.th-picking { cursor: crosshair; outline: 2px dashed var(--accent); outline-offset: 1px; }
.th-key-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin: 8px 0; }
.th-swatch { width: 22px; height: 22px; flex: none; border: 1px solid var(--border); border-radius: 5px; display: inline-block; }
.th-slider-row {
  display: grid; grid-template-columns: 44px 1fr 34px; gap: 6px;
  align-items: center; margin: 6px 0; font-size: 12px;
}
.th-slider-row label { color: var(--muted); }
.th-slider-row input[type="range"] { width: 100%; accent-color: var(--accent); }
.th-val { color: var(--muted); font-size: 11px; text-align: right; font-variant-numeric: tabular-nums; }
.th-note { font-size: 11px; color: var(--muted); margin: 4px 0 10px; line-height: 1.4; }
`;
  document.head.appendChild(style);
}

function rgbHex(rgb) {
  return '#' + rgb.map((v) => String(Math.max(0, Math.min(255, Math.round(v))).toString(16)).padStart(2, '0')).join('');
}

registerTool('thumb', {
  title: 'Thumbnail',
  group: 'MAKE',
  mount(panel) {
    ensureThumbStyles();

    let subject = null;   // { raw: ImageData, layerId }
    let bgLayerId = null;
    let armed = false;
    const key = { mode: 'chroma', rgb: [...GREEN_KEY], t1: 30, t2: 60, tol: 40 };

    const ed = mountLayerEditor(panel, {
      title: 'Thumbnail',
      toolName: 'thumb',
      initialLayers: [],
      allowVertical: false,
      showPalette: false,
      layersInRight: true,
      emitStatus,
    });

    // ---- Left Column: Background + Subject + Keying ----------------------
    const left = ed.leftTopSlot;

    const bgSec = document.createElement('div');
    bgSec.className = 'ed-section-label';
    bgSec.textContent = 'BACKGROUND';
    const bgBtn = document.createElement('button');
    bgBtn.type = 'button';
    bgBtn.className = 'ed-btn';
    bgBtn.textContent = '+ Background image';
    const bgHint = document.createElement('div');
    bgHint.className = 'th-note';
    bgHint.textContent = 'Gameplay still or photo — fills the full 1280×720 frame.';

    const subjSec = document.createElement('div');
    subjSec.className = 'ed-section-label';
    subjSec.textContent = 'SUBJECT & KEYING';
    const subjBtn = document.createElement('button');
    subjBtn.type = 'button';
    subjBtn.className = 'ed-btn';
    subjBtn.textContent = '+ Subject image';

    const subjCanvas = document.createElement('canvas');
    subjCanvas.className = 'th-subj-canvas';
    subjCanvas.width = 2;
    subjCanvas.height = 2;
    subjCanvas.title = 'Arm eyedropper, then click a background pixel to key on it';

    const modeRow = document.createElement('div');
    modeRow.className = 'th-key-row';
    const modeLbl = document.createElement('label');
    modeLbl.textContent = 'key';
    modeLbl.style.cssText = 'font-size:12px;color:var(--muted)';
    const modeSelect = document.createElement('select');
    modeSelect.style.cssText = 'background:var(--panel-2);color:var(--text);border:1px solid var(--border);border-radius:6px;padding:4px 7px;font:inherit;font-size:12px;flex:1';
    for (const [val, txt] of [
      ['off', 'off — no key'],
      ['chroma', 'chroma — green/blue'],
      ['wall', 'wall — plain backdrop'],
    ]) {
      const o = document.createElement('option');
      o.value = val;
      o.textContent = txt;
      modeSelect.appendChild(o);
    }
    modeSelect.value = key.mode;
    modeRow.append(modeLbl, modeSelect);

    const keyControls = document.createElement('div');

    // Also add quick "+ Title text" button in left column
    const txtSec = document.createElement('div');
    txtSec.className = 'ed-section-label ed-gap-top';
    txtSec.textContent = 'TITLE & SHAPES';
    const quickRow = document.createElement('div');
    quickRow.className = 'ed-palette';
    const addTitleBtn = document.createElement('button');
    addTitleBtn.type = 'button';
    addTitleBtn.className = 'ed-btn';
    addTitleBtn.textContent = '+ Bold title';
    addTitleBtn.addEventListener('click', () => {
      ed.addLayer(Object.assign(newLayer('text'), {
        text: 'EPIC STREAM',
        x: 0.32, y: 0.45, w: 0.56, h: 0.22, size: 0.13,
        strokeWidth: 7, strokeColor: '#000000', shadow: true,
      }));
    });
    const addBadgeBtn = document.createElement('button');
    addBadgeBtn.type = 'button';
    addBadgeBtn.className = 'ed-btn';
    addBadgeBtn.textContent = '+ Pill badge';
    addBadgeBtn.addEventListener('click', () => {
      ed.addLayer(Object.assign(newLayer('text'), {
        text: 'LIVE NOW',
        x: 0.22, y: 0.16, w: 0.28, h: 0.1, size: 0.055,
        fill: '#ffffff', pillBg: true, pillColor: '#e63946ee', shadow: true,
      }));
    });
    quickRow.append(addTitleBtn, addBadgeBtn);

    const bgInput = document.createElement('input');
    bgInput.type = 'file';
    bgInput.accept = 'image/*';
    bgInput.className = 'ed-hidden';
    bgBtn.addEventListener('click', () => bgInput.click());

    const subjInput = document.createElement('input');
    subjInput.type = 'file';
    subjInput.accept = 'image/*';
    subjInput.className = 'ed-hidden';
    subjBtn.addEventListener('click', () => subjInput.click());

    left.append(bgSec, bgBtn, bgHint, subjSec, subjBtn, subjCanvas, modeRow, keyControls, txtSec, quickRow, bgInput, subjInput);

    // ---- Center top: SPLIT preset + Clear --------------------------------
    const topRow = document.createElement('div');
    topRow.className = 'ed-inline';
    const splitBtn = document.createElement('button');
    splitBtn.type = 'button';
    splitBtn.className = 'ed-btn active';
    splitBtn.textContent = '✦ SPLIT Layout Preset';
    splitBtn.addEventListener('click', applySplit);
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'ed-btn';
    clearBtn.textContent = 'Clear canvas';
    clearBtn.addEventListener('click', () => {
      bgLayerId = null;
      if (subject) subject.layerId = null;
      ed.setLayers([]);
      emitStatus('thumb: cleared', 'ok');
    });
    topRow.append(splitBtn, clearBtn);
    ed.centerTopSlot.appendChild(topRow);

    // ---- Center bottom: Export PNG 1280x720 ------------------------------
    const exportRow = document.createElement('div');
    exportRow.className = 'ed-exports';
    const expLbl = document.createElement('div');
    expLbl.className = 'ed-section-label';
    expLbl.textContent = 'EXPORT';
    const expBtn = document.createElement('button');
    expBtn.type = 'button';
    expBtn.className = 'ed-btn active';
    expBtn.textContent = 'Export PNG 1280×720';
    expBtn.addEventListener('click', () => ed.exportAt(1280, 720, 'showdeck-thumbnail.png'));
    exportRow.append(expLbl, expBtn);
    ed.centerBottomSlot.appendChild(exportRow);

    // ---- Keying & Image Loading ------------------------------------------
    function upsertSubjectLayer(dataUrl) {
      const layers = ed.getLayers();
      let l = subject && subject.layerId ? layers.find((x) => x.id === subject.layerId) : null;
      if (!l) {
        l = Object.assign(newLayer('image'), { src: dataUrl, x: 0.72, y: 0.55, w: 0.44, h: 0.85, fit: 'contain', z: 5 });
        subject.layerId = l.id;
        layers.push(l);
      } else {
        l.src = dataUrl;
      }
      ed.renderAll();
    }

    function applyKey() {
      if (!subject) return;
      let out = subject.raw;
      if (key.mode === 'chroma') out = keyChroma(subject.raw, key.rgb, key.t1, key.t2);
      else if (key.mode === 'wall') out = floodFromCorners(subject.raw, key.tol);
      const work = document.createElement('canvas');
      work.width = out.width;
      work.height = out.height;
      work.getContext('2d').putImageData(toCanvasData(out), 0, 0);
      upsertSubjectLayer(work.toDataURL('image/png'));
    }

    function renderKeyControls() {
      keyControls.replaceChildren();
      if (key.mode === 'off') return;
      if (key.mode === 'chroma') {
        const row = document.createElement('div');
        row.className = 'th-key-row';
        const sw = document.createElement('span');
        sw.className = 'th-swatch';
        sw.style.background = rgbHex(key.rgb);
        const greenB = document.createElement('button');
        greenB.type = 'button'; greenB.className = 'ed-btn'; greenB.textContent = 'Green';
        greenB.addEventListener('click', () => { key.rgb = [...GREEN_KEY]; renderKeyControls(); applyKey(); });
        const blueB = document.createElement('button');
        blueB.type = 'button'; blueB.className = 'ed-btn'; blueB.textContent = 'Blue';
        blueB.addEventListener('click', () => { key.rgb = [...BLUE_KEY]; renderKeyControls(); applyKey(); });
        const pickB = document.createElement('button');
        pickB.type = 'button';
        pickB.className = 'ed-btn' + (armed ? ' active' : '');
        pickB.textContent = armed ? 'Click image...' : 'Eyedropper';
        pickB.addEventListener('click', () => {
          armed = !armed;
          subjCanvas.classList.toggle('th-picking', armed);
          renderKeyControls();
        });
        row.append(sw, greenB, blueB, pickB);
        keyControls.appendChild(row);

        const addRange = (label, field, min, max) => {
          const r = document.createElement('div');
          r.className = 'th-slider-row';
          const l = document.createElement('label'); l.textContent = label;
          const inp = document.createElement('input');
          inp.type = 'range'; inp.min = String(min); inp.max = String(max); inp.value = String(key[field]);
          const val = document.createElement('span'); val.className = 'th-val'; val.textContent = String(key[field]);
          inp.addEventListener('input', () => {
            key[field] = Number(inp.value);
            val.textContent = String(key[field]);
            applyKey();
          });
          r.append(l, inp, val);
          keyControls.appendChild(r);
        };
        addRange('t1', 't1', 0, 120);
        addRange('t2', 't2', 5, 160);
      } else if (key.mode === 'wall') {
        const r = document.createElement('div');
        r.className = 'th-slider-row';
        const l = document.createElement('label'); l.textContent = 'tol';
        const inp = document.createElement('input');
        inp.type = 'range'; inp.min = '5'; inp.max = '140'; inp.value = String(key.tol);
        const val = document.createElement('span'); val.className = 'th-val'; val.textContent = String(key.tol);
        inp.addEventListener('input', () => {
          key.tol = Number(inp.value);
          val.textContent = String(key.tol);
          applyKey();
        });
        r.append(l, inp, val);
        keyControls.appendChild(r);
      }
    }

    modeSelect.addEventListener('change', () => {
      key.mode = modeSelect.value;
      armed = false;
      subjCanvas.classList.remove('th-picking');
      renderKeyControls();
      if (subject) { applyKey(); ed.commit(); }
    });

    subjCanvas.addEventListener('click', (e) => {
      if (!armed || !subject) return;
      const rect = subjCanvas.getBoundingClientRect();
      const px = Math.max(0, Math.min(subjCanvas.width - 1, Math.floor(((e.clientX - rect.left) / rect.width) * subjCanvas.width)));
      const py = Math.max(0, Math.min(subjCanvas.height - 1, Math.floor(((e.clientY - rect.top) / rect.height) * subjCanvas.height)));
      const idx = (py * subject.raw.width + px) * 4;
      key.rgb = [subject.raw.data[idx], subject.raw.data[idx + 1], subject.raw.data[idx + 2]];
      armed = false;
      subjCanvas.classList.remove('th-picking');
      renderKeyControls();
      applyKey();
      ed.commit();
      emitStatus('thumb: keyed color ' + rgbHex(key.rgb), 'ok');
    });

    bgInput.addEventListener('change', () => {
      const file = bgInput.files && bgInput.files[0];
      bgInput.value = '';
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const layers = ed.getLayers();
        let l = layers.find((x) => x.id === bgLayerId);
        if (!l) {
          l = Object.assign(newLayer('image'), { fit: 'cover' });
          bgLayerId = l.id;
          layers.push(l);
        }
        Object.assign(l, { src: String(reader.result), x: 0.5, y: 0.5, w: 1, h: 1, z: -10 });
        ed.commit();
        ed.renderAll();
        emitStatus('thumb: background loaded', 'ok');
      };
      reader.readAsDataURL(file);
    });

    subjInput.addEventListener('change', () => {
      const file = subjInput.files && subjInput.files[0];
      subjInput.value = '';
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          subjCanvas.width = img.naturalWidth;
          subjCanvas.height = img.naturalHeight;
          const ctx = subjCanvas.getContext('2d');
          ctx.drawImage(img, 0, 0);
          subject = {
            raw: ctx.getImageData(0, 0, subjCanvas.width, subjCanvas.height),
            layerId: subject ? subject.layerId : null,
          };
          applyKey();
          ed.commit();
          emitStatus('thumb: subject loaded & keyed', 'ok');
        };
        img.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    });

    function applySplit() {
      const existing = ed.getLayers();
      const bg = existing.find((x) => x.id === bgLayerId);
      const subj = subject && subject.layerId ? existing.find((x) => x.id === subject.layerId) : null;
      const next = [];
      if (bg) next.push({ ...bg, x: 0.5, y: 0.5, w: 1, h: 1, rot: 0, z: -10 });
      else next.push(Object.assign(newLayer('rect'), { x: 0.5, y: 0.5, w: 1, h: 1, fill: '#14161e', z: -10 }));

      next.push(Object.assign(newLayer('bars'), { x: 0.5, y: 0.5, w: 0.015, h: 1.0, accent: true, z: 1 }));
      if (subj) next.push({ ...subj, x: 0.74, y: 0.54, w: 0.44, h: 0.86, rot: -4, z: 4 });

      next.push(Object.assign(newLayer('text'), {
        text: '{brand.name}', x: 0.27, y: 0.4, w: 0.46, h: 0.2, size: 0.11,
        fill: '#ffffff', strokeWidth: 7, strokeColor: '#000000', shadow: true, z: 8,
      }));
      next.push(Object.assign(newLayer('text'), {
        text: '{brand.tagline}', x: 0.27, y: 0.62, w: 0.44, h: 0.12, size: 0.055,
        fill: '#ffffff', pillBg: true, pillColor: '#e63946dd', shadow: true, z: 9,
      }));
      ed.setLayers(next);
      emitStatus('thumb: SPLIT preset applied', 'ok');
    }

    renderKeyControls();
    return ed.unmount;
  },
});
