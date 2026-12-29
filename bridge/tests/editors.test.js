// Tests for PR #34 (audit/editors): isolated editor history, image load error
// handling & bounded LRU cache, PNG export rejection on null blob, canvas text
// clipping, literal replacement tokens in resolveText, giveaway-raid keyword,
// safe-zone button sync, thumb keying history commits, and cleanups.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHistory } from '../../ui/js/core/history.js';
import { resolveText } from '../../ui/js/core/layers.js';
import { PRESETS } from '../../ui/js/core/presets.js';
import { imagesReady, renderCanvas, exportPNG, clearImageCache } from '../../ui/js/core/render-canvas.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('createHistory isolates undo stacks per editor instance (core31)', () => {
  const sceneHist = createHistory();
  const overlayHist = createHistory();

  sceneHist.push([{ id: 's1' }, { id: 's2' }]);
  sceneHist.push([{ id: 's1' }, { id: 's2' }, { id: 's3' }]);

  overlayHist.push([{ id: 'o1' }]);
  assert.equal(overlayHist.undo(), null, 'fresh overlay editor cannot undo into scene layers');
  assert.deepEqual(sceneHist.undo(), [{ id: 's1' }, { id: 's2' }]);

  sceneHist.clear();
  assert.equal(sceneHist.getCurrent(), null);
});

test('resolveText preserves literal $&, $$ and $` tokens in brand values (core35)', () => {
  const brand = {
    name: 'A$&B',
    tagline: '$$100% $`live',
    accent: '$&ff0000',
    handles: { tiktok: '@a$&b' },
  };
  assert.equal(
    resolveText('{brand.name} | {brand.tagline} | {brand.accent} | {handle.tiktok}', brand),
    'A$&B | $$100% $`live | $&ff0000 | @a$&b',
  );
});

test('giveaway-raid preset matches default !enter giveaway keyword (core39)', () => {
  const textLayer = PRESETS['giveaway-raid'].find((l) => l.id === 'gr-text');
  assert.ok(textLayer);
  assert.match(textLayer.text, /!enter/);
  assert.doesNotMatch(textLayer.text, /!join/);
});

test('imagesReady rejects on failed load, allows retry, and bounds cache (core36)', async () => {
  clearImageCache();
  const origImage = globalThis.Image;
  let attempts = 0;
  let shouldFail = true;
  globalThis.Image = class FakeImage {
    set src(val) {
      attempts += 1;
      queueMicrotask(() => {
        if (shouldFail) this.onerror?.(new Error('load failed'));
        else {
          this.naturalWidth = 100;
          this.naturalHeight = 50;
          this.onload?.();
        }
      });
    }
  };
  try {
    const layers = [{ id: 'i1', type: 'image', src: 'data:image/png;base64,BAD' }];
    await assert.rejects(() => imagesReady(layers), /Failed to load image layer/);
    assert.equal(attempts, 1);

    // Retry must attempt again (failed load was not permanently cached as null)
    shouldFail = false;
    await imagesReady(layers);
    assert.equal(attempts, 2);

    // Second call hits cache
    await imagesReady(layers);
    assert.equal(attempts, 2);

    // Eviction beyond MAX_IMG_CACHE (40) forces reload of oldest entry
    const many = Array.from({ length: 45 }, (_, i) => ({ id: 'm' + i, type: 'image', src: 'img://' + i }));
    await imagesReady(many);
    const beforeEvictedRetry = attempts;
    await imagesReady(layers);
    assert.equal(attempts, beforeEvictedRetry + 1, 'oldest image was evicted from bounded cache');
  } finally {
    clearImageCache();
    globalThis.Image = origImage;
  }
});

test('exportPNG rejects cleanly when canvas.toBlob returns null (core37)', async () => {
  const origDoc = globalThis.document;
  globalThis.document = {
    createElement(tag) {
      if (tag === 'canvas') {
        return {
          width: 0,
          height: 0,
          getContext() {
            return {
              clearRect() {}, save() {}, restore() {}, translate() {}, rotate() {},
              beginPath() {}, rect() {}, clip() {}, fill() {}, moveTo() {}, arcTo() {}, closePath() {},
              fillText() {}, strokeText() {},
            };
          },
          toBlob(cb) { queueMicrotask(() => cb(null)); },
        };
      }
      return { click() {} };
    },
  };
  try {
    await assert.rejects(
      () => exportPNG([], { w: 1280, h: 720, brand: {} }, 'test.png'),
      /empty blob/i,
    );
  } finally {
    globalThis.document = origDoc;
  }
});

test('renderCanvas clips text layers to their layer bounding box (core38)', () => {
  const calls = [];
  const fakeCanvas = {
    width: 0,
    height: 0,
    getContext() {
      return {
        clearRect() {},
        save() { calls.push('save'); },
        restore() { calls.push('restore'); },
        translate(x, y) { calls.push(['translate', x, y]); },
        rotate() {},
        beginPath() { calls.push('beginPath'); },
        rect(x, y, w, h) { calls.push(['rect', x, y, w, h]); },
        clip() { calls.push('clip'); },
        fillText(t) { calls.push(['fillText', t]); },
        strokeText(t) { calls.push(['strokeText', t]); },
      };
    },
  };
  renderCanvas(
    [{ id: 't1', type: 'text', x: 0.5, y: 0.5, w: 0.2, h: 0.1, text: 'VERY LONG HEADLINE' }],
    { w: 1000, h: 500, brand: {} },
    fakeCanvas,
  );
  const clipIdx = calls.indexOf('clip');
  const textIdx = calls.findIndex((c) => Array.isArray(c) && c[0] === 'fillText');
  assert.ok(clipIdx >= 0 && textIdx > clipIdx, 'ctx.clip() must precede ctx.fillText() for text layers');
  const rectCall = calls.find((c) => Array.isArray(c) && c[0] === 'rect');
  assert.deepEqual(rectCall, ['rect', -100, -25, 200, 50]);
});

test('editor-shell, thumb, render-dom & keying fixes and cleanups verified (core32, tools45, core05/07/08/10/11/16/23, tools12)', () => {
  const shell = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'core', 'editor-shell.js'), 'utf8');
  assert.match(shell, /const hist = createHistory\(\);/);
  assert.match(shell, /szBtn\.classList\.toggle\('active', showSafeZone\);/);
  assert.doesNotMatch(shell, /\.ed-section-label \+ \.ed-section-label/);
  assert.match(shell, /function select\(id\) \{\s*selId = id;\s*renderAll\(\);\s*\}/);
  assert.doesNotMatch(shell, /getSelectedId:\s*\(\)/);
  assert.match(shell, /onAfterChange/); // core06 preserved

  const thumb = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'tools', 'thumb.js'), 'utf8');
  assert.match(thumb, /inp\.addEventListener\('change', \(\) => \{\s*if \(subject\) ed\.commit\(\);\s*\}\);/);
  assert.match(thumb, /addRange\('tol', 'tol', 5, 140\);/);

  const dom = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'core', 'render-dom.js'), 'utf8');
  assert.doesNotMatch(dom, /return nodes;/);

  const keying = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'core', 'keying.js'), 'utf8');
  assert.match(keying, /hypot of the Cb and Cr deltas/);
  assert.match(keying, /export function composite\(/); // core24 preserved
});
