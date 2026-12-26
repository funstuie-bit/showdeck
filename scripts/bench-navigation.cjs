// From the checkout root with bridge dependencies and Playwright Chromium installed.
// No live account or saved data used. CDP counters include detached DOM after GC.
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const views = {
  home: '.hm-check-item', live: '.live-feed-list', scene: '.ed-stage',
  overlay: '.ed-stage', monitor: '.cm-chat-feed', 'overlay-live?game=giftdrop': '.obs-board',
};

async function visit(page, route) {
  await page.evaluate(id => { location.hash = '#/' + id; }, route);
  await page.locator(views[route]).first().waitFor({ state: 'attached' });
}

async function sample(page, route) {
  const cdp = await page.context().newCDPSession(page);
  const samples = [];
  for (let i = 1; i <= 21; i++) {
    await visit(page, route);
    await visit(page, 'home');
    if (i !== 1 && i !== 21) continue;
    await page.waitForTimeout(150); // Let pending local fetches and paints finish.
    await cdp.send('HeapProfiler.collectGarbage');
    const { nodes, jsEventListeners } = await cdp.send('Memory.getDOMCounters');
    samples.push({ nodes, jsEventListeners });
  }
  console.log(route, 'after 1 and 21 round trips:', samples);
  const [first, last] = samples;
  // Tolerate small browser bookkeeping differences, never a retained view per trip.
  return last.nodes < first.nodes + 100 && last.jsEventListeners < first.jsEventListeners + 10;
}

async function checkRemount(page, server) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.route('**/api/status', async route => {
    await new Promise(resolve => setTimeout(resolve, 250));
    await route.continue();
  });
  for (const route of ['scene', 'live', 'monitor', 'scene']) await visit(page, route);
  const layer = page.locator('.ed-stage [data-layer-id]').first();
  await layer.dispatchEvent('pointerdown');
  await layer.dispatchEvent('pointerup');
  const left = () => layer.evaluate(el => parseFloat(el.style.left));
  const before = await left();
  await page.keyboard.press('ArrowRight');
  assert.ok(await left() > before, 'scene keyboard nudge');

  await visit(page, 'home');
  await visit(page, 'overlay');
  await page.getByRole('button', { name: /Preset Gallery/ }).click();
  await visit(page, 'home');
  assert.equal(await page.locator('#ov-gallery').count(), 0);

  await visit(page, 'live');
  await page.evaluate(async () => {
    const sounds = (await import('/js/live/session.js')).getSounds();
    window.plays = 0;
    sounds.unlock = () => {};
    sounds.play = () => window.plays++;
  });
  await page.keyboard.press('1');
  assert.equal(await page.evaluate(() => window.plays), 1);
  await visit(page, 'home');
  await page.keyboard.press('1');
  assert.equal(await page.evaluate(() => window.plays), 1);
  for (let i = 1; i <= 1000; i++) {
    server.broadcast({ type: 'comment', user: 'viewer' + i, text: 'away ' + i, ts: Date.now() });
  }
  await page.waitForFunction(async () => (await import('/js/live/session.js')).getState().stats.comments === 1000);
  await visit(page, 'live');
  await page.locator(views.live).getByText('away 1000').first().waitFor({ state: 'attached' });
}

async function main() {
  const { start } = await import(pathToFileURL(resolve('bridge/src/server.js')));
  const server = await start({ uiDir: resolve('ui'), port: 0 });
  const base = 'http://127.0.0.1:' + server.server.address().port + '/#/';
  const errors = [];
  let browser;
  async function open(route) {
    const page = await browser.newPage({ viewport: { width: 1600, height: 960 } });
    page.setDefaultTimeout(6000);
    page.on('pageerror', err => errors.push(err));
    await page.goto(base + route);
    await page.locator(views[route]).first().waitFor({ state: 'attached' });
    await page.waitForFunction(async () => (await import('/js/live/ws.js')).status()?.state === 'live');
    return page;
  }

  try {
    browser = await chromium.launch();
    const leaks = [];
    for (const route of ['live', 'scene', 'monitor']) {
      const page = await open('home');
      let extraSockets = 0;
      page.on('websocket', () => extraSockets++);
      if (!await sample(page, route)) leaks.push(route);
      assert.equal(extraSockets, 0, 'navigation opened an extra socket');
      assert.equal(server.wss.clients.size, 1);
      await page.close();
    }
    assert.deepEqual(leaks, [], 'detached views retained after navigation');
    const home = await open('home');
    await checkRemount(home, server);
    await home.close();
    for (const route of ['monitor', 'overlay-live?game=giftdrop']) {
      const page = await open(route);
      const reconnect = page.waitForEvent('websocket');
      for (const ws of server.wss.clients) ws.terminate();
      await reconnect;
      await page.waitForFunction(async () => (await import('/js/live/ws.js')).status()?.state === 'live');
      assert.equal(server.wss.clients.size, 1);
      if (route === 'monitor') {
        server.broadcast({ type: 'comment', user: 'viewer', text: 'recovered', ts: Date.now() });
        await page.locator(views.monitor).getByText('recovered').first().waitFor({ state: 'attached' });
      } else {
        server.broadcast({ type: 'gift', user: 'gifter', gift: 'Rose', count: 1, diamonds: 2, ts: Date.now() });
        await page.locator('.obs-board-user').getByText('gifter').first().waitFor({ state: 'attached' });
      }
      await page.close();
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    server.close();
  }
}

main().catch(err => { console.error(err); process.exitCode = 1; });
