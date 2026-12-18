// Layers model tests: placeholders, z-order, defaults, hit-box math.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newLayer, resolveText, sortLayers, layerBox, LAYER_TYPES } from '../../ui/js/core/layers.js';

test('resolveText substitutes brand fields', () => {
  const brand = { name: 'Sam', tagline: 'late night streams', accent: '#ff0000', handles: { kick: 'stu_kick' } };
  assert.equal(resolveText('{brand.name} live', brand), 'Sam live');
  assert.equal(resolveText('{brand.tagline}!', brand), 'late night streams!');
  assert.equal(resolveText('color {brand.accent}', brand), 'color #ff0000');
  assert.equal(resolveText('{handle.kick} / {handle.twitch}', brand), 'stu_kick / ');
  assert.equal(resolveText('{brand.name}', {}), '');
});

test('resolveText tolerates null brand and null text', () => {
  assert.equal(resolveText(null), '');
  assert.equal(resolveText('{brand.name}', null), '');
});

test('newLayer gives fraction defaults for every type', () => {
  for (const t of LAYER_TYPES) {
    const l = newLayer(t);
    assert.equal(l.type, t);
    assert.ok(l.x >= 0 && l.x <= 1 && l.y >= 0 && l.y <= 1);
    assert.ok(l.w > 0 && l.h > 0);
    assert.ok(l.id);
  }
  const t = newLayer('text');
  assert.equal(t.weight, 900);
  assert.equal(t.fill, '#ffffff');
});

test('sortLayers orders by z without mutating input', () => {
  const a = { id: 'a', z: 5 }, b = { id: 'b', z: 1 }, c = { id: 'c', z: 3 };
  const src = [a, b, c];
  const sorted = sortLayers(src);
  assert.deepEqual(sorted.map(l => l.id), ['b', 'c', 'a']);
  assert.deepEqual(src.map(l => l.id), ['a', 'b', 'c']); // untouched
});

test('layerBox computes a correct center-relative bounding box', () => {
  const l = { x: 0.5, y: 0.5, w: 0.4, h: 0.2 };
  const box = layerBox(l);
  assert.equal(box.x0, 0.3);
  assert.equal(box.x1, 0.7);
  assert.equal(box.y0, 0.4);
  assert.equal(box.y1, 0.6);
});
