// Preset library tests: schema conformance, metadata, canvas fit, brand text.
// Pure data assertions — no DOM anywhere in presets.js, so node:test runs it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS, PRESET_META } from '../../ui/js/core/presets.js';
import { resolveText, layerBox, LAYER_TYPES } from '../../ui/js/core/layers.js';

const BRAND = {
  name: 'Test',
  tagline: 'tt',
  accent: '#123456',
  handles: { kick: 'k' },
};

// The shipped library: exactly 20 presets across the five gallery groups.
const EXPECTED_KEYS = [
  // screens
  'starting-soon', 'brb', 'countdown', 'stream-end',
  // lower-thirds
  'just-chatting', 'news-desk', 'interview-third', 'ticker-only',
  // alerts
  'follow-alert', 'gift-alert', 'winner-card', 'giveaway-raid',
  // counters
  'like-goal', 'follower-goal', 'tip-jar',
  // frames
  'podcast-2up', 'minimal-corner', 'vertical-hero', 'banner-top', 'chat-plate',
];

const GROUPS = ['screens', 'lower-thirds', 'alerts', 'counters', 'frames'];

const EXPECTED_GROUPS = {
  'starting-soon': 'screens',
  'brb': 'screens',
  'countdown': 'screens',
  'stream-end': 'screens',
  'just-chatting': 'lower-thirds',
  'news-desk': 'lower-thirds',
  'interview-third': 'lower-thirds',
  'ticker-only': 'lower-thirds',
  'follow-alert': 'alerts',
  'gift-alert': 'alerts',
  'winner-card': 'alerts',
  'giveaway-raid': 'alerts',
  'like-goal': 'counters',
  'follower-goal': 'counters',
  'tip-jar': 'counters',
  'podcast-2up': 'frames',
  'minimal-corner': 'frames',
  'vertical-hero': 'frames',
  'banner-top': 'frames',
  'chat-plate': 'frames',
};

test('PRESETS ships exactly the 20 planned preset keys', () => {
  assert.deepEqual(Object.keys(PRESETS).sort(), [...EXPECTED_KEYS].sort());
});

test('PRESET_META covers exactly the PRESETS keys', () => {
  assert.deepEqual(Object.keys(PRESET_META).sort(), [...EXPECTED_KEYS].sort());
});

test('every PRESET_META entry is complete and uses an allowed group', () => {
  for (const key of EXPECTED_KEYS) {
    const meta = PRESET_META[key];
    assert.ok(meta, `${key}: PRESET_META entry exists`);
    assert.ok(
      typeof meta.label === 'string' && meta.label.length > 0,
      `${key}: label is a non-empty string`,
    );
    assert.ok(
      typeof meta.blurb === 'string' && meta.blurb.length > 0,
      `${key}: blurb is a non-empty string`,
    );
    assert.ok(
      GROUPS.includes(meta.group),
      `${key}: group "${meta.group}" is one of ${GROUPS.join(', ')}`,
    );
  }
});

test('preset groups match the gallery plan', () => {
  for (const key of EXPECTED_KEYS) {
    assert.equal(PRESET_META[key].group, EXPECTED_GROUPS[key], `${key}: group`);
  }
});

test('every preset is a non-empty array of schema-conformant layers', () => {
  for (const name of EXPECTED_KEYS) {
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

test('text layers carry a non-empty string text', () => {
  let textLayers = 0;
  for (const name of EXPECTED_KEYS) {
    for (const l of PRESETS[name]) {
      if (l.type !== 'text') continue;
      textLayers++;
      assert.ok(
        typeof l.text === 'string' && l.text.length > 0,
        `${name}/${l.id}: text is a non-empty string`,
      );
    }
  }
  assert.ok(textLayers >= 8, `expected at least 8 text layers across presets, found ${textLayers}`);
});

test('every preset layer box sits fully inside the canvas', () => {
  for (const name of EXPECTED_KEYS) {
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
  for (const name of EXPECTED_KEYS) {
    for (const l of PRESETS[name]) {
      if (l.type !== 'text') continue;
      const resolved = resolveText(l.text, BRAND);
      assert.ok(
        typeof resolved === 'string' && resolved.length > 0,
        `${name}/${l.id}: resolveText("${l.text}") is a non-empty string, got "${resolved}"`,
      );
    }
  }
});

test('every preset is image-free so gallery previews render instantly', () => {
  for (const name of EXPECTED_KEYS) {
    for (const l of PRESETS[name]) {
      assert.ok(
        l.type !== 'image',
        `${name}/${l.id}: preset layers must be text/bars/rect, got "${l.type}"`,
      );
    }
  }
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

test('vertical-hero layers stay inside the 1080x1920 safe zone', () => {
  for (const l of PRESETS['vertical-hero']) {
    const b = layerBox(l);
    assert.ok(
      b.x0 >= 0.2 && b.x1 <= 0.8,
      `vertical-hero/${l.id}: x {${b.x0}..${b.x1}} within 0.2..0.8`,
    );
    assert.ok(
      b.y0 >= 0.25 && b.y1 <= 0.75,
      `vertical-hero/${l.id}: y {${b.y0}..${b.y1}} within 0.25..0.75`,
    );
  }
});

test('stream-end dims the whole frame behind its title', () => {
  const dim = PRESETS['stream-end'].find(
    (l) => l.type === 'rect' && l.w === 1 && l.h === 1,
  );
  assert.ok(dim, 'stream-end: no full-screen rect layer');
  assert.equal(dim.opacity, 0.35, 'stream-end: dim rect opacity 0.35');
  assert.equal(dim.z, 0, 'stream-end: dim rect sits at z 0');
  const title = PRESETS['stream-end'].find((l) => l.type === 'text' && l.z > dim.z);
  assert.ok(title, 'stream-end: title sits above the dim rect');
});

test('chat-plate is a text-free left-edge plate', () => {
  const layers = PRESETS['chat-plate'];
  for (const l of layers) {
    assert.ok(
      l.type === 'rect' || l.type === 'bars',
      `chat-plate/${l.id}: rect/bars only, got "${l.type}"`,
    );
  }
  const plate = layers.find((l) => l.type === 'rect');
  assert.ok(plate, 'chat-plate: rect plate present');
  assert.ok(plate.h > plate.w, 'chat-plate: plate is taller than wide');
  assert.ok(plate.x - plate.w / 2 <= 0.01, 'chat-plate: plate hugs the left edge');
  const edge = layers.find((l) => l.type === 'bars' && l.accent === true);
  assert.ok(edge, 'chat-plate: accent edge present');
});
