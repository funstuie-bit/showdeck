// From either checkout, with Playwright and Chromium installed: node scripts/bench-reward.mjs
// Set BASELINE=1 to skip the new DOM and focus assertions on the earlier revision.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const { start } = await import(pathToFileURL(resolve('bridge/src/server.js')));
const { makeLoyaltyStore } = await import(pathToFileURL(resolve('bridge/src/loyalty.js')));
const loyaltyStore = makeLoyaltyStore();
for (let i = 0; i < 100000; i++) loyaltyStore.adjustPoints('viewer' + i, Math.max(10, 1000 - i * 10));
const browser = await chromium.launch();
const srv = await start({ uiDir: resolve('ui'), port: 0, loyaltyStore });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  page.on('console', msg => { if (msg.text().includes('bus handler failed')) errors.push(msg.text()); });
  const initial = page.waitForResponse('**/api/loyalty');
  await page.goto('http://127.0.0.1:' + srv.server.address().port + '/#/analytics');
  await (await initial).finished();
  await page.waitForSelector('.an-rank-pill');
  const cdp = await page.context().newCDPSession(page);
  const snapshot = loyaltyStore.snapshot(50);
  const results = [];
  for (const rate of [1, 4]) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    for (const workload of ['offscreen', 'points', 'reorder']) {
      const result = await page.evaluate(async ({ snapshot, workload }) => {
        const { emit } = await import('/js/core/bus.js');
        const table = () => document.querySelector('.an-rank-pill').closest('table');
        const samples = [];
        let added;
        for (let run = 0; run < 6; run++) {
          emit('loyalty-updated', snapshot);
          table().querySelector('button').focus();
          const events = Array.from({ length: 200 }, (_, i) => {
            const next = structuredClone(snapshot);
            if (workload === 'offscreen') next.totalViewers += i + 1;
            if (workload === 'points') next.topViewers[0].points += i + 1;
            if (workload === 'reorder' && i % 2 === 0) {
              const rows = next.topViewers;
              rows[1].points = 1001;
              [rows[0], rows[1]] = [rows[1], rows[0]];
            }
            return next;
          });
          const observer = new MutationObserver(() => {});
          observer.observe(table().closest('.an-2col'), { childList: true, subtree: true });
          const t = performance.now();
          for (const event of events) emit('loyalty-updated', event);
          const elapsed = performance.now() - t;
          added = observer.takeRecords().reduce((n, r) => n + r.addedNodes.length, 0);
          observer.disconnect();
          if (run) samples.push(elapsed);
          await new Promise(requestAnimationFrame);
        }
        return { medianMs: samples.sort((a, b) => a - b)[2], added,
          points: table().tBodies[0].rows[0].cells[2].textContent,
          focused: document.activeElement === table().querySelector('button') };
      }, { snapshot, workload });
      console.log({ rate, workload, ...result });
      if (workload !== 'reorder' && !process.env.BASELINE) results.push({ workload, ...result });
      assert.equal(result.points, await page.evaluate(v => v.toLocaleString(), workload === 'points' ? 1200 : 1000));
    }
  }
  // An in-place rank change, then a new leader and a platform-only change.
  const top = page.locator('tr:has(.an-rank-pill)').first();
  const comment = page.locator('label .an-input').first();
  await comment.fill('42');
  await page.evaluate(async snapshot => {
    const { emit } = await import('/js/core/bus.js');
    Object.assign(snapshot.topViewers[0], { rank: 'Gold', rankColor: '#ffff00', diamonds: 42 });
    emit('loyalty-updated', snapshot);
  }, snapshot);
  assert.equal(await comment.inputValue(), '42');
  assert.equal(await top.locator('.an-rank-pill').evaluate(el => el.style.color), 'rgb(255, 255, 0)');
  assert.equal(await top.locator('td').nth(3).innerText(), '42');
  assert.match(await top.innerText(), /Gold/);
  await comment.blur();
  await page.waitForFunction(() => document.querySelector('.an-rank-pill').textContent !== 'Gold');
  loyaltyStore.adjustPoints('newleader', 2200, 'tiktok');
  srv.broadcast({ type: 'loyalty-updated', loyalty: loyaltyStore.snapshot() });
  await page.getByText('newleader', { exact: true }).waitFor();
  loyaltyStore.adjustPoints('newleader', 0, 'twitch');
  await page.evaluate(async snapshot => {
    const { emit } = await import('/js/core/bus.js');
    emit('loyalty-updated', snapshot);
  }, loyaltyStore.snapshot());
  const adjusted = page.waitForResponse('**/api/loyalty/adjust');
  await top.getByText('+50').click();
  assert.deepEqual((await adjusted).request().postDataJSON(), { user: 'newleader', delta: 50, platform: 'twitch' });

  // Recover new config and redemptions over slow HTTP after losing the live socket.
  for (const ws of srv.wss.clients) ws.terminate();
  await page.route('**/api/loyalty', async route => {
    await new Promise(resolve => setTimeout(resolve, 300));
    await route.continue();
  });
  snapshot.config.rewards[1].alertText = 'Updated text!';
  loyaltyStore.setConfig({ rewards: snapshot.config.rewards, pointsPerFollow: 99 });
  loyaltyStore.redeem('newleader', 'hydrate');
  const reloaded = page.waitForResponse('**/api/loyalty');
  await page.getByText('Refresh Data').click();
  await (await reloaded).finished();
  await page.getByText(/newleader → Hydrate Check/).waitFor();
  assert.equal(await page.locator('label .an-input').nth(1).inputValue(), '99');
  const remove = page.waitForRequest('**/api/loyalty/config');
  await page.locator('tr:has(code)').filter({ hasText: 'hydrate' }).getByText('×').click();
  assert.deepEqual((await remove).postDataJSON().rewards, snapshot.config.rewards.slice(1));
  await page.getByText('!redeem hydrate', { exact: true }).waitFor({ state: 'detached' });
  page.once('dialog', dialog => dialog.accept());
  await page.getByText('Reset all points').click();
  await page.getByText(/No viewers tracked yet/).waitFor();
  assert.deepEqual(errors, []);
  for (const result of results) {
    assert.equal(result.focused, true);
    assert.equal(result.added, result.workload === 'points' ? 200 : 0);
  }
} finally {
  await browser.close();
  srv.close();
}
