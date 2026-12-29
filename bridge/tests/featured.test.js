// Featured-comment tests against the live state store (makeStateStore), which
// backs the /featured HTTP routes in bridge/src/server.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeStateStore } from '../src/state.js';

test('getFeatured() before any setFeatured() returns null', () => {
  const store = makeStateStore();
  assert.equal(store.getFeatured(), null);
});

test('setFeatured/getFeatured round trip returns the stored user and text with an ms-epoch ts', () => {
  const store = makeStateStore();
  const before = Date.now();
  store.setFeatured('sam', 'nice stream!');
  const got = store.getFeatured();
  const after = Date.now();
  assert.equal(got.user, 'sam');
  assert.equal(got.text, 'nice stream!');
  assert.equal(typeof got.ts, 'number');
  assert.ok(got.ts >= before && got.ts <= after);
});

test('text is clamped to 300 characters', () => {
  const store = makeStateStore();
  const long = 'x'.repeat(301);
  store.setFeatured('sam', long);
  assert.equal(store.getFeatured().text, long.slice(0, 300));
});

test('user is clamped to 80 characters', () => {
  const store = makeStateStore();
  const longName = 'u'.repeat(81);
  store.setFeatured(longName, 'hi');
  assert.equal(store.getFeatured().user, longName.slice(0, 80));
});

test('setFeatured overwrites: the store holds a single object', () => {
  const store = makeStateStore();
  store.setFeatured('sam', 'first');
  store.setFeatured('kim', 'second');
  const got = store.getFeatured();
  assert.equal(got.user, 'kim');
  assert.equal(got.text, 'second');
});

test('clearFeatured() clears the store back to null', () => {
  const store = makeStateStore();
  store.setFeatured('sam', 'bye');
  store.clearFeatured();
  assert.equal(store.getFeatured(), null);
});

test('each makeStateStore() has an independent featured slot', () => {
  const a = makeStateStore();
  const b = makeStateStore();
  a.setFeatured('sam', 'only in a');
  assert.equal(b.getFeatured(), null);
});

test('getFeatured() returns a defensive copy, not the stored object', () => {
  const store = makeStateStore();
  store.setFeatured('sam', 'hi');
  store.getFeatured().user = 'hacked';
  assert.equal(store.getFeatured().user, 'sam');
});
