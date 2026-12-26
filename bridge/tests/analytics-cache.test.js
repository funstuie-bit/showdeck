import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, appendFile, writeFile, rename, rm, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { get } from 'node:http';
import { join } from 'node:path';
import { start } from '../src/server.js';
import { makeAnalyticsReader } from '../src/analytics.js';
import { summarizeSessions } from '../../ui/js/core/analytics-core.js';

const event = (user, diamonds = 1) => JSON.stringify({
  type: 'gift', user, diamonds, ts: Date.UTC(2026, 0, 10, 3),
}) + '\n';

test('analytics reuses summaries, evicts absent files and limits retained viewers', async () => {
  const reads = [];
  const files = { a: event('Anna'), b: event('Bob'), c: event('Cal') + event('Dan') };
  const read = makeAnalyticsReader(async (name) => {
    reads.push(name);
    return files[name];
  }, 2);
  const entries = Object.keys(files).map(name => ({ name, version: '1' }));
  const expected = summarizeSessions(entries.map(({ name }) => ({ name, text: files[name] })));
  assert.deepEqual(await read(entries), expected);
  assert.deepEqual(await read(entries), expected);
  assert.deepEqual(reads, ['a', 'b', 'c']);
  // A changed window can reuse a cached file, but not an evicted one.
  await read([entries[0], entries[2]]);
  assert.deepEqual(reads.slice(3), ['c']);
  await read([entries[0]]);
  await read(entries);
  assert.deepEqual(reads.slice(4), ['b', 'c']);
  files.a += event('Eve');
  entries[0].version = '2';
  assert.equal((await read(entries)).totals.uniqueUsers, 5);
});

test('analytics retries unreadable files and recomputes local hours after timezone changes', async () => {
  const original = process.env.TZ;
  let calls = 0;
  const read = makeAnalyticsReader(async () => {
    if (++calls === 1) throw new Error('temporarily unavailable');
    return event('Anna');
  });
  const entries = [{ name: 'a', version: '1' }];
  try {
    process.env.TZ = 'UTC';
    assert.equal((await read(entries)).totals.streams, 0);
    assert.equal((await read(entries)).byHour[3], 1);
    process.env.TZ = 'Asia/Tokyo';
    assert.equal((await read(entries)).byHour[12], 1);
  } finally {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  }
});

test('analytics HTTP refresh follows a disconnect, appends, replacement with same size and mtime, and deletion', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'showdeck-analytics-'));
  const file = join(dir, 'demo.jsonl');
  const srv = await start({ uiDir: dir, sessionsDir: dir, port: 0 });
  const api = 'http://127.0.0.1:' + srv.server.address().port + '/api/';
  const totals = async () => (await (await fetch(api + 'analytics')).json()).totals;
  try {
    await writeFile(file, event('Anna'));
    srv.server.once('request', req => req.destroy());
    await assert.rejects(new Promise((resolve, reject) => {
      get(api + 'analytics', resolve).on('error', reject);
    }), { code: 'ECONNRESET' });
    assert.equal((await totals()).diamonds, 1);
    await appendFile(file, event('Anna'));
    await utimes(file, 100, 100);
    assert.equal((await totals()).diamonds, 2);
    await writeFile(file + '.tmp', event('Anna', 3) + event('Anna', 4));
    await utimes(file + '.tmp', 100, 100);
    await rename(file + '.tmp', file);
    assert.equal((await totals()).diamonds, 7);
    const { sessions } = await (await fetch(api + 'sessions')).json();
    assert.deepEqual(Object.keys(sessions[0]).sort(), ['mtime', 'name', 'size']);
    await rm(file);
    assert.equal((await totals()).streams, 0);
  } finally {
    srv.close();
    await rm(dir, { recursive: true, force: true });
  }
});
