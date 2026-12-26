// Run from either checkout with Playwright installed. Set CPU=4 to simulate a slower device.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

async function run(browser) {
  const cpu = Number(process.env.CPU || 1);
  const page = await browser.newPage({ viewport: { width: 1600, height: 960 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.text().includes('bus handler failed')) errors.push(m.text()); });
  const ui = path.resolve('ui');
  await page.routeWebSocket('**/events*', () => {});
  await page.route('**/*', route => {
    const { pathname } = new URL(route.request().url());
    if (pathname.startsWith('/api/')) return route.fulfill({ json: {} });
    const file = path.resolve(ui, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(ui + path.sep)) return route.abort();
    return route.fulfill({ path: file });
  });
  await page.goto('http://127.0.0.1:7777/#/monitor');
  await page.waitForSelector('.cm-chat-feed');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  const stats = await page.evaluate(async () => {
    const { emit } = await import('/js/core/bus.js');
    const feed = document.querySelector('.cm-chat-feed');
    const frame = () => new Promise(requestAnimationFrame);
    const highlights = { enabled: true, questions: true, keywords: [], bigGiftDiamonds: 100 };
    const brand = { name: 'Studio', accent: '#225588' };
    emit('bridge-state', { brand, highlights });
    for (let i = 0; i < 200; i++) {
      emit('event', { type: 'comment', user: 'u' + i, text: 'hello ' + i, ts: i, platform: 'tiktok' });
    }
    let inserts = 0;
    const observer = new MutationObserver(records => {
      for (const record of records) inserts += record.addedNodes.length;
    });
    observer.observe(feed, { childList: true });
    const samples = [];
    for (let run = 0; run < 6; run++) {
      await frame();
      inserts = 0;
      const start = performance.now();
      for (let i = 1; i <= 40; i++) {
        emit('bridge-state', {
          brand: { ...brand }, highlights: { ...highlights, keywords: [] }, goals: { diamonds: i },
          poll: { active: true, total: i, question: 'Next?', options: [{ label: 'A', pct: 50 }, { label: 'B', pct: 50 }] },
        });
      }
      const elapsed = performance.now() - start;
      await Promise.resolve();
      if (run) samples.push(elapsed);
    }
    observer.disconnect();
    return { medianMs: samples.sort((a, b) => a - b)[2], inserts, rows: feed.children.length };
  });
  console.log({ cpu, ...stats });
  assert.equal(stats.rows, 80);
  assert.equal(stats.inserts, 0);
  assert.match(await page.locator('.cm-goal-wrap .k').textContent(), /\/ 40 /);
  assert.match(await page.locator('body').textContent(), /40 votes/);
  await page.evaluate(async () => {
    const { emit } = await import('/js/core/bus.js');
    const feed = document.querySelector('.cm-chat-feed');
    const search = document.querySelector('.cm-search');
    const check = (ok, reason) => { if (!ok) throw new Error(reason); };
    const first = feed.firstChild;
    feed.scrollTop = 0;
    feed.dispatchEvent(new Event('scroll'));
    emit('bridge-state', { highlights: { enabled: true, questions: true, keywords: [], bigGiftDiamonds: 100 } });
    check(feed.firstChild === first && feed.scrollTop === 0, 'unchanged chat and scroll');
    emit('bridge-state', { highlights: { keywords: ['hello 120'] } });
    check(feed.firstChild.matches('.hl-keyword'), 'keyword refresh');
    emit('bridge-state', { brand: { name: 'hello 121', accent: '#112233' } });
    check(feed.children[1].matches('.hl-keyword'), 'brand name');
    check(feed.querySelector('.cm-chat-user').style.color === 'rgb(17, 34, 51)', 'accent');
    emit('bridge-state', { brand: { name: '' }, moderation: { blockedUsers: ['spam'] } });
    emit('bridge-meta', { handle: 'hello 122' });
    check(feed.children[2].matches('.hl-keyword'), 'fallback handle');
    search.value = 'hello 120';
    search.dispatchEvent(new Event('input'));
    check(feed.children.length === 1 && feed.firstChild.matches('.hl-keyword'), 'search');
    emit('event', { type: 'comment', user: 'spam', text: 'hello 120' });
    check(feed.children.length === 1 && feed.firstChild.matches('.hl-keyword'), 'moderation');
    emit('event', { type: 'comment', user: 'new', text: 'other' });
    check(feed.firstChild.matches('.cm-chat-empty'), 'filtered-out comment still evicts an expired match');
    search.value = '';
    search.dispatchEvent(new Event('input'));
    emit('session-hydrate', { recentEvents: [{ type: 'comment', user: 'host', text: 'Ready?' }] });
    check(feed.children.length === 1 && feed.firstChild.matches('.hl-question'), 'hydration');
    emit('bridge-state', { highlights: { enabled: false } });
    check(!feed.querySelector('.hl-question'), 'disable highlights');
  });
  assert.deepEqual(errors, []);
}

chromium.launch().then(async browser => {
  try { await run(browser); } finally { await browser.close(); }
});
