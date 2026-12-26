// SHOWDECK — history.js unit tests (node:test).
//
// Each test loads its own fresh module instance: the appended query string
// busts Node's ESM cache, so undo-stack state never leaks between cases.
// The module under test is always ../../ui/js/core/history.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';

const HISTORY_URL = new URL('../../ui/js/core/history.js', import.meta.url);
let seq = 0;
const freshHistory = () => import(`${HISTORY_URL.href}?case=${++seq}`);

test('push / undo / redo sequence', async () => {
  const h = await freshHistory();
  assert.equal(h.getCurrent(), null);
  assert.equal(h.undo(), null);
  assert.equal(h.redo(), null);

  h.push({ v: 1 });
  h.push({ v: 2 });
  h.push({ v: 3 });
  assert.deepEqual(h.getCurrent(), { v: 3 });

  assert.deepEqual(h.undo(), { v: 2 }); // 3 -> 2
  assert.deepEqual(h.getCurrent(), { v: 2 });
  assert.deepEqual(h.redo(), { v: 3 }); // 2 -> 3
  assert.deepEqual(h.getCurrent(), { v: 3 });

  assert.deepEqual(h.undo(), { v: 2 });
  assert.deepEqual(h.undo(), { v: 1 });
  assert.equal(h.undo(), null); // cannot step before the first state
  assert.deepEqual(h.getCurrent(), { v: 1 });
  assert.deepEqual(h.redo(), { v: 2 });
});

test('push deep-copies state; reads return copies too', async () => {
  const h = await freshHistory();
  const first = { v: 1, nested: { list: [1, 2] } };
  h.push(first);
  h.push({ v: 2 });

  // mutating the caller's object must not touch the stored state
  first.v = 99;
  first.nested.list.push(3);
  assert.deepEqual(h.undo(), { v: 1, nested: { list: [1, 2] } });

  // mutating a returned copy must not touch the stored state
  const cur = h.getCurrent();
  cur.v = 42;
  assert.deepEqual(h.getCurrent(), { v: 1, nested: { list: [1, 2] } });
});

test('caps the stack at 100 entries, dropping the oldest', async () => {
  const h = await freshHistory();
  for (let i = 0; i < 105; i++) h.push({ i });

  assert.deepEqual(h.getCurrent(), { i: 104 }); // newest push is current

  let undos = 0;
  while (h.undo() !== null) undos++;
  assert.equal(undos, 99); // 100 entries deep: 99 steps back possible

  assert.deepEqual(h.getCurrent(), { i: 5 }); // pushes 0-4 were dropped
  assert.equal(h.undo(), null);
});

test('a new push clears the redo stack', async () => {
  const h = await freshHistory();
  h.push({ v: 1 });
  h.push({ v: 2 });
  h.push({ v: 3 });

  assert.deepEqual(h.undo(), { v: 2 }); // redo now holds { v: 3 }
  assert.deepEqual(h.redo(), { v: 3 }); // sanity: redo works
  assert.deepEqual(h.undo(), { v: 2 }); // redo holds { v: 3 } again

  h.push({ v: 4 });
  assert.equal(h.redo(), null); // cleared by the push
  assert.deepEqual(h.getCurrent(), { v: 4 });
  assert.deepEqual(h.undo(), { v: 2 });
});

test('image history preserves source changes, arbitrary keys and nested metadata independently', async () => {
  const h = await freshHistory();
  const layers = JSON.parse('[{"type":"image","src":"old","__proto__":{"id":"safe"},"fx":{"list":[1]}},{"type":"image","src":null},{"type":"image","src":"third"}]');
  const expected = JSON.parse(JSON.stringify(layers));
  h.push(layers);
  layers[0].fx.list.push(2);
  layers[0].src = 'new';
  layers[1].src = '';
  layers.reverse();
  h.push(layers);
  const old = h.undo();
  assert.deepEqual(old, expected);
  assert.equal(Object.getPrototypeOf(old[0]), Object.prototype);
  old[0].fx.list.pop();
  old[0].src = 'other';
  assert.deepEqual(h.getCurrent(), expected);
  const next = h.redo();
  assert.deepEqual(next, layers);
  next[2].fx.list.pop();
  assert.deepEqual(h.getCurrent(), layers);
});
