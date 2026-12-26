// Run from either checkout with Node 24+ and the bridge dependencies installed.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

// Optional end-to-end run. Install Playwright and WebKit, then run
// RUNTIME=bun WEBKIT=1 node scripts/bench-loyalty.mjs
async function measureDesk(url) {
  const { webkit } = await import('playwright');
  const browser = await webkit.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    await page.addInitScript(() => {
      window.sockets = [];
      window.WebSocket = class extends WebSocket {
        constructor(...args) { super(...args); window.sockets.push(this); }
      };
    });
    await page.goto(url + '/#/live');
    await page.waitForSelector('.live-feed-list');
    await page.waitForFunction(() => window.sockets[0]?.readyState === 1);
    await page.evaluate(async () => {
      window.session = await import('/js/live/session.js');
      window.feed = document.querySelector('.live-feed-list');
    });
    const post = async i => {
      const response = await fetch(url + '/api/ingest', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'comment', platform: 'tiktok', user: 'viewer' + i, text: 'Test message ' + i + '!' }),
      });
      assert.ok((await response.json()).ok);
    };
    const visible = i => page.waitForFunction(n =>
      window.feed.textContent.includes('Test message ' + n + '!') &&
      window.session.getState().stats.comments === n, i);
    const samples = [];
    let count = 0;
    for (const burst of [100, 150, 150, 150]) {
      const start = performance.now();
      for (let i = 0; i < burst; i += 10) {
        await Promise.all(Array.from({ length: 10 }, () => post(++count)));
      }
      await visible(count);
      await page.evaluate(() => new Promise(requestAnimationFrame));
      if (burst === 150) samples.push(performance.now() - start);
    }
    await page.evaluate(() => window.sockets[0].close());
    await page.waitForFunction(() => window.sockets[0].readyState === 3);
    await post(++count);
    await visible(count);
    const restored = await page.evaluate(() => [...window.feed.children].map(row => row.textContent));
    assert.equal(restored.length, 80);
    assert.equal(new Set(restored).size, 80);
    assert.deepEqual(errors, []);
    console.log({ webkit: browser.version(), burst150MedianMs: samples.sort((a, b) => a - b)[1],
      comments: count, restoredRows: restored.length });
  } finally {
    await browser.close();
  }
}

async function measure(size) {
  const viewers = Array.from({ length: size }, (_, i) => ({
    user: 'viewer' + i, platform: 'tiktok', points: (i * 7919) % 5000,
    diamonds: i % 80, gifts: 4, messages: 10, lastSeenTs: 1798200000000, lastCommentTs: 0,
  }));
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const { port } = socket.address();
  await new Promise(resolve => socket.close(resolve));
  const url = 'http://127.0.0.1:' + port;
  const dir = mkdtempSync(join(tmpdir(), 'showdeck-loyalty-'));
  let child, ws;
  try {
    writeFileSync(join(dir, 'showdeck-loyalty.json'), JSON.stringify({ viewers }, null, 2));
    child = spawn(process.env.RUNTIME || process.execPath,
      ['bridge/src/index.js', '--port', String(port), '--no-open', '--data-dir', dir],
      { stdio: ['ignore', 'pipe', 'inherit'] });
    const [banner] = await once(child.stdout, 'data', { signal: AbortSignal.timeout(5000) });
    assert.ok(banner.toString().includes(url));
    if (process.env.WEBKIT) return await measureDesk(url);
    const status = [], likes = [];
    for (let i = 0; i < 12; i++) {
      const start = performance.now();
      const result = await (await fetch(url + '/api/status')).json();
      status.push(performance.now() - start);
      assert.equal(result.loyalty.totalViewers, size);
    }
    let updates = 0;
    ws = new WebSocket('ws://127.0.0.1:' + port + '/events');
    ws.onmessage = ({ data }) => {
      if (JSON.parse(data).type === 'loyalty-updated') updates++;
    };
    await once(ws, 'open', { signal: AbortSignal.timeout(5000) });
    for (let i = 0; i < 32; i++) {
      const start = performance.now();
      const result = await (await fetch(url + '/api/ingest', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'like', count: 10, user: 'viewer' + i }),
      })).json();
      likes.push(performance.now() - start);
      assert.ok(result.ok);
    }
    for (let i = 0; updates < likes.length && i < 100; i++) await delay(10);
    assert.equal(updates, likes.length);
    const sorted = a => a.sort((a, b) => a - b);
    console.log({ size, firstStatusMs: status[0], statusP50Ms: sorted(status)[6],
      likeP50Ms: sorted(likes)[16], likeP95Ms: likes[30], updates });
    if (size === 100000 && process.env.MAX_LIKE_MS) assert.ok(likes[16] < Number(process.env.MAX_LIKE_MS));
  } finally {
    ws?.close();
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      child.kill();
      await once(child, 'exit');
    }
    rmSync(dir, { recursive: true, force: true });
  }
}

for (const n of process.env.WEBKIT ? [100000] : [1000, 10000, 100000]) await measure(n);
