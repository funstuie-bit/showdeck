import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_DIR = path.resolve(__dirname, '../../ui/js');

function makeStorage(opts = {}) {
  const map = new Map();
  let quotaExceeded = Boolean(opts.quotaExceeded);
  return {
    setQuotaExceeded(v) { quotaExceeded = Boolean(v); },
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) {
      if (quotaExceeded) {
        const err = new Error('QuotaExceededError');
        err.name = 'QuotaExceededError';
        throw err;
      }
      map.set(k, String(v));
    },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); },
  };
}

describe('PR #24 audit/scenes — templates store & scene/overlay editors', () => {
  let prevStorage;
  let prevDoc;
  let prevUrl;
  let prevBlob;
  let downloads;
  let storage;

  beforeEach(() => {
    prevStorage = globalThis.localStorage;
    prevDoc = globalThis.document;
    prevUrl = globalThis.URL;
    prevBlob = globalThis.Blob;
    downloads = [];
    storage = makeStorage();
    globalThis.localStorage = storage;
    globalThis.Blob = class FakeBlob {
      constructor(parts, opts) {
        this.parts = parts;
        this.type = opts && opts.type;
      }
    };
    globalThis.URL = {
      createObjectURL(blob) {
        const id = 'blob:test-' + downloads.length;
        downloads.push({ id, blob, filename: null, clicked: false });
        return id;
      },
      revokeObjectURL() {},
    };
    globalThis.document = {
      body: {
        appendChild(el) { return el; },
      },
      createElement(tag) {
        const node = {
          tagName: tag.toUpperCase(),
          href: '',
          download: '',
          click() {
            const rec = downloads.find((d) => d.id === this.href);
            if (rec) {
              rec.filename = this.download;
              rec.clicked = true;
            }
          },
          remove() {},
        };
        return node;
      },
    };
  });

  afterEach(() => {
    globalThis.localStorage = prevStorage;
    globalThis.document = prevDoc;
    globalThis.URL = prevUrl;
    globalThis.Blob = prevBlob;
  });

  it('round-trips a one-layer template: save, list, load, exportFile, remove (shell10, shell07)', async () => {
    const templates = await import('../../ui/js/store/templates.js');
    const oneLayer = [{ id: 'l1', type: 'text', text: 'HELLO', x: 0.5, y: 0.5, w: 0.5, h: 0.1 }];

    const savedKey = templates.save('My Scene!', oneLayer);
    assert.equal(savedKey, 'my-scene');
    assert.deepEqual(templates.list(), ['my-scene']);

    const loaded = templates.load('My Scene!');
    assert.equal(Array.isArray(loaded), true);
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].text, 'HELLO');

    // Export writes the saved template JSON
    assert.equal(templates.exportFile(savedKey), true);
    assert.equal(downloads.length, 1);
    assert.equal(downloads[0].clicked, true);
    assert.equal(downloads[0].filename, 'showdeck-template-my-scene.json');
    const exported = JSON.parse(downloads[0].blob.parts.join(''));
    assert.equal(exported.name, 'my-scene');
    assert.equal(exported.layers.length, 1);
    assert.equal(exported.layers[0].text, 'HELLO');

    // Empty template array still loads as [] (shell07)
    templates.save('Empty Scene', []);
    assert.deepEqual(templates.load('empty-scene'), []);

    // Remove works and returns false when missing
    assert.equal(templates.remove('my-scene'), true);
    assert.equal(templates.load('my-scene'), null);
    assert.equal(templates.remove('my-scene'), false);
  });

  it('imports both {name, layers} template files and raw overlay layer arrays (shell11, tools25)', async () => {
    const templates = await import('../../ui/js/store/templates.js');

    const tplFile = {
      name: 'ignored.json',
      text: async () => JSON.stringify({
        name: 'Custom Intro',
        layers: [{ type: 'text', text: 'ONE LAYER' }],
      }),
    };
    const key1 = await templates.importFile(tplFile);
    assert.equal(key1, 'custom-intro');
    const loaded1 = templates.load(key1);
    assert.equal(loaded1.length, 1);
    assert.equal(loaded1[0].text, 'ONE LAYER');
    assert.ok(loaded1[0].id);

    const rawArrayFile = {
      name: 'My-Overlay.json',
      text: async () => JSON.stringify([
        { type: 'rect', x: 0.5, y: 0.5, w: 0.8, h: 0.2, fill: '#000000' },
      ]),
    };
    const key2 = await templates.importFile(rawArrayFile);
    assert.equal(key2, 'my-overlay');
    const loaded2 = templates.load(key2);
    assert.equal(loaded2.length, 1);
    assert.equal(loaded2[0].type, 'rect');
  });

  it('throws on exhausted storage quota instead of claiming success or exporting stale data (shell12)', async () => {
    const templates = await import('../../ui/js/store/templates.js');
    templates.save('live-scene', [{ id: 'old', type: 'text', text: 'OLD VERSION' }]);

    storage.setQuotaExceeded(true);
    assert.throws(
      () => templates.save('live-scene', [{ id: 'new', type: 'text', text: 'NEW VERSION' }]),
      /storage is full or unavailable/i,
    );
    await assert.rejects(
      () => templates.importFile({
        name: 'fail.json',
        text: async () => JSON.stringify([{ type: 'text', text: 'TOO BIG' }]),
      }),
      /storage is full or unavailable/i,
    );
    assert.throws(
      () => templates.remove('live-scene'),
      /storage is full or unavailable/i,
    );
    // No download should have been triggered
    assert.equal(downloads.length, 0);
  });

  it('scene.js and overlay.js wire load/quota/shared picker cleanly (shell10, shell11, tools34, tools13, cross02, tools25)', () => {
    const sceneSrc = fs.readFileSync(path.join(UI_DIR, 'tools/scene.js'), 'utf8');
    const overlaySrc = fs.readFileSync(path.join(UI_DIR, 'tools/overlay.js'), 'utf8');
    const shellSrc = fs.readFileSync(path.join(UI_DIR, 'core/editor-shell.js'), 'utf8');

    // shell10: no templates.get calls left in scene.js
    assert.equal(/\btemplates\.get\b/.test(sceneSrc), false);
    assert.match(sceneSrc, /\btemplates\.load\b/);
    // shell11: importFile resolves to savedKey string, not destructured { name, layers }
    assert.equal(/importFile\([^)]+\)\.then\(\(\{\s*name/.test(sceneSrc), false);
    assert.match(sceneSrc, /importFile\(f\)\.then\(\(savedKey\)/);
    // tools13: cloneLayers removed from scene.js
    assert.equal(/\bcloneLayers\b/.test(sceneSrc), false);
    // cross02: shared createJsonFilePicker used by both scene.js and overlay.js
    assert.match(shellSrc, /export function createJsonFilePicker\(/);
    assert.match(sceneSrc, /\bcreateJsonFilePicker\(/);
    assert.match(overlaySrc, /\bcreateJsonFilePicker\(/);
    // tools34: overlay.js writeOverlays returns boolean & checks failure + beforeunload warning
    assert.match(overlaySrc, /if \(!writeOverlays\(store\)\)/);
    assert.match(overlaySrc, /beforeunload/);
    // tools25: overlay.js preserves both raw array and { name, layers } import formats
    assert.match(overlaySrc, /Array\.isArray\(data\)\s*\?\s*data\s*:\s*\(data && Array\.isArray\(data\.layers\)/);
  });
});
