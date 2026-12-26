import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import WebSocket from 'ws';
import { start } from '../src/server.js';
import { makeLoyaltyStore } from '../src/loyalty.js';

test('display sockets skip leaderboard broadcasts and can join the studio without reconnecting', { timeout: 5000 }, async t => {
  const loyaltyStore = makeLoyaltyStore();
  const srv = await start({ uiDir: '.', port: 0, loyaltyStore });
  t.after(() => srv.close());
  const url = 'ws://127.0.0.1:' + srv.server.address().port + '/events';
  const receive = async ws => JSON.parse((await once(ws, 'message'))[0]);
  const connect = async query => {
    const ws = new WebSocket(url + query);
    assert.equal((await receive(ws)).type, 'state');
    return ws;
  };
  const display = '?brand=on-change&loyalty=off';
  const monitor = await connect(display);
  const legacy = await connect('');
  const studio = await connect('?brand=on-change');
  const obs = await connect(display);

  // Count actual payload bytes while all four clients share one bridge.
  const totals = new Map();
  const done = [legacy, studio, monitor, obs].map(ws => new Promise(resolve => {
    const tally = { comments: 0, updates: 0, bytes: 0 };
    totals.set(ws, tally);
    function collect(data) {
      const { type } = JSON.parse(data);
      if (type === 'alert') {
        ws.off('message', collect);
        resolve();
        return;
      }
      tally.bytes += data.length;
      if (type === 'comment') tally.comments++;
      if (type === 'loyalty-updated') tally.updates++;
    }
    ws.on('message', collect);
  }));
  for (let i = 0; i < 200; i++) {
    const ev = { type: 'comment', platform: 'youtube', user: 'v' + i, text: 'hello ' + i, ts: Date.now() };
    srv.broadcast(ev);
    loyaltyStore.onEvent(ev);
    srv.broadcast({ type: 'loyalty-updated', loyalty: loyaltyStore.snapshot(50), ts: ev.ts });
  }
  srv.broadcast({ type: 'alert', text: 'done' });
  await Promise.all(done);
  assert.deepEqual(totals.get(legacy), totals.get(studio));
  assert.deepEqual(totals.get(obs), totals.get(monitor));
  assert.equal(totals.get(studio).comments, 200);
  assert.equal(totals.get(studio).updates, 200);
  assert.equal(totals.get(monitor).comments, 200);
  assert.equal(totals.get(monitor).updates, 0);
  t.diagnostic(`200 chatters: ${totals.get(studio).bytes} B studio, ${totals.get(monitor).bytes} B display`);

  monitor.terminate();
  const restored = await connect(display);
  const next = receive(restored);
  srv.broadcast({ type: 'loyalty-updated', loyalty: loyaltyStore.snapshot(50) });
  srv.broadcast({ type: 'gift' });
  assert.equal((await next).type, 'gift');
  restored.send(JSON.stringify({ do: 'subscribe-loyalty' }));
  assert.deepEqual((await receive(restored)).loyalty, loyaltyStore.snapshot(50));
  const update = receive(restored);
  loyaltyStore.adjustPoints('v2', 700);
  srv.broadcast({ type: 'loyalty-updated', loyalty: loyaltyStore.snapshot(50) });
  assert.deepEqual((await update).loyalty, loyaltyStore.snapshot(50));
});
