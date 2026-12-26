// Run from either checkout with Playwright and its browsers installed.
// node scripts/bench-history.cjs   or   WEBKIT=1 node scripts/bench-history.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium, webkit } = require('playwright');

async function measure(browser) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const root = path.resolve('ui');
  await page.routeWebSocket('**/events*', () => {});
  await page.route('**/*', route => {
    const { pathname } = new URL(route.request().url());
    if (pathname.startsWith('/api/')) return route.fulfill({ json: {} });
    const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(root + path.sep)) return route.abort();
    return route.fulfill({ path: file });
  });
  await page.goto('http://127.0.0.1:7777/#/scene');
  await page.waitForSelector('.ed-stage');

  // WebKit has no CDP heap counter. Run the same timing and undo checks there.
  const cdp = process.env.WEBKIT ? null : await page.context().newCDPSession(page);
  async function heap() {
    if (!cdp) return 0;
    await cdp.send('HeapProfiler.collectGarbage');
    return (await cdp.send('Runtime.getHeapUsage')).usedSize;
  }

  const before = await heap();
  const results = await page.evaluate(async () => {
    const { mountLayerEditor } = await import('/js/core/editor-shell.js');
    const panel = document.querySelector('#panel');
    panel.replaceChildren();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 800;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(800, 800);
    for (let i = 0; i < img.data.length; i += 4) {
      img.data[i] = (i * 1717 + i * i) % 251;
      img.data[i + 1] = (i * 10989) % 256;
      img.data[i + 2] = (i * i % 3592) % 256;
      img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    const src = canvas.toDataURL();
    const ed = mountLayerEditor(panel, { title: 'Test', initialLayers: [
      { id: 'i', type: 'image', x: 0.5, y: 0.5, w: 0.3, h: 0.2, src, opacity: 1, z: 1, rot: 0 },
    ] });
    ed.select('i');
    const press = (key, ctrlKey = false) => window.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey }));
    const start = performance.now();
    for (let i = 0; i < 100; i++) press(i % 2 ? 'ArrowLeft' : 'ArrowRight');
    const ms = performance.now() - start;
    const x = ed.getLayers()[0].x;
    press('z', true);
    if (ed.getLayers()[0].x <= x || ed.getLayers()[0].src !== src) throw new Error('undo failed');
    press('y', true);
    if (ed.getLayers()[0].x !== x || ed.getLayers()[0].src !== src) throw new Error('redo failed');
    return { dataUrlLength: src.length, ms };
  });
  const retained = (await heap()) - before;
  console.log(browser.version(), results, cdp ? { retainedHeapBytes: retained } : {});
  assert.deepEqual(errors, []);
  if (cdp) assert.ok(retained < 10 * results.dataUrlLength, 'History retained too many image copies');
}

(process.env.WEBKIT ? webkit : chromium).launch().then(async browser => {
  try { await measure(browser); } finally { await browser.close(); }
});
