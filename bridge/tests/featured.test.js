// Featured-comment store tests (Phase C, task C3). makeFeaturedStore() is a
// pure in-memory store exported from bridge/src/server.js — no sockets, no
// HTTP — so node drives it directly. The /featured routes on the loopback
// bridge are a thin shell over this store.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeFeaturedStore } from '../src/server.js';

test('get() before any set() returns null', () => {
  const store = makeFeaturedStore();
  assert.equal(store.get(), null);
});

test('set/get round trip returns the stored user and text with an ms-epoch ts', () => {
  const store = makeFeaturedStore();
  const before = Date.now();
  store.set('sam', 'nice stream!');
  const got = store.get();
  const after = Date.now();
  assert.equal(got.user, 'sam');
  assert.equal(got.text, 'nice stream!');
  assert.equal(typeof got.ts, 'number');
  assert.ok(got.ts >= before && got.ts <= after);
});

test('text is clamped to 300 characters', () => {
  const store = makeFeaturedStore();
  const long = 'x'.repeat(301);
  store.set('sam', long);
  assert.equal(store.get().text.length, 300);
  assert.equal(store.get().text, long.slice(0, 300));
});

test('user is clamped to 80 characters', () => {
  const store = makeFeaturedStore();
  const longName = 'u'.repeat(81);
  store.set(longName, 'hi');
  assert.equal(store.get().user.length, 80);
  assert.equal(store.get().user, longName.slice(0, 80));
});

test('set overwrites: the store holds a single object', () => {
  const store = makeFeaturedStore();
  store.set('sam', 'first');
  store.set('kim', 'second');
  const got = store.get();
  assert.equal(got.user, 'kim');
  assert.equal(got.text, 'second');
});

test('reset() clears the store back to null', () => {
  const store = makeFeaturedStore();
  store.set('sam', 'bye');
  store.reset();
  assert.equal(store.get(), null);
});

test('each makeFeaturedStore() is an independent instance', () => {
  const a = makeFeaturedStore();
  const b = makeFeaturedStore();
  a.set('sam', 'only in a');
  assert.equal(b.get(), null);
});

test('get() returns a defensive copy, not the stored object', () => {
  const store = makeFeaturedStore();
  store.set('sam', 'hi');
  store.get().user = 'hacked';
  assert.equal(store.get().user, 'sam');
});
