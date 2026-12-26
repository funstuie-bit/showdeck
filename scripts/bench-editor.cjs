// From the checkout under test with Playwright and Chromium installed:
// CPU=4 node scripts/bench-editor.cjs  (default 1, LAYERS=100, LOGO=1 adds a PNG)
const { chromium } = require('playwright');
const path = require('node:path');
const assert = require('node:assert/strict');

async function run(browser) {
  const cpu = Number(process.env.CPU || 1);
  const count = Number(process.env.LAYERS || 100);
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  const ui = path.resolve('ui');
  await page.routeWebSocket('**/events*', () => {});
  await page.route('**/*', route => {
    const { pathname } = new URL(route.request().url());
    if (pathname.startsWith('/api/')) return route.fulfill({ json: {} });
    const file = path.resolve(ui, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(ui + path.sep)) return route.abort();
    return route.fulfill({ path: file });
  });
  await page.goto('http://127.0.0.1:7777/#/scene');
  await page.waitForSelector('.ed-stage');
  const logo = process.env.LOGO
    ? 'data:image/png;base64,' + require('node:fs').readFileSync('assets/icon-512.png').toString('base64') : null;
  const samples = await page.evaluate(async ({ count, logo }) => {
    const { mountLayerEditor } = await import('/js/core/editor-shell.js');
    const panel = document.querySelector('#panel');
    panel.replaceChildren();
    const initialLayers = Array.from({ length: count }, (_, i) => ({
      id: 'l' + i, type: 'text', x: 0.5, y: 0.5, w: 0.3, h: 0.2, text: 'Layer ' + i,
      size: 0.045, rot: 0, opacity: 1, z: i,
    }));
    if (logo) Object.assign(initialLayers[0], { type: 'image', src: logo });
    const ed = mountLayerEditor(panel, { title: 'Test', initialLayers });
    const stage = panel.querySelector('.ed-stage');
    const frame = () => new Promise(requestAnimationFrame);
    const pointer = (target, type, x, y, altKey = true) =>
      target.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, altKey }));
    const check = (v, message) => { if (!v) throw new Error(message); };
    const close = (a, b) => Math.abs(a - b) < 0.0001;
    await frame();
    pointer(stage.firstChild, 'pointerdown', 500, 450);
    if (logo) await stage.querySelector('img').decode();
    let inserted = 0;
    new MutationObserver(records => {
      for (const record of records) inserted += record.addedNodes.length;
    }).observe(stage, { childList: true });
    const samples = [];
    for (let run = 0; run < 6; run++) {
      await frame();
      inserted = 0;
      const start = performance.now();
      for (let i = 0; i < 60; i++) {
        pointer(window, 'pointermove', 510 + i, 460 + i);
        stage.firstChild.getBoundingClientRect(); // Include layout for every move.
      }
      const ms = performance.now() - start;
      await Promise.resolve();
      if (run) samples.push({ ms, inserted });
    }
    pointer(window, 'pointerup');
    check(ed.getLayers()[0].x > 0.5, 'drag');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true }));
    check(ed.getLayers()[0].x === 0.5, 'undo drag');
    for (const [i, sample] of samples.entries()) {
      await frame();
      const start = performance.now();
      pointer(stage.firstChild, 'pointerdown', 500, 450);
      for (let j = 0; j < 60; j++) {
        pointer(window, 'pointermove', 500 + (i % 2 ? -j : j), 450);
        stage.firstChild.getBoundingClientRect();
      }
      pointer(window, 'pointerup');
      sample.dragMs = performance.now() - start;
    }
    ed.setLayers(initialLayers);
    ed.setAspect('9:16');
    pointer(stage.firstChild, 'pointerdown', 500, 450);
    pointer(window, 'pointermove', 501, 490, false);
    check(ed.getLayers()[0].x === 0.5 && stage.parentNode.querySelector('.ed-guide-x').style.display === 'block', 'snap');
    pointer(window, 'pointerup');
    const corner = () => panel.querySelector('[data-corner="se"]');
    pointer(corner(), 'pointerdown', 500, 450);
    pointer(window, 'pointermove', 526, 458);
    pointer(window, 'pointerup');
    const layer = ed.getLayers()[0];
    check(layer.w > 0.3 && layer.h > 0.2, 'resize');
    check(close(parseFloat(corner().style.left), (layer.x + layer.w / 2) * 100), 'corner');
    function compareFullRender(label) {
      const rect = stage.firstChild.getBoundingClientRect();
      ed.renderStage();
      const full = stage.firstChild.getBoundingClientRect();
      check(['x', 'y', 'width', 'height'].every(k => close(rect[k], full[k])), label);
    }
    compareFullRender('full render mismatch');
    const before = layer.w;
    stage.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: -1 }));
    check(layer.w > before, 'wheel scaling');
    const x = layer.x;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    check(layer.x < x && close(parseFloat(stage.firstChild.style.left), (layer.x - layer.w / 2) * 100), 'nudge');
    for (const [type, corner] of [['rect', 'nw'], ['bars', 'sw'], ['image', 'ne']]) {
      ed.setLayers([{ ...initialLayers[0], type, rot: 15 }]);
      ed.select('l0');
      pointer(panel.querySelector('[data-corner="' + corner + '"]'), 'pointerdown', 500, 450);
      pointer(window, 'pointermove', 515, 465);
      pointer(window, 'pointerup');
      compareFullRender(type + ' ' + corner);
    }
    return samples;
  }, { count, logo });
  const median = key => samples.map(x => x[key]).sort((a, b) => a - b)[2];
  console.log({ cpu, count, moves: 60, movesMs: median('ms'), fullDragMs: median('dragMs'), inserted: median('inserted') });
  assert.deepEqual(errors, []);
  assert.equal(median('inserted'), 0, 'Dragging rebuilt stage nodes');
}

chromium.launch().then(async browser => {
  try { await run(browser); } finally { await browser.close(); }
});
