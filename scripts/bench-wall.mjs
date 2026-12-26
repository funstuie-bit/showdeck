// node scripts/bench-wall.mjs [path/to/keying.mjs]
// For a baseline use git show <ref>:ui/js/core/keying.js > /tmp/keying.mjs
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

// Flat and noisy backgrounds with a central disk covering ~35% of the
// image. The small subject covers ~15.5% and uses the same noisy wall.
function fixture(width, mode) {
  const height = width * 9 / 16;
  const data = new Uint8ClampedArray(width * height * 4);
  let state = 1;
  const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) >>> 24;
  const radius = width / (mode === 'small' ? 6 : 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const wall = (x - width / 2) ** 2 + (y - height / 2) ** 2 > radius ** 2;
      const offset = i * 4;
      const tint = mode === 'flat' ? 0 : random() % 30;
      data[offset] = wall ? 15 : 220;
      data[offset + 1] = wall ? 170 + tint : 80;
      data[offset + 2] = wall ? 30 : 60;
      data[offset + 3] = 255;
    }
  }
  return { width, height, data };
}

// Isolate each fixture so earlier cases cannot inflate its RSS high-water mark.
const [, , modulePath, size, mode] = process.argv;
if (!size) {
  const module = modulePath || fileURLToPath(new URL('../ui/js/core/keying.js', import.meta.url));
  for (const width of [1920, 3840]) {
    for (const style of ['flat', 'noise', 'small']) {
      const child = spawnSync(process.execPath, [process.argv[1], module, width, style], { stdio: 'inherit' });
      if (child.status !== 0) process.exit(1);
    }
  }
} else {
  const { floodFromCorners } = await import(pathToFileURL(modulePath));
  const img = fixture(Number(size), mode);
  const rss = process.resourceUsage().maxRSS;
  let out = floodFromCorners(img, 40);
  const growth = (process.resourceUsage().maxRSS - rss) / 1024;
  const samples = [];
  for (let i = 0; i < 5; i++) {
    const t = performance.now();
    out = floodFromCorners(img, 40);
    samples.push(performance.now() - t);
  }
  const hash = createHash('sha256').update(out.data).digest('hex');
  console.log(size, mode, samples.sort((a, b) => a - b)[2].toFixed(1), 'ms median,',
    growth.toFixed(1), 'MiB first-call peak RSS increase, SHA-256', hash);
}
