// SHOWDECK — Brand Kit panel (route #/brand).
//
// Single place to configure channel name, tagline, accent + text colors,
// channel logo, and all six social handles. Persists to localStorage AND
// syncs to the bridge (/state) so OBS browser sources pick up changes live.

import { registerTool, emitStatus } from '../main.js';
import * as brandStore from '../store/brand.js';
import { emit as busEmit, on as busOn } from '../core/bus.js';

const SWATCHES = ['#e63946', '#ff5a36', '#f59e0b', '#22c55e', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899'];
const HANDLES = [
  ['tiktok', 'TikTok'],
  ['twitch', 'Twitch'],
  ['youtube', 'YouTube'],
  ['kick', 'Kick'],
  ['instagram', 'Instagram'],
  ['facebook', 'Facebook'],
];

function ensureStyles() {
  if (document.getElementById('brand-tool-css')) return;
  const style = document.createElement('style');
  style.id = 'brand-tool-css';
  style.textContent = `
.br-root { max-width: 960px; }
.br-grid { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(280px, 0.9fr); gap: 16px; align-items: start; }
@media (max-width: 860px) { .br-grid { grid-template-columns: 1fr; } }
.br-card {
  background: var(--panel); border: 1px solid var(--border);
  border-radius: 10px; padding: 16px 18px; margin-bottom: 16px;
}
.br-sec {
  font-size: 10.5px; font-weight: 600; letter-spacing: 0.12em;
  text-transform: uppercase; color: var(--muted); margin: 0 0 12px;
}
.br-field { display: flex; flex-direction: column; gap: 5px; margin-bottom: 12px; }
.br-field label { font-size: 12px; color: var(--muted); }
.br-input {
  background: var(--bg); border: 1px solid var(--border); color: var(--text);
  border-radius: 7px; padding: 7px 10px; font: inherit; font-size: 13px; width: 100%;
}
.br-input:focus { outline: none; border-color: var(--accent); }
.br-row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.br-swatches { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
.br-swatch {
  width: 24px; height: 24px; border-radius: 999px; border: 2px solid transparent;
  cursor: pointer; padding: 0;
}
.br-swatch.sel { border-color: #fff; transform: scale(1.1); }
.br-handles { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 10px; }
.br-btn {
  background: var(--panel-2); border: 1px solid var(--border); color: var(--text);
  border-radius: 7px; padding: 7px 14px; font: inherit; font-size: 12.5px; cursor: pointer;
}
.br-btn:hover { border-color: var(--accent); color: #fff; background: var(--accent-dim); }
.br-btn.primary { border-color: var(--accent); background: var(--accent-dim); color: #fff; font-weight: 600; }
.br-logo-box {
  display: flex; align-items: center; gap: 12px; padding: 10px;
  border: 1px dashed var(--border); border-radius: 8px; background: var(--bg);
}
.br-logo-thumb {
  width: 56px; height: 56px; border-radius: 8px; object-fit: contain;
  background: var(--panel-2); border: 1px solid var(--border);
}
.br-preview-stage {
  border-radius: 10px; overflow: hidden; border: 1px solid var(--border);
  background: radial-gradient(circle at 20% 20%, #242630, #0d0e11);
  padding: 24px 20px; text-align: center;
}
.br-preview-logo { width: 54px; height: 54px; object-fit: contain; margin: 0 auto 10px; display: block; border-radius: 8px; }
.br-preview-name { font-size: 26px; font-weight: 900; letter-spacing: 0.04em; line-height: 1.15; }
.br-preview-tag { font-size: 13px; opacity: 0.8; margin-top: 6px; }
.br-preview-bar { height: 5px; width: 64%; margin: 14px auto; border-radius: 999px; }
.br-preview-handles { font-size: 11.5px; opacity: 0.78; margin-top: 10px; word-break: break-word; }
.br-tokens { font-size: 11.5px; color: var(--muted); line-height: 1.6; margin-top: 10px; }
.br-tokens code {
  background: var(--bg); border: 1px solid var(--border); border-radius: 4px;
  padding: 1px 5px; color: var(--text); font-size: 11px;
}
`;
  document.head.appendChild(style);
}

registerTool('brand', {
  title: 'Brand Kit',
  group: 'MAKE',
  mount(el) {
    ensureStyles();

    let data = brandStore.get();

    const root = document.createElement('div');
    root.className = 'br-root';

    const title = document.createElement('h1');
    title.className = 'panel-title';
    title.textContent = 'Brand Kit';
    const lede = document.createElement('p');
    lede.className = 'lede';
    lede.textContent =
      'Define your channel identity once. Your name, tagline, accent color, logo, and handles ' +
      'inject across overlays, scenes, thumbnails, posts, and live OBS widgets automatically.';
    root.append(title, lede);

    const grid = document.createElement('div');
    grid.className = 'br-grid';

    const left = document.createElement('div');
    const right = document.createElement('div');

    // -- Identity card -----------------------------------------------------
    const idCard = document.createElement('div');
    idCard.className = 'br-card';
    idCard.innerHTML = '<div class="br-sec">CHANNEL IDENTITY</div>';

    const nameField = document.createElement('div');
    nameField.className = 'br-field';
    const nameLbl = document.createElement('label');
    nameLbl.textContent = 'Channel / Creator Name ({brand.name})';
    const nameIn = document.createElement('input');
    nameIn.className = 'br-input';
    nameIn.placeholder = 'e.g. STUIE LIVE';
    nameField.append(nameLbl, nameIn);

    const tagField = document.createElement('div');
    tagField.className = 'br-field';
    const tagLbl = document.createElement('label');
    tagLbl.textContent = 'Tagline ({brand.tagline})';
    const tagIn = document.createElement('input');
    tagIn.className = 'br-input';
    tagIn.placeholder = 'e.g. Late night builds & chaos';
    tagField.append(tagLbl, tagIn);

    // Colors
    const colorField = document.createElement('div');
    colorField.className = 'br-field';
    const colorLbl = document.createElement('label');
    colorLbl.textContent = 'Accent Color & Overlay Text Color';
    const colorRow = document.createElement('div');
    colorRow.className = 'br-row';

    const accentIn = document.createElement('input');
    accentIn.type = 'color';
    accentIn.style.cssText = 'width:40px;height:30px;padding:0;border:1px solid var(--border);border-radius:6px;background:var(--bg);cursor:pointer';
    const swatchBox = document.createElement('div');
    swatchBox.className = 'br-swatches';
    const swatchBtns = SWATCHES.map((hex) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'br-swatch';
      b.style.background = hex;
      b.title = hex;
      b.addEventListener('click', () => {
        accentIn.value = hex;
        commit();
      });
      swatchBox.appendChild(b);
      return { hex, b };
    });

    const txtColorLbl = document.createElement('span');
    txtColorLbl.style.cssText = 'font-size:12px;color:var(--muted);margin-left:8px';
    txtColorLbl.textContent = 'Text:';
    const textColorIn = document.createElement('input');
    textColorIn.type = 'color';
    textColorIn.style.cssText = 'width:36px;height:30px;padding:0;border:1px solid var(--border);border-radius:6px;background:var(--bg);cursor:pointer';

    colorRow.append(accentIn, swatchBox, txtColorLbl, textColorIn);
    colorField.append(colorLbl, colorRow);

    // Logo
    const logoField = document.createElement('div');
    logoField.className = 'br-field';
    const logoLbl = document.createElement('label');
    logoLbl.textContent = 'Channel Logo (PNG / SVG / JPG)';
    const logoBox = document.createElement('div');
    logoBox.className = 'br-logo-box';
    const logoThumb = document.createElement('img');
    logoThumb.className = 'br-logo-thumb';
    logoThumb.alt = 'Channel logo';
    const logoFile = document.createElement('input');
    logoFile.type = 'file';
    logoFile.accept = 'image/*';
    logoFile.style.display = 'none';
    const logoPickBtn = document.createElement('button');
    logoPickBtn.type = 'button';
    logoPickBtn.className = 'br-btn';
    logoPickBtn.textContent = 'Upload logo';
    logoPickBtn.addEventListener('click', () => logoFile.click());
    const logoClearBtn = document.createElement('button');
    logoClearBtn.type = 'button';
    logoClearBtn.className = 'br-btn';
    logoClearBtn.textContent = 'Remove';
    logoClearBtn.addEventListener('click', () => {
      data.logo = null;
      commit();
    });
    logoFile.addEventListener('change', () => {
      const f = logoFile.files && logoFile.files[0];
      logoFile.value = '';
      if (!f) return;
      const reader = new FileReader();
      reader.onerror = () => emitStatus('could not read logo file', 'err');
      reader.onload = () => {
        const logoUrl = String(reader.result || '');
        if (logoUrl.length > brandStore.MAX_LOGO_CHARS) {
          emitStatus('logo too large (max ~300 KB image) — not saved', 'err');
          return;
        }
        data.logo = logoUrl;
        commit();
      };
      reader.readAsDataURL(f);
    });
    logoBox.append(logoThumb, logoPickBtn, logoClearBtn, logoFile);
    logoField.append(logoLbl, logoBox);

    idCard.append(nameField, tagField, colorField, logoField);
    left.appendChild(idCard);

    // -- Social Handles card -----------------------------------------------
    const hCard = document.createElement('div');
    hCard.className = 'br-card';
    hCard.innerHTML = '<div class="br-sec">SOCIAL HANDLES</div>';
    const hGrid = document.createElement('div');
    hGrid.className = 'br-handles';
    const handleInputs = {};
    for (const [key, label] of HANDLES) {
      const f = document.createElement('div');
      f.className = 'br-field';
      f.style.marginBottom = '4px';
      const l = document.createElement('label');
      l.textContent = label + ' ({handle.' + key + '})';
      const inp = document.createElement('input');
      inp.className = 'br-input';
      inp.placeholder = '@yourhandle';
      inp.addEventListener('input', commit);
      handleInputs[key] = inp;
      f.append(l, inp);
      hGrid.appendChild(f);
    }
    hCard.appendChild(hGrid);
    left.appendChild(hCard);

    // -- Live Preview + Backup card (Right) --------------------------------
    const prevCard = document.createElement('div');
    prevCard.className = 'br-card';
    prevCard.innerHTML = '<div class="br-sec">LIVE BRAND PREVIEW</div>';

    const stage = document.createElement('div');
    stage.className = 'br-preview-stage';
    const prevLogo = document.createElement('img');
    prevLogo.className = 'br-preview-logo';
    const prevName = document.createElement('div');
    prevName.className = 'br-preview-name';
    const prevTag = document.createElement('div');
    prevTag.className = 'br-preview-tag';
    const prevBar = document.createElement('div');
    prevBar.className = 'br-preview-bar';
    const prevHandles = document.createElement('div');
    prevHandles.className = 'br-preview-handles';
    stage.append(prevLogo, prevName, prevTag, prevBar, prevHandles);

    const tokens = document.createElement('div');
    tokens.className = 'br-tokens';
    tokens.innerHTML =
      'Use placeholders in any Overlay, Scene, or Thumbnail text layer: ' +
      '<code>{brand.name}</code> <code>{brand.tagline}</code> ' +
      '<code>{handle.tiktok}</code> <code>{handle.twitch}</code> <code>{handle.youtube}</code>.';

    const ioRow = document.createElement('div');
    ioRow.className = 'br-row';
    ioRow.style.marginTop = '14px';
    const expBtn = document.createElement('button');
    expBtn.type = 'button';
    expBtn.className = 'br-btn primary';
    expBtn.textContent = 'Export JSON';
    expBtn.addEventListener('click', () => {
      brandStore.exportFile();
      emitStatus('brand kit exported', 'ok');
    });
    const impIn = document.createElement('input');
    impIn.type = 'file';
    impIn.accept = 'application/json,.json';
    impIn.style.display = 'none';
    const impBtn = document.createElement('button');
    impBtn.type = 'button';
    impBtn.className = 'br-btn';
    impBtn.textContent = 'Import JSON';
    impBtn.addEventListener('click', () => impIn.click());
    impIn.addEventListener('change', () => {
      const f = impIn.files && impIn.files[0];
      impIn.value = '';
      if (!f) return;
      brandStore.importFile(f).then((loaded) => {
        data = loaded;
        syncInputs();
        renderPreview();
        busEmit('brand:changed', data);
        emitStatus('brand kit imported', 'ok');
      }).catch((err) => emitStatus('import failed: ' + err.message, 'err'));
    });
    ioRow.append(expBtn, impBtn, impIn);

    prevCard.append(stage, tokens, ioRow);
    right.appendChild(prevCard);

    grid.append(left, right);
    root.appendChild(grid);
    el.appendChild(root);

    let commitSeq = 0;
    function commit() {
      if (typeof data.logo === 'string' && data.logo.length > brandStore.MAX_LOGO_CHARS) {
        emitStatus('logo exceeds max size — remove or pick a smaller image', 'err');
        return;
      }
      const handles = {};
      for (const [k] of HANDLES) handles[k] = handleInputs[k].value.trim();
      const seq = ++commitSeq;
      const { brand: savedBrand, stored, syncPromise } = brandStore.saveWithStatus({
        ...data,
        name: nameIn.value,
        tagline: tagIn.value,
        accent: accentIn.value,
        textColor: textColorIn.value,
        handles,
      });
      data = savedBrand;
      busEmit('brand:changed', data);
      renderPreview();
      if (!stored) emitStatus('brand kit updated in memory (browser storage blocked)', 'warn');
      syncPromise.then((synced) => {
        if (seq !== commitSeq || !root.isConnected) return;
        if (stored && synced === true) emitStatus('brand kit saved & synced to OBS', 'ok');
        else if (stored && synced === null) emitStatus('brand kit saved locally', 'ok');
        else if (stored && synced === false) emitStatus('brand kit saved locally (OBS sync failed)', 'warn');
        else if (!stored && synced === true) emitStatus('synced to OBS (browser storage blocked)', 'warn');
        else emitStatus('brand kit save failed (browser storage blocked & OBS sync failed)', 'err');
      });
    }

    function syncInputs() {
      nameIn.value = data.name || '';
      tagIn.value = data.tagline || '';
      accentIn.value = data.accent || '#e63946';
      textColorIn.value = data.textColor || '#ffffff';
      for (const [k] of HANDLES) {
        handleInputs[k].value = (data.handles && data.handles[k]) || '';
      }
    }

    function renderPreview() {
      const accent = data.accent || '#e63946';
      const txt = data.textColor || '#ffffff';
      for (const { hex, b } of swatchBtns) {
        b.classList.toggle('sel', hex.toLowerCase() === accent.toLowerCase());
      }
      prevName.style.color = txt;
      prevTag.style.color = txt;
      prevHandles.style.color = txt;
      prevBar.style.background = accent;
      prevName.textContent = data.name.trim() || 'YOUR CHANNEL';
      prevTag.textContent = data.tagline.trim() || 'Your stream tagline goes here';

      if (data.logo) {
        logoThumb.src = data.logo;
        logoThumb.style.display = '';
        logoClearBtn.style.display = '';
        prevLogo.src = data.logo;
        prevLogo.style.display = 'block';
      } else {
        logoThumb.style.display = 'none';
        logoClearBtn.style.display = 'none';
        prevLogo.style.display = 'none';
      }

      const activeHandles = HANDLES
        .map(([k, lbl]) => (data.handles && data.handles[k] ? lbl + ': ' + data.handles[k] : ''))
        .filter(Boolean);
      prevHandles.textContent = activeHandles.length
        ? activeHandles.join('  ·  ')
        : 'Add handles to auto-populate lower thirds & post footers';
    }

    nameIn.addEventListener('input', commit);
    tagIn.addEventListener('input', commit);
    accentIn.addEventListener('input', commit);
    textColorIn.addEventListener('input', commit);

    const offBrand = busOn('brand:changed', (b) => {
      if (!root.isConnected) { offBrand(); return; }
      if (document.activeElement && root.contains(document.activeElement)) return;
      data = b;
      syncInputs();
      renderPreview();
    });

    syncInputs();
    renderPreview();
  },
});
