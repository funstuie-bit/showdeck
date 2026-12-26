// Run from either checkout with Playwright installed: CPU=4 node scripts/bench-launchpad.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const { start } = await import(pathToFileURL(resolve('bridge/src/server.js')));
const dir = mkdtempSync(join(tmpdir(), 'showdeck-home-'));
const cpu = Number(process.env.CPU || 1);
const count = Number(process.env.COUNT || 200);
let browser, srv;
try {
  for (let i = 0; i < 5; i++) writeFileSync(join(dir, i + '.jsonl'), '{}\n');
  let requests = 0;
  srv = await start({ uiDir: resolve('ui'), port: 0, sessionsDir: dir,
    onStatus() { requests++; return { version: 'test' }; } });
  const logo = 'data:image/png;base64,' + readFileSync('assets/icon-512.png').toString('base64');
  srv.stateStore.patch({ brand: { name: 'Studio', logo } });
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 960 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  page.on('console', msg => { if (msg.text().includes('bus handler failed')) errors.push(msg.text()); });
  await page.goto('http://127.0.0.1:' + srv.server.address().port + '/#/home');
  await page.waitForFunction(() => document.querySelector('.hm-foot').textContent.includes('vtest'));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  const result = await page.evaluate(async count => {
    const { emit } = await import('/js/core/bus.js');
    const { getState } = await import('/js/live/session.js');
    const loyalty = { totalViewers: 100000, topViewers: [], recentRedemptions: [] };
    const events = Array.from({ length: count }, (_, i) => ({
      type: 'comment', user: 'user' + i, text: 'hello ' + i, ts: Date.now() + i,
    }));
    let added = 0;
    const observer = new MutationObserver(rows => rows.forEach(r => { added += r.addedNodes.length; }));
    observer.observe(document.body, { childList: true, subtree: true });
    const samples = [];
    for (let i = 0; i < 6; i++) {
      await new Promise(requestAnimationFrame);
      added = 0;
      const start = performance.now();
      for (const event of events) {
        emit('event', event);
        emit('loyalty-updated', loyalty);
      }
      const elapsed = performance.now() - start;
      await Promise.resolve();
      if (i) samples.push(elapsed);
    }
    observer.disconnect();
    return { added, medianMs: samples.sort((a, b) => a - b)[2], comments: getState().stats.comments };
  }, count);
  console.log({ cpu, count, requests, ...result });
  assert.equal(result.comments, count * 6);
  assert.equal(result.added, 0);
  assert.equal(requests, 1);
  srv.broadcast({ type: 'bridge-meta', meta: { mode: 'mock', source: 'demo' } });
  srv.broadcast({ type: 'obs-status', obs: { state: 'connected', scenes: ['Live'] } });
  await page.waitForFunction(() => document.querySelector('.hm-root').textContent.includes('OBS connected (1 scenes)'));
  assert.equal(await page.locator('.on-air-txt').innerText(), 'DEMO MODE');
  await page.evaluate(async () => {
    const { addRule } = await import('/js/live/session.js');
    const { newRule } = await import('/js/live/rules.js');
    addRule(newRule());
  });
  assert.match(await page.locator('.hm-root').innerText(), /1 gift\/event rule/);
  for (const ws of srv.wss.clients) ws.terminate();
  const waitState = state => page.waitForFunction(s => document.querySelector('.hm-foot').textContent.includes('Bridge: ' + s), state);
  await waitState('retrying');
  await waitState('live');
  await page.evaluate(() => { location.hash = '#/safety'; });
  await page.waitForSelector('.hm-root', { state: 'detached' });
  srv.stateStore.patch({ brand: { name: 'Changed' } });
  await page.evaluate(() => { location.hash = '#/home'; });
  await page.waitForFunction(() => document.querySelector('.hm-root')?.textContent.includes('Brand set: Changed'));
  assert.equal(requests, 2);
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  srv?.close();
  rmSync(dir, { recursive: true, force: true });
}
