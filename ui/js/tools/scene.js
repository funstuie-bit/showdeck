// SHOWDECK — Scene maker (route #/scene).
// Powered by core/editor-shell.js with built-in full-frame scenes, saved
// templates (store/templates.js), 16:9 / 9:16 toggle, and PNG export.

import { registerTool, emitStatus } from '../main.js';
import * as templates from '../store/templates.js';
import { mountLayerEditor, createJsonFilePicker } from '../core/editor-shell.js';

const BUILT_INS = {
  blank: [],
  'breaking-news': [
    { id: 'bn-banner', type: 'rect', x: 0.5, y: 0.78, w: 1.0, h: 0.2, rot: 0, opacity: 1, z: 1, fill: '#111213ee', accent: false, radius: 0 },
    { id: 'bn-strip', type: 'bars', x: 0.5, y: 0.686, w: 1.0, h: 0.012, rot: 0, opacity: 1, z: 2, fill: '#ffffff', accent: true, radius: 0 },
    { id: 'bn-breaking', type: 'text', x: 0.5, y: 0.75, w: 0.96, h: 0.11, rot: 0, opacity: 1, z: 3, text: 'BREAKING', size: 0.08, fill: '#ffffff', accent: false, align: 'center', weight: 900, shadow: true },
    { id: 'bn-brand', type: 'text', x: 0.5, y: 0.845, w: 0.96, h: 0.06, rot: 0, opacity: 1, z: 4, text: '{brand.name}', size: 0.04, fill: '#cccccc', accent: false, align: 'center', weight: 700 },
    { id: 'bn-ticker', type: 'bars', x: 0.5, y: 0.965, w: 1.0, h: 0.05, rot: 0, opacity: 1, z: 5, fill: '#111213ee', accent: false, radius: 0 },
    { id: 'bn-ticker-text', type: 'text', x: 0.5, y: 0.965, w: 0.96, h: 0.05, rot: 0, opacity: 1, z: 6, text: 'LIVE NOW — {brand.tagline}', size: 0.026, fill: '#ffffff', accent: false, align: 'left', weight: 700 },
  ],
  versus: [
    { id: 'vs-left', type: 'rect', x: 0.26, y: 0.5, w: 0.44, h: 0.72, rot: 0, opacity: 0.85, z: 1, fill: '#111213cc', accent: false, radius: 0.01 },
    { id: 'vs-right', type: 'rect', x: 0.74, y: 0.5, w: 0.44, h: 0.72, rot: 0, opacity: 0.85, z: 2, fill: '#ffffff', accent: true, radius: 0.01 },
    { id: 'vs-p1', type: 'text', x: 0.26, y: 0.5, w: 0.4, h: 0.14, rot: 0, opacity: 1, z: 3, text: 'PLAYER 1', size: 0.075, fill: '#ffffff', accent: false, align: 'center', weight: 900, strokeWidth: 4, strokeColor: '#000000' },
    { id: 'vs-p2', type: 'text', x: 0.74, y: 0.5, w: 0.4, h: 0.14, rot: 0, opacity: 1, z: 4, text: 'PLAYER 2', size: 0.075, fill: '#ffffff', accent: false, align: 'center', weight: 900, strokeWidth: 4, strokeColor: '#000000' },
    { id: 'vs-center', type: 'text', x: 0.5, y: 0.5, w: 0.26, h: 0.34, rot: 0, opacity: 1, z: 5, text: 'VS', size: 0.2, fill: '#ffffff', accent: false, align: 'center', weight: 900, strokeWidth: 6, strokeColor: '#000000', shadow: true },
  ],
  'behind-bars': [
    { id: 'bb-frame', type: 'rect', x: 0.5, y: 0.5, w: 1.0, h: 1.0, rot: 0, opacity: 0.55, z: 1, fill: '#0a0a0c', accent: false, radius: 0 },
    { id: 'bb-bar-1', type: 'bars', x: 0.2, y: 0.5, w: 0.02, h: 1.0, rot: 0, opacity: 0.9, z: 2, fill: '#ffffff', accent: true, radius: 0 },
    { id: 'bb-bar-2', type: 'bars', x: 0.35, y: 0.5, w: 0.02, h: 1.0, rot: 0, opacity: 0.9, z: 3, fill: '#ffffff', accent: true, radius: 0 },
    { id: 'bb-bar-3', type: 'bars', x: 0.5, y: 0.5, w: 0.02, h: 1.0, rot: 0, opacity: 0.9, z: 4, fill: '#ffffff', accent: true, radius: 0 },
    { id: 'bb-bar-4', type: 'bars', x: 0.65, y: 0.5, w: 0.02, h: 1.0, rot: 0, opacity: 0.9, z: 5, fill: '#ffffff', accent: true, radius: 0 },
    { id: 'bb-bar-5', type: 'bars', x: 0.8, y: 0.5, w: 0.02, h: 1.0, rot: 0, opacity: 0.9, z: 6, fill: '#ffffff', accent: true, radius: 0 },
    { id: 'bb-waiting', type: 'text', x: 0.5, y: 0.5, w: 0.9, h: 0.14, rot: 0, opacity: 1, z: 7, text: 'WAITING FOR {brand.name}', size: 0.08, fill: '#ffffff', accent: false, align: 'center', weight: 900, shadow: true },
  ],
  'starting-soon': [
    { id: 'so-hero', type: 'text', x: 0.5, y: 0.42, w: 0.94, h: 0.18, rot: 0, opacity: 1, z: 1, text: 'STARTING SOON', size: 0.11, fill: '#ffffff', accent: false, align: 'center', weight: 900, shadow: true },
    { id: 'so-tagline', type: 'text', x: 0.5, y: 0.56, w: 0.8, h: 0.07, rot: 0, opacity: 1, z: 2, text: '{brand.tagline}', size: 0.05, fill: '#cccccc', accent: false, align: 'center', weight: 400 },
    { id: 'so-bar', type: 'bars', x: 0.5, y: 0.65, w: 0.5, h: 0.012, rot: 0, opacity: 1, z: 3, fill: '#ffffff', accent: true, radius: 0 },
    { id: 'so-follow', type: 'text', x: 0.5, y: 0.92, w: 0.9, h: 0.05, rot: 0, opacity: 1, z: 4, text: 'FOLLOW @ {handle.tiktok}', size: 0.028, fill: '#cccccc', accent: false, align: 'center', weight: 700 },
  ],
};

registerTool('scene', {
  title: 'Scene',
  group: 'MAKE',
  mount(panel) {
    const ed = mountLayerEditor(panel, {
      title: 'Scene',
      toolName: 'scene',
      initialLayers: BUILT_INS['breaking-news'],
      allowVertical: true,
      emitStatus,
    });

    // Toolbar: Built-in scene selector
    const presetSel = document.createElement('select');
    const ph = document.createElement('option');
    ph.value = '';
    ph.textContent = '— built-in scene —';
    presetSel.appendChild(ph);
    for (const key of Object.keys(BUILT_INS)) {
      const o = document.createElement('option');
      o.value = key;
      o.textContent = key;
      presetSel.appendChild(o);
    }
    presetSel.addEventListener('change', () => {
      if (!presetSel.value || !BUILT_INS[presetSel.value]) return;
      ed.setLayers(BUILT_INS[presetSel.value]);
      tplName.value = presetSel.value;
      emitStatus('scene: loaded "' + presetSel.value + '"', 'ok');
    });
    ed.toolbarSlot.appendChild(presetSel);

    // Center top: Templates save/load/delete
    const tplRow = document.createElement('div');
    tplRow.className = 'ed-inline';
    const lbl = document.createElement('label');
    lbl.textContent = 'template';
    const tplName = document.createElement('input');
    tplName.type = 'text';
    tplName.placeholder = 'template name';
    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'ed-btn';
    saveBtn.textContent = 'Save';
    const loadSel = document.createElement('select');
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'ed-btn ed-danger';
    delBtn.textContent = 'Delete';

    tplRow.append(lbl, tplName, saveBtn, loadSel, delBtn);
    ed.centerTopSlot.appendChild(tplRow);

    function refreshSaved(keep) {
      loadSel.replaceChildren();
      const first = document.createElement('option');
      first.value = '';
      first.textContent = '— saved templates —';
      loadSel.appendChild(first);
      for (const name of templates.list()) {
        const o = document.createElement('option');
        o.value = name;
        o.textContent = name;
        loadSel.appendChild(o);
      }
      if (keep && templates.load(keep)) loadSel.value = keep;
    }

    saveBtn.addEventListener('click', () => {
      const name = tplName.value.trim();
      if (!name) { emitStatus('scene: enter a template name', 'warn'); return; }
      try {
        const savedKey = templates.save(name, ed.getLayers());
        tplName.value = savedKey;
        refreshSaved(savedKey);
        emitStatus('scene: template "' + savedKey + '" saved', 'ok');
      } catch (err) {
        emitStatus('scene: ' + err.message, 'err');
      }
    });

    loadSel.addEventListener('change', () => {
      const name = loadSel.value;
      if (!name) return;
      const layers = templates.load(name);
      if (!layers) return;
      ed.setLayers(layers);
      tplName.value = name;
      emitStatus('scene: loaded template "' + name + '"', 'ok');
    });

    delBtn.addEventListener('click', () => {
      const name = loadSel.value || tplName.value.trim();
      if (!name || !templates.load(name)) { emitStatus('scene: pick a saved template to delete', 'warn'); return; }
      try {
        templates.remove(name);
        refreshSaved();
        emitStatus('scene: deleted "' + name + '"', 'ok');
      } catch (err) {
        emitStatus('scene: ' + err.message, 'err');
      }
    });
    refreshSaved();

    // Center bottom: Export PNG + Template JSON
    const exportRow = document.createElement('div');
    exportRow.className = 'ed-exports';
    const expLbl = document.createElement('div');
    expLbl.className = 'ed-section-label';
    expLbl.textContent = 'EXPORT';
    exportRow.appendChild(expLbl);

    for (const [w, h] of [[1920, 1080], [1080, 1920]]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ed-btn';
      b.textContent = 'PNG ' + w + '×' + h;
      b.addEventListener('click', () => {
        const slug = (tplName.value.trim() || 'scene').replace(/[^a-z0-9_-]+/gi, '-');
        ed.exportAt(w, h, `${slug}-${w}x${h}.png`);
      });
      exportRow.appendChild(b);
    }

    const expTplBtn = document.createElement('button');
    expTplBtn.type = 'button';
    expTplBtn.className = 'ed-btn';
    expTplBtn.textContent = 'Export JSON';
    expTplBtn.addEventListener('click', () => {
      const name = tplName.value.trim() || 'scene';
      try {
        const savedKey = templates.save(name, ed.getLayers());
        if (!templates.exportFile(savedKey)) {
          throw new Error('template could not be exported');
        }
        tplName.value = savedKey;
        refreshSaved(savedKey);
        emitStatus('scene: template JSON exported', 'ok');
      } catch (err) {
        emitStatus('scene: ' + err.message, 'err');
      }
    });

    const { button: impBtn, input: impIn } = createJsonFilePicker((f) => {
      templates.importFile(f).then((savedKey) => {
        const layers = templates.load(savedKey);
        if (!layers) throw new Error('imported template could not be loaded');
        ed.setLayers(layers);
        tplName.value = savedKey;
        refreshSaved(savedKey);
        emitStatus('scene: imported "' + savedKey + '"', 'ok');
      }).catch((err) => emitStatus('scene: ' + err.message, 'err'));
    });

    exportRow.append(expTplBtn, impBtn, impIn);
    ed.centerBottomSlot.appendChild(exportRow);
    return ed.unmount;
  },
});
