// Run from either checkout with Node 24+ and the bridge dependencies installed.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

async function measure(size) {
  const viewers = Array.from({ length: size }, (_, i) => ({
    user: 'viewer' + i, platform: 'tiktok', points: (i * 7919) % 5000,
    diamonds: i % 80, gifts: 4, messages: 10, lastSeenTs: 1798200000000, lastCommentTs: 1798200000000,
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

for (const n of [1000, 10000, 100000]) await measure(n);
