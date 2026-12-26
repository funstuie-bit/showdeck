// SHOWDECK — keying core (Phase 4.2).
//
// Pure image algebra for the thumbnail maker: YCbCr chroma-key with a soft
// ramp, corner flood fill for plain walls, and source-over compositing.
// ZERO DOM imports — node --test exercises every function directly.
//
// "Image" here means any plain object shaped like
//   { data: Uint8ClampedArray (RGBA bytes, 4 per pixel),
//     width: number, height: number }
// which is exactly what ImageData already looks like, so canvas pixels can
// be passed straight in. Every exported transform returns a NEW image and
// never mutates its input.

// ---- pixel helpers --------------------------------------------------------

// Accepts [r, g, b] arrays or {r, g, b} objects; missing channels read 0.
function rgbOf(px) {
  if (Array.isArray(px)) return { r: px[0] || 0, g: px[1] || 0, b: px[2] || 0 };
  return { r: px.r || 0, g: px.g || 0, b: px.b || 0 };
}

// Euclidean distance in RGB space (used by the wall flood fill).
function rgbDist(a, b) {
  const p = rgbOf(a), q = rgbOf(b);
  return Math.hypot(p.r - q.r, p.g - q.g, p.b - q.b);
}

/**
 * Cb/Cr chroma plane for one pixel (ITU-R BT.601 studio swing).
 * Luma is deliberately ignored: shadows on a green screen key fine.
 * @param {number[]|{r:number,g:number,b:number}} px
 * @returns {{cb: number, cr: number}}
 */
export function ycc(px) {
  const { r, g, b } = rgbOf(px);
  return {
    cb: 128 - 0.168736 * r - 0.331264 * g + 0.5 * b,
    cr: 128 + 0.5 * r - 0.418688 * g - 0.081312 * b,
  };
}

/**
 * Chroma distance between a pixel and a key color ([r, g, b]).
 * @param {number[]|{r:number,g:number,b:number}} px
 * @param {number[]|{r:number,g:number,b:number}} key
 * @returns {number} hypot of the Cb and Cb deltas
 */
export function chromaDist(px, key) {
  const p = ycc(px);
  const k = ycc(key);
  return Math.hypot(p.cb - k.cb, p.cr - k.cr);
}

/**
 * Soft-edge alpha ramp: 0 at/below t1, 255 at/above t2, linear between.
 * A degenerate range (t2 <= t1) collapses to a hard step instead of NaN.
 * @param {number} d distance
 * @param {number} t1 fully transparent threshold
 * @param {number} t2 fully opaque threshold
 * @returns {number} alpha 0..255 (fractional inside the ramp)
 */
export function ramp(d, t1, t2) {
  if (!(t2 > t1)) return d <= t1 ? 0 : 255;
  if (d <= t1) return 0;
  if (d >= t2) return 255;
  return (255 * (d - t1)) / (t2 - t1);
}

/**
 * Chroma key: per-pixel alpha = ramp(chromaDist(px, key), t1, t2).
 * RGB bytes are copied untouched (canvas compositing wants unpremultiplied
 * color under a fresh alpha).
 * @param {{data:Uint8ClampedArray,width:number,height:number}} img
 * @param {number[]} key [r, g, b]
 * @param {number} [t1=30] distances under t1 are fully transparent
 * @param {number} [t2=60] distances over t2 are fully opaque
 * @returns {{data:Uint8ClampedArray,width:number,height:number}} new image
 */
export function keyChroma(img, key, t1 = 30, t2 = 60) {
  const w = img.width, h = img.height;
  const src = img.data;
  const out = new Uint8ClampedArray(src); // copy — input never mutated
  const n = w * h;
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    out[o + 3] = ramp(chromaDist([src[o], src[o + 1], src[o + 2]], key), t1, t2);
  }
  return { width: w, height: h, data: out };
}

/**
 * Plain-wall key: scanline flood fill from all four corner pixels (4-connected).
 * Each corner seeds its own color; a pixel joins that corner's flood when
 * its RGB distance to that seed color is under `tolerance`. The union of
 * the four floods gets alpha 0.
 *
 * Edge feather: an unfilled pixel 4-adjacent to the fill is on the boundary.
 * Its alpha comes from the same ramp against its distance to the seed
 * color(s) of the adjacent flood(s): ramp(d, tolerance, 2 * tolerance), so
 * the mask fades 0 -> 255 across one tolerance band instead of a hard
 * staircase. (Any boundary pixel is necessarily at distance >= tolerance
 * from its adjacent seeds — nearer pixels would have joined the flood — so
 * the ramp always starts at the cut edge.)
 *
 * @param {{data:Uint8ClampedArray,width:number,height:number}} img
 * @param {number} tolerance RGB distance under which a pixel joins a flood
 * @returns {{data:Uint8ClampedArray,width:number,height:number}} new image
 */
export function floodFromCorners(img, tolerance) {
  const w = img.width, h = img.height;
  const src = img.data;
  const out = new Uint8ClampedArray(src); // copy — input never mutated
  const n = w * h;
  if (n === 0) return { width: w, height: h, data: out };
  if (!(tolerance > 0)) return { width: w, height: h, data: out }; // nothing joins

  const filledBy = new Uint8Array(n);    // one bit per distinct seed RGB, indexed by first corner
  const corners = [0, w - 1, (h - 1) * w, n - 1];
  const seeds = corners.map((idx) => [src[idx * 4], src[idx * 4 + 1], src[idx * 4 + 2]]);

  // A seed can reach several disjoint runs on one row. Queue only those
  // horizontal spans, marking them immediately so each gets queued once.
  const limit = tolerance * tolerance;
  const integerLimit = Number.isInteger(tolerance);
  for (let c = 0; c < 4; c++) {
    const [r, g, b] = seeds[c];
    // Identical RGB seeds can share a bit. Disconnected regions still
    // start a new flood, but a connected corner is already complete.
    const bit = 1 << seeds.findIndex(([red, green, blue]) => r === red && g === green && b === blue);
    if (filledBy[corners[c]] & bit) continue;
    const spans = [];

    function matches(i) {
      if (filledBy[i] & bit) return false;
      const o = i * 4;
      const dr = src[o] - r, dg = src[o + 1] - g, db = src[o + 2] - b;
      const d2 = dr * dr + dg * dg + db * db;
      // Squared RGB distances are integers. Preserve Math.hypot rounding
      // for ties and for callers using a fractional tolerance.
      if (integerLimit && d2 !== limit) return d2 < limit;
      return Math.hypot(dr, dg, db) < tolerance;
    }

    function fillRun(i) {
      const start = i - i % w;
      let left = i, right = i + 1;
      while (left > start && matches(left - 1)) left--;
      while (right < start + w && matches(right)) right++;
      for (let j = left; j < right; j++) filledBy[j] |= bit;
      spans.push(left, right);
      return right;
    }

    function scan(left, right) {
      for (let i = left; i < right;) i = matches(i) ? fillRun(i) : i + 1;
    }

    fillRun(corners[c]);
    while (spans.length) {
      const right = spans.pop(), left = spans.pop();
      if (left >= w) scan(left - w, right - w);
      if (right <= n - w) scan(left + w, right + w);
    }
  }

  // Feather pass: unfilled boundary pixels fade out over one tolerance band.
  const t1 = tolerance;
  const t2 = tolerance * 2;
  for (let i = 0; i < n; i++) {
    if (filledBy[i]) {
      out[i * 4 + 3] = 0;
      continue;
    }
    const x = i % w;
    const y = (i - x) / w;
    let adj = 0; // bitmask of corner floods touching this pixel
    if (x > 0) adj |= filledBy[i - 1];
    if (x < w - 1) adj |= filledBy[i + 1];
    if (y > 0) adj |= filledBy[i - w];
    if (y < h - 1) adj |= filledBy[i + w];
    if (!adj) continue; // not on the boundary — stays opaque
    let d = Infinity;
    for (let c = 0; c < 4; c++) {
      if (!(adj & (1 << c))) continue;
      const dd = rgbDist([src[i * 4], src[i * 4 + 1], src[i * 4 + 2]], seeds[c]);
      if (dd < d) d = dd;
    }
    out[i * 4 + 3] = ramp(d, t1, t2);
  }

  return { width: w, height: h, data: out };
}

/**
 * Source-over composite (non-premultiplied), same dimensions assumed.
 *   outA = topA + baseA * (1 - topA)
 *   outC = (topC * topA + baseC * baseA * (1 - topA)) / outA
 * Channels are written as floats and clamped/rounded once on store.
 * @param {{data:Uint8ClampedArray,width:number,height:number}} base
 * @param {{data:Uint8ClampedArray,width:number,height:number}} top
 * @returns {{data:Uint8ClampedArray,width:number,height:number}} new image
 */
export function composite(base, top) {
  const w = base.width, h = base.height;
  const n = w * h;
  const out = new Uint8ClampedArray(n * 4);
  const bd = base.data, td = top.data;
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const ta = td[o + 3] / 255;
    const ba = bd[o + 3] / 255;
    const oa = ta + ba * (1 - ta);
    let r = 0, g = 0, b = 0;
    if (oa > 0) {
      const keep = ba * (1 - ta);
      r = (td[o] * ta + bd[o] * keep) / oa;
      g = (td[o + 1] * ta + bd[o + 1] * keep) / oa;
      b = (td[o + 2] * ta + bd[o + 2] * keep) / oa;
    }
    out[o] = r;
    out[o + 1] = g;
    out[o + 2] = b;
    out[o + 3] = oa * 255;
  }
  return { width: w, height: h, data: out };
}

/**
 * Wrap an image for canvas.putImageData. Copies the bytes (putImageData
 * keeps no reference to our buffers), and uses the real ImageData
 * constructor when the platform provides one (browsers do; node does not,
 * so a plain shape-compatible object comes back instead).
 * @param {{data:Uint8ClampedArray,width:number,height:number}} img
 * @returns {ImageData|{data:Uint8ClampedArray,width:number,height:number}}
 */
export function toCanvasData(img) {
  const data = new Uint8ClampedArray(img.data);
  if (typeof globalThis.ImageData === 'function') {
    return new globalThis.ImageData(data, img.width, img.height);
  }
  return { data, width: img.width, height: img.height };
}
