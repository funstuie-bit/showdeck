// Run from the checkout under test with Playwright and Chromium installed.
// CPU=4 node scripts/bench-clips.cjs   (default CPU=1, EVENTS=250000)
// BROWSER=webkit node scripts/bench-clips.cjs   (no CPU throttling)
const { chromium, webkit } = require('playwright');
const engine = process.env.BROWSER === 'webkit' ? webkit : chromium;
const path = require('node:path');
const assert = require('node:assert/strict');

async function run(browser) {
  const cpu = Number(process.env.CPU || 1);
  const events = Number(process.env.EVENTS || 250000);
  assert.ok(Number.isSafeInteger(events) && events >= 10, "EVENTS must be at least 10");
  const ui = path.resolve('ui');
  const page = await browser.newPage({ viewport: { width: 1600, height: 960 } });
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  await page.routeWebSocket('**/events*', () => {});
  await page.route('**/*', route => {
    const { pathname } = new URL(route.request().url());
    if (pathname.startsWith('/api/')) return route.fulfill({ json: {} });
    const file = path.resolve(ui, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(ui + path.sep)) return route.abort();
    return route.fulfill({ path: file });
  });
  await page.goto('http://127.0.0.1:7777/#/clips');
  await page.waitForSelector('#cl-video');
  if (cpu !== 1) {
    assert.equal(engine.name(), 'chromium', 'CPU throttling needs Chromium');
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  }

  const result = await page.evaluate(async n => {
    const video = document.querySelector('#cl-video');
    const canvas = document.querySelector('.cl-spikes-canvas');
    const input = document.querySelector('#cl-log');
    // Replace just the media clock. Use the actual log loader, UI and canvas.
    const setDuration = value => {
      Object.defineProperty(video, 'duration', { value, configurable: true });
      video.dispatchEvent(new Event('loadedmetadata'));
    };
    Object.defineProperty(video, 'currentTime', { value: 0, writable: true });
    async function load(rows) {
      const transfer = new DataTransfer();
      transfer.items.add(new File([rows.join('\n')], 'session.jsonl'));
      input.files = transfer.files;
      input.dispatchEvent(new Event('change'));
      await new Promise(resolve => {
        const observer = new MutationObserver(() => { observer.disconnect(); resolve(); });
        observer.observe(document.querySelector('#cl-auto-status'), { childList: true });
      });
    }
    const image = () => canvas.toDataURL();
    setDuration(6400);
    await load(Array.from({ length: n }, (_, i) => JSON.stringify({
      type: i % 4 ? 'comment' : 'gift', ts: 100000 + Math.round(i * 6250000 / n), diamonds: i % 30,
    })));
    const samples = [];
    for (let pass = 0; pass < 6; pass++) {
      await new Promise(requestAnimationFrame);
      const start = performance.now();
      for (let i = 0; i < 60; i++) {
        video.currentTime = (i + 1) * 50;
        video.dispatchEvent(new Event('timeupdate'));
      }
      if (pass) samples.push(performance.now() - start);
    }
    const first = image();
    video.currentTime = 0;
    video.dispatchEvent(new Event('seeked'));
    const moved = image();
    const flash = '{"type":"system","text":"flash","ts":100000}';
    const gift = '{"type":"gift","diamonds":100,"ts":130000}';
    await load([flash, gift]);
    const replaced = image();
    setDuration(100);
    const resizedTime = image();
    document.querySelector('#cl-align-tc').value = '15';
    document.querySelector('#cl-align').click();
    const aligned = image();
    document.querySelector('#cl-find').click();
    const rescored = image();
    canvas.parentElement.style.width = '480px';
    video.dispatchEvent(new Event('timeupdate'));
    const resized = image();
    await load(['invalid']);
    const empty = image();
    await load([flash, gift]);
    const images = [first, moved, replaced, resizedTime, aligned, rescored, resized, empty, image()];
    return {
      medianMs: samples.sort((a, b) => a - b)[2],
      resized: canvas.width === canvas.parentElement.clientWidth,
      changed: new Set(images).size,
      images,
    };
  }, events);
  const fingerprint = require('node:crypto').createHash('sha256').update(result.images.join(' ')).digest('hex');
  console.log({ browser: browser.version(), cpu, events, medianMs: result.medianMs, fingerprint });
  assert.deepEqual(errors, []);
  assert.ok(result.resized);
  assert.equal(result.changed, 9);
  if (process.env.MAX_MS) assert.ok(result.medianMs < Number(process.env.MAX_MS));
}

engine.launch().then(async browser => {
  try { await run(browser); } finally { await browser.close(); }
});
