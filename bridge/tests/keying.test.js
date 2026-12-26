// keying.test.js (Phase 4.2) — pure node tests for ui/js/core/keying.js.
//
// No canvas anywhere: fixtures are hand-built {data,width,height} objects
// with a Uint8ClampedArray of RGBA bytes, so every expected value below is
// computed by hand from the spec formulas, not sampled from a renderer.
//
//   green key   rgb(0, 177, 64)   -> cb 101.366272  cr  48.688256
//   red         rgb(200, 30, 30)  -> cb  99.31488   cr 213
//   chromaDist(red, green)       = hypot(99.31488 - 101.366272, 213 - 48.688256)
//                                ≈ 164.3245  (way over t2=60 -> opaque)
//   blue        rgb(30, 60, 200)
//   rgbDist(red, blue)           = hypot(170, 30, 170) = sqrt(58700) ≈ 242.28

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  ycc, chromaDist, ramp, keyChroma, floodFromCorners, composite, toCanvasData,
} from '../../ui/js/core/keying.js';

const GREEN = [0, 177, 64];
const RED = [200, 30, 30];
const BLUE = [30, 60, 200];

// ---- fixtures ------------------------------------------------------------

function solid(w, h, [r, g, b], a = 255) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = r; data[i * 4 + 1] = g; data[i * 4 + 2] = b; data[i * 4 + 3] = a;
  }
  return { width: w, height: h, data };
}

function stamp(img, x0, y0, w, h, [r, g, b]) {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      const o = (y * img.width + x) * 4;
      img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b;
    }
  }
  return img;
}

// 8x8: red field, 4x4 green square centered at (2,2)..(5,5).
function greenOnRed() {
  return stamp(solid(8, 8, RED), 2, 2, 4, 4, GREEN);
}

// 8x8: red field with a 2x2 blue blob. `corner` puts it at (0,0) (touching
// the top-left corner); otherwise it sits centered at (3,3) (touching no
// corner).
function blueOnRed(corner) {
  return corner ? stamp(solid(8, 8, RED), 0, 0, 2, 2, BLUE)
    : stamp(solid(8, 8, RED), 3, 3, 2, 2, BLUE);
}

const A = (img, x, y) => img.data[(y * img.width + x) * 4 + 3];
const RGB = (img, x, y) => [
  img.data[(y * img.width + x) * 4],
  img.data[(y * img.width + x) * 4 + 1],
  img.data[(y * img.width + x) * 4 + 2],
];

// ---- ycc / chromaDist ----------------------------------------------------

test('ycc computes the BT.601 chroma plane; chromaDist is the plane distance', () => {
  const redPlane = ycc(RED);
  assert.ok(Math.abs(redPlane.cb - 99.31488) < 1e-9);
  assert.ok(Math.abs(redPlane.cr - 213) < 1e-9);
  const greenPlane = ycc(GREEN);
  assert.ok(Math.abs(greenPlane.cb - 101.366272) < 1e-9);
  assert.ok(Math.abs(greenPlane.cr - 48.688256) < 1e-9);

  const expected = Math.hypot(99.31488 - 101.366272, 213 - 48.688256);
  const d = chromaDist(RED, GREEN);
  assert.ok(Math.abs(d - expected) < 1e-9, `dist ${d} != ${expected}`);
  assert.equal(chromaDist(GREEN, GREEN), 0); // a key on its own color keys out
});

// ---- ramp ----------------------------------------------------------------

test('ramp maps t1 -> 0, t2 -> 255 and the midpoint to the exact linear value', () => {
  assert.equal(ramp(30, 30, 60), 0);   // at t1: fully transparent
  assert.equal(ramp(60, 30, 60), 255);  // at t2: fully opaque
  assert.equal(ramp(45, 30, 60), 127.5); // midpoint: 255 * (45-30)/(60-30)
  assert.equal(ramp(0, 30, 60), 0);     // under t1 clamps to 0
  assert.equal(ramp(99, 30, 60), 255);  // over t2 clamps to 255
  assert.equal(ramp(45, 30, 30), 255);  // degenerate range: hard step, no NaN
});

// ---- keyChroma -----------------------------------------------------------

test('keyChroma on a green square over red: green keys out, red stays opaque', () => {
  const out = keyChroma(greenOnRed(), GREEN); // defaults t1=30 t2=60
  assert.equal(out.width, 8);
  assert.equal(out.height, 8);
  // exact alpha pattern over all 64 pixels
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const inGreen = x >= 2 && x <= 5 && y >= 2 && y <= 5;
      assert.equal(A(out, x, y), inGreen ? 0 : 255, `alpha at (${x},${y})`);
      assert.deepEqual(RGB(out, x, y), inGreen ? GREEN : RED); // RGB copied untouched
    }
  }
});

test('keyChroma returns a new buffer and never mutates the input', () => {
  const img = greenOnRed();
  const before = Array.from(img.data);
  const out = keyChroma(img, GREEN, 25, 50);
  assert.notEqual(out.data, img.data);            // fresh buffer
  assert.ok(out.data instanceof Uint8ClampedArray);
  assert.deepEqual(Array.from(img.data), before); // input bytes unchanged
  assert.equal(A(out, 3, 3), 0);                  // and the copy is really keyed
  assert.equal(A(out, 0, 0), 255);
});

// ---- floodFromCorners ----------------------------------------------------

test('wall flood keys the background and keeps a blob that touches no corner', () => {
  const img = blueOnRed(false); // blue 2x2 at (3,3)..(4,4)
  const before = Array.from(img.data);
  const out = floodFromCorners(img, 40);
  assert.notEqual(out.data, img.data);
  assert.deepEqual(Array.from(img.data), before); // input untouched

  // whole red background (all four corners are red) -> alpha 0
  assert.equal(A(out, 0, 0), 0);
  assert.equal(A(out, 7, 7), 0);
  // blob survives fully opaque, edges included: rgbDist(blue, red) ~ 242
  // is far past the feather band (40..80), so boundary pixels ramp to 255
  for (const [x, y] of [[3, 3], [4, 3], [3, 4], [4, 4]]) {
    assert.equal(A(out, x, y), 255, `blob pixel (${x},${y})`);
  }
  // exact pattern: every red pixel 0, every blue pixel 255
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const inBlob = x >= 3 && x <= 4 && y >= 3 && y <= 4;
      assert.equal(A(out, x, y), inBlob ? 255 : 0, `alpha at (${x},${y})`);
    }
  }
});

test('wall flood keys a blob that touches a corner (the corner seeds its color)', () => {
  const img = blueOnRed(true); // blue 2x2 covering (0,0)..(1,1)
  const out = floodFromCorners(img, 40);
  // the top-left corner is now blue, so its flood eats the blob
  assert.equal(A(out, 0, 0), 0);
  assert.equal(A(out, 1, 1), 0);
  assert.equal(A(out, 0, 1), 0);
  assert.equal(A(out, 1, 0), 0);
  // the other three corners are red and still flood the red background
  assert.equal(A(out, 7, 7), 0);
});

// Independent reference for small pictures. Each corner visits individual
// pixels, recording the nearest rejected seed distance along its boundary.
function referenceWall({ width: w, height: h, data }, tolerance) {
  const n = w * h;
  const distance = new Array(n).fill(Infinity);
  for (const corner of [0, w - 1, n - w, n - 1]) {
    const reached = new Set([corner]);
    for (const i of reached) {
      distance[i] = 0;
      const x = i % w;
      for (const j of [x ? i - 1 : -1, x + 1 < w ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= n || reached.has(j)) continue;
        const d = Math.hypot(...[0, 1, 2].map(k => data[4 * j + k] - data[4 * corner + k]));
        if (d < tolerance) reached.add(j);
        else distance[j] = Math.min(distance[j], d);
      }
    }
  }
  const expected = data.slice();
  distance.forEach((d, i) => {
    if (d < Infinity) expected[i * 4 + 3] = ramp(d, tolerance, 2 * tolerance);
  });
  return expected;
}

test('wall flood matches individual-pixel traversal across runs, corners and feather edges', () => {
  let state = 123;
  const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) >>> 24;
  for (let sample = 0; sample < 300; sample++) {
    const width = 1 + random() % 13, height = 1 + random() % 11;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < data.length; i++) {
      // A small palette creates shared corner RGBs, overlaps, holes,
      // diagonal-only contacts and distances exactly on the tolerance.
      data[i] = i % 4 === 3 ? random() : random() % 3 * 10;
    }
    const img = { width, height, data };
    const tolerance = [10, 15, 20, 30, Math.sqrt(200), 18.5][sample % 6];
    const expected = referenceWall(img, tolerance);
    assert.deepEqual(floodFromCorners(img, tolerance).data, expected, 'sample ' + sample);
  }
});

test('wall flood handles disconnected identical seeds and preserves untouched alpha', () => {
  const img = solid(9, 1, RED, 67);
  stamp(img, 1, 0, 2, 1, BLUE);
  stamp(img, 6, 0, 2, 1, BLUE);
  const out = floodFromCorners(img, 40);
  assert.deepEqual(out.data.filter((_, i) => i % 4 === 3),
    new Uint8ClampedArray([0, 255, 67, 67, 67, 67, 67, 255, 0]));
  for (const t of [0, -1, NaN]) assert.deepEqual(floodFromCorners(img, t), img);
  assert.deepEqual(floodFromCorners(solid(0, 0, RED), 40), solid(0, 0, RED));
});

// ---- composite -----------------------------------------------------------

test('composite: half-alpha blue over opaque red is exact source-over', () => {
  //   topA = 128/255, baseA = 1
  //   outA = 128/255 + 127/255          = 1                -> 255
  //   outR = 200 * (127/255)            = 99.607843...     -> 100
  //   outG = 30  * (127/255)            = 14.941176...     -> 15
  //   outB = 255*(128/255) + 30*(127/255) = 142.941176...  -> 143
  const base = solid(1, 1, RED, 255);
  const top = solid(1, 1, [0, 0, 255], 128);
  const out = composite(base, top);
  assert.deepEqual(Array.from(out.data), [100, 15, 143, 255]);
  // inputs untouched
  assert.deepEqual(Array.from(base.data), [...RED, 255]);
  assert.deepEqual(Array.from(top.data), [0, 0, 255, 128]);
});

// ---- toCanvasData --------------------------------------------------------

test('toCanvasData wraps a byte copy in ImageData (or a plain shape without it)', () => {
  const img = solid(2, 1, GREEN);
  const wrapped = toCanvasData(img);
  assert.notEqual(wrapped.data, img.data); // putImageData gets a private copy
  assert.equal(wrapped.width, 2);
  assert.equal(wrapped.height, 1);
  assert.deepEqual(Array.from(wrapped.data), Array.from(img.data));
  if (typeof globalThis.ImageData === 'function') {
    assert.ok(wrapped instanceof globalThis.ImageData);
  } else {
    // node: no ImageData global — the plain {data,width,height} shape stands in
    assert.equal(typeof wrapped, 'object');
  }
});
