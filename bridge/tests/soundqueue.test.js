// Sound queue tests (Phase B). The queue lives in the UI tree
// (ui/js/core/sound-queue.js) and is pure — no DOM, no timers, no
// WebAudio — so node drives it with a fake clock: every pop() takes an
// explicit nowMs. Time is an abstract counter here, not wall time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeSoundQueue } from '../../ui/js/core/sound-queue.js';

const T0 = 1_000_000; // fake "now" for slot math

function clip(id, durMs, mode = 'queue') {
  return { id, gain: 1, mode, durMs };
}

test('queue mode pops FIFO and the slot blocks until slotEnd', () => {
  const q = makeSoundQueue();
  q.push(clip('chime', 5000));
  q.push(clip('airhorn', 5000));
  assert.equal(q.size(), 2);

  assert.equal(q.pop(T0).id, 'chime'); // FIFO: first in, first out
  assert.equal(q.size(), 1);           // popped clips leave the waiting list

  assert.equal(q.pop(T0 + 4999), null); // chime still sounding -> slot busy
  assert.equal(q.pop(T0 + 5000).id, 'airhorn'); // slotEnd reached -> next

  assert.equal(q.pop(T0 + 9999), null);  // airhorn still sounding
  assert.equal(q.pop(T0 + 10000), null); // drained: slot free, queue empty
  assert.equal(q.size(), 0);
});

test('cap 30: the 31st queue push drops the OLDEST waiting item', () => {
  const q = makeSoundQueue();
  for (let i = 1; i <= 30; i++) q.push(clip('s' + i, 1000));
  assert.equal(q.size(), 30);

  q.push(clip('s31', 1000));
  assert.equal(q.size(), 30); // capped: one in, the oldest out
  assert.equal(q.stats().dropped, 1);

  assert.equal(q.pop(T0).id, 's2'); // s1 was the OLDEST -> it was dropped
});

test('interrupt clears the playing slot and the queue; the next pop gets the interrupt item', () => {
  const q = makeSoundQueue();
  q.push(clip('chime', 60000));
  q.pop(T0); // chime sounding until T0+60000
  for (let i = 1; i <= 5; i++) q.push(clip('w' + i, 1000));
  assert.equal(q.size(), 5);

  q.push(clip('airhorn', 3000, 'interrupt'));
  assert.equal(q.size(), 1); // 5 waiters flushed, only the interrupt waits

  const item = q.pop(T0 + 1000); // old slotEnd (T0+60000) is irrelevant now
  assert.equal(item.id, 'airhorn');
  assert.equal(item.mode, 'interrupt');
  assert.equal(q.size(), 0);

  q.push(clip('after', 1000));
  assert.equal(q.pop(T0 + 3999), null); // interrupt holds its own 3000ms slot until T0+4000
  assert.equal(q.pop(T0 + 4000).id, 'after'); // successor pops right at expiry (tests23)
});

test('durMs 300000 is capped: slotEnd = start + 120000 (maxClipMs wins)', () => {
  const q = makeSoundQueue();
  q.push(clip('long', 300000));
  q.push(clip('next', 1000));

  assert.equal(q.pop(T0).id, 'long');
  assert.equal(q.pop(T0 + 119_999), null); // still inside the 2-minute cap
  assert.equal(q.pop(T0 + 120_000).id, 'next'); // cutoff reached -> frees
});

test('stop() empties the playing slot and the waiting list; size() counts waiting only', () => {
  const q = makeSoundQueue();
  q.push(clip('chime', 60000));
  q.push(clip('pop', 1000));
  q.push(clip('airhorn', 1000));
  q.pop(T0); // chime sounding until T0+60000

  assert.equal(q.size(), 2); // waiting only — the playing slot is not counted
  const before = q.stats();

  q.stop();
  assert.equal(q.size(), 0);
  assert.equal(q.pop(T0 + 1), null); // slot cleared: no mid-clip leftovers
  assert.deepEqual(q.stats(), before); // stop() flushes without counting drops

  q.push(clip('pop', 1000)); // usable again right after stop()
  assert.equal(q.pop(T0 + 2).id, 'pop');
});

test('stats(): played counts popped clips; interrupt flushes are not drops', () => {
  const q = makeSoundQueue();
  q.push(clip('a', 1000));
  q.push(clip('b', 1000, 'interrupt')); // flushes 'a' from the waiting list
  assert.deepEqual(q.stats(), { dropped: 0, played: 0 });

  assert.equal(q.pop(T0).id, 'b');
  assert.deepEqual(q.stats(), { dropped: 0, played: 1 });

  q.stop();
  assert.deepEqual(q.stats(), { dropped: 0, played: 1 }); // counters survive
});
