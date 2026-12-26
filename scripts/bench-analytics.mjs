// Run from either checkout with the same Node version and bridge dependencies.
// node scripts/bench-analytics.mjs [eventsPerSession=40000] [viewersPerSession=1000]
import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { start } = await import(pathToFileURL(resolve('bridge/src/server.js')));
const events = Number(process.argv[2] ?? 40000);
const viewers = Number(process.argv[3] ?? 1000);
assert(Number.isSafeInteger(events) && events > 0);
assert(Number.isSafeInteger(viewers) && viewers > 0 && viewers <= events);
const dir = mkdtempSync(join(tmpdir(), 'showdeck-analytics-'));
const server = await start({ uiDir: dir, sessionsDir: dir, port: 0 });
const url = 'http://127.0.0.1:' + server.server.address().port + '/api/';
const sessions = 30;
let latest;
let bytes = 0;
let maxGap = 0;

async function measure(appended = false) {
  const t = performance.now();
  let last = t;
  function tick() {
    const now = performance.now();
    maxGap = Math.max(maxGap, now - last);
    last = now;
  }
  const timer = setInterval(tick, 5);
  try {
    const { totals } = await (await fetch(url + 'analytics')).json();
    tick();
    assert.equal(totals.streams, sessions);
    assert.equal(totals.uniqueUsers, viewers + Number(appended));
    assert.equal(totals.diamonds, sessions * Math.ceil(events / 10) * 2 + Number(appended));
    return last - t;
  } finally {
    clearInterval(timer);
  }
}

try {
  for (let day = 0; day < sessions; day++) {
    const date = new Date(Date.UTC(2026, 0, 1 + day));
    latest = join(dir, date.toISOString().slice(0, 10) + '-demo.jsonl');
    const log = Array.from({ length: events }, (_, i) => JSON.stringify({
      type: i % 10 ? 'comment' : 'gift', platform: 'tiktok',
      user: 'user' + (i % viewers), ts: +date + i * 100,
      ...(i % 10 ? { text: 'hello from chat' } : { diamonds: 2, gift: 'rose' }),
    })).join('\n') + '\n';
    writeFileSync(latest, log);
    bytes += Buffer.byteLength(log);
  }
  // Warm up the loopback connection independently of the dashboard.
  await (await fetch(url + 'sessions')).json();
  const coldMs = await measure();
  const warmMs = [];
  for (let i = 0; i < 5; i++) warmMs.push(await measure());
  appendFileSync(latest, JSON.stringify({
    type: 'gift', platform: 'tiktok', user: 'Last', ts: Date.now(), diamonds: 1, gift: 'rose',
  }) + '\n');
  const appendMs = await measure(true);
  console.log({
    node: process.version, sessions, events, viewers, bytes,
    coldMs, warmMedianMs: warmMs.sort((a, b) => a - b)[2], appendMs,
    worst5msTimerGapMs: maxGap, peakMiBIncludingSetup: process.resourceUsage().maxRSS / 1024,
  });
} finally {
  server.close();
  rmSync(dir, { recursive: true, force: true });
}
