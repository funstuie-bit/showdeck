// Preset library tests: schema conformance, canvas fit, brand placeholders.
// Pure data assertions — no DOM anywhere in presets.js, so node:test runs it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS } from '../../ui/js/core/presets.js';
import { resolveText, layerBox, LAYER_TYPES } from '../../ui/js/core/layers.js';

const BRAND = {
  name: 'Test',
  tagline: 'tt',
  accent: '#123456',
  handles: { kick: 'k' },
};
const NAMES = ['starting-soon', 'brb', 'just-chatting', 'news-desk'];

test('PRESETS exposes the four shipped overlay layouts', () => {
  assert.deepEqual(Object.keys(PRESETS).sort(), [...NAMES].sort());
});

test('every preset is a non-empty array of schema-conformant layers', () => {
  for (const name of NAMES) {
    const layers = PRESETS[name];
    assert.ok(Array.isArray(layers), `${name} is an array`);
    assert.ok(layers.length > 0, `${name} is non-empty`);

    const ids = new Set();
    for (const l of layers) {
      assert.ok(l && typeof l === 'object', `${name}: layer is an object`);
      assert.ok(typeof l.id === 'string' && l.id.length > 0, `${name}: layer has an id`);
      assert.ok(!ids.has(l.id), `${name}: layer ids are unique (${l.id})`);
      ids.add(l.id);

      assert.ok(
        LAYER_TYPES.includes(l.type),
        `${name}/${l.id}: type "${l.type}" is in LAYER_TYPES`,
      );

      for (const f of ['x', 'y', 'w', 'h']) {
        assert.ok(
          typeof l[f] === 'number' && Number.isFinite(l[f]),
          `${name}/${l.id}: ${f} is a number`,
        );
        assert.ok(
          l[f] >= 0 && l[f] <= 1,
          `${name}/${l.id}: ${f}=${l[f]} within 0..1`,
        );
      }

      assert.ok(
        typeof l.opacity === 'number' && l.opacity >= 0 && l.opacity <= 1,
        `${name}/${l.id}: opacity within 0..1`,
      );
      assert.ok(typeof l.z === 'number', `${name}/${l.id}: z is a number`);
      assert.ok(typeof l.rot === 'number', `${name}/${l.id}: rot is a number`);
    }
  }
});

test('every preset layer box sits fully inside the canvas', () => {
  for (const name of NAMES) {
    for (const l of PRESETS[name]) {
      const b = layerBox(l);
      assert.ok(
        b.x0 >= 0 && b.x1 <= 1 && b.y0 >= 0 && b.y1 <= 1,
        `${name}/${l.id}: box {${b.x0},${b.y0}..${b.x1},${b.y1}} inside 0..1`,
      );
    }
  }
});

test('text layers resolve brand placeholders to non-empty strings', () => {
  let textLayers = 0;
  for (const name of NAMES) {
    for (const l of PRESETS[name]) {
      if (l.type !== 'text') continue;
      textLayers++;
      assert.ok(typeof l.text === 'string', `${name}/${l.id}: text is a string`);
      const resolved = resolveText(l.text, BRAND);
      assert.ok(
        typeof resolved === 'string' && resolved.length > 0,
        `${name}/${l.id}: resolveText("${l.text}") is a non-empty string, got "${resolved}"`,
      );
    }
  }
  assert.ok(textLayers >= 8, `expected at least 8 text layers across presets, found ${textLayers}`);
});

test('at least one preset uses accent:true on a bars/rect/text layer', () => {
  const accentUsers = [];
  for (const [name, layers] of Object.entries(PRESETS)) {
    for (const l of layers) {
      if (['bars', 'rect', 'text'].includes(l.type) && l.accent === true) {
        accentUsers.push(`${name}/${l.id}`);
      }
    }
  }
  assert.ok(
    accentUsers.length > 0,
    'no preset layer sets accent:true on a bars/rect/text layer',
  );
});

test('news-desk has a ticker bars layer wider than half the canvas', () => {
  const tickers = PRESETS['news-desk'].filter(
    (l) => l.type === 'bars' && l.w > 0.5,
  );
  assert.ok(tickers.length >= 1, 'news-desk: no bars layer with w > 0.5');
  const bottom = tickers.find((l) => l.y > 0.9);
  assert.ok(bottom, 'news-desk: the wide bars layer sits at the bottom of the frame');
});
