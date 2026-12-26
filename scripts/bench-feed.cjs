// From the repo root, with Playwright and its Chromium installed:
// node scripts/bench-feed.cjs [path/to/ui]    (CPU=4 for 4x CPU throttling)
// Static UI and synthetic events only. No live bridge or user data needed.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

async function run(browser) {
  const ui = path.resolve(process.argv[2] || 'ui');
  const cpu = Number(process.env.CPU || 1);
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  const errors = [];
  page.on('pageerror', err => errors.push(String(err)));
  page.on('console', msg => {
    if (msg.text().includes('bus handler failed')) errors.push(msg.text());
  });
  await page.routeWebSocket('**/events*', () => {});
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    const file = path.resolve(ui, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
    if (url.hostname !== '127.0.0.1' || !file.startsWith(ui + path.sep)) return route.abort();
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: {} });
    if (route.request().method() === 'POST') return route.fulfill({ status: 204 });
    return route.fulfill({ path: file });
  });
  await page.goto('http://127.0.0.1:7777/#/live');
  await page.waitForSelector('.live-feed-list');

  const samples = await page.evaluate(async () => {
    const { emit } = await import('/js/core/bus.js');
    const feed = document.querySelector('.live-feed-list');
    const frame = () => new Promise(requestAnimationFrame);
    let inserts = 0;
    const observer = new MutationObserver(records => {
      for (const record of records) inserts += record.addedNodes.length;
    });
    observer.observe(feed, { childList: true });
    const samples = [];
    let n = 0;
    for (let run = 0; run < 6; run++) {
      await frame();
      inserts = 0;
      const start = performance.now();
      for (let i = 0; i < 500; i++) {
        n++;
        emit('event', { type: 'comment', user: 'u' + n, text: 'Comment ' + n + '?', platform: 'tiktok', ts: Date.now() });
      }
      const dispatch = performance.now() - start;
      await frame();
      feed.getBoundingClientRect();
      const layout = performance.now() - start;
      if (run) samples.push({ dispatch, layout, inserts });
      if (feed.children.length !== 100 ||
          !feed.firstChild.textContent.includes('Comment ' + n + '?') ||
          !feed.lastChild.textContent.includes('Comment ' + (n - 99) + '?') ||
          document.querySelector('#live-stat-comments').textContent !== n.toLocaleString()) {
        throw new Error('Wrong feed order, size or comment count');
      }
    }
    observer.disconnect();
    return samples;
  });
  const median = key => samples.map(s => s[key]).sort((a, b) => a - b)[2];
  console.log('Chromium', browser.version(), 'CPU x' + cpu, '500 comments, median of 5 after warmup',
    { dispatchMs: median('dispatch'), nextFrameLayoutMs: median('layout'), rowInsertions: median('inserts') });

  await page.evaluate(async () => {
    const { emit } = await import('/js/core/bus.js');
    const feed = document.querySelector('.live-feed-list');
    const search = document.querySelector('.live-feed-search');
    const check = (ok, message) => { if (!ok) throw new Error(message); };
    const filter = value => {
      search.value = value;
      search.dispatchEvent(new Event('input'));
    };
    feed.scrollTop = 300;
    await new Promise(requestAnimationFrame);
    const selected = feed.children[16];
    const star = selected.querySelector('button');
    star.focus({ preventScroll: true });
    emit('event', { type: 'comment', user: 'reader', text: 'more' });
    await new Promise(requestAnimationFrame);
    check(feed.scrollTop > 0 && document.activeElement === star, 'Scroll and focus');
    filter('Comment 2902?');
    check(feed.children.length === 1 && feed.firstChild.matches('.ev-hl-q'), 'Question search');
    emit('event', { type: 'like', count: 1 });
    check(feed.firstChild.matches('.live-muted'), 'Hidden like evicts last matching row');
    filter('');
    document.querySelector('[data-filter="chat"]').click();
    emit('session-hydrate', { recentEvents: [{ type: 'comment', user: 'ava', text: 'hello' }] });
    emit('event', { type: 'gift', user: 'bob', gift: 'rose', diamonds: 200 });
    check(feed.children.length === 1 && feed.textContent.includes('hello'), 'Hydration and chat only');
    document.querySelector('[data-filter="all"]').click();
    check(feed.firstChild.matches('.ev-hl-gold'), 'Gift highlight');
    emit('bridge-state', { highlights: { keywords: ['hello'] } });
    check(feed.lastChild.matches('.ev-hl-kw'), 'Highlight refresh');
    const original = feed.lastChild;
    emit('event', { type: 'comment', user: 'zed', text: 'next' });
    emit('loyalty-updated', { totalViewers: 100000 });
    check(feed.lastChild === original, 'Unchanged rows must keep their identity');
    original.querySelector('[title^="Block"]').click();
    emit('event', { type: 'comment', user: 'ava', text: 'hello' });
    check(feed.firstChild.matches('.ev-blocked') && !feed.firstChild.querySelector('.hl-pill'), 'Block action');
  });
  assert.deepEqual(errors, []);
  assert.equal(median('inserts'), 500);
}

chromium.launch().then(async browser => {
  try { await run(browser); } finally { await browser.close(); }
});
