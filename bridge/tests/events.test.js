// Normalizer tests: real 2.6.0 payload shapes in, internal schema out.
// Fixtures mirror the modern ts-rewrite payloads (user.displayId, content,
// giftDetails.giftName/diamondCount, repeatCount) plus one legacy flattened
// shape to prove the fallback path.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normChat, normGift, normLike, normFollow } from '../src/normalize.js';

test('normChat: modern payload', () => {
  const out = normChat({ content: 'hello from dublin', user: { displayId: 'sara_x', uniqueId: 'sara777' } });
  assert.equal(out.type, 'comment');
  assert.equal(out.user, 'sara_x');
  assert.equal(out.text, 'hello from dublin');
  assert.ok(Number.isFinite(out.ts));
});

test('normChat: missing user degrades to unknown, never throws', () => {
  const out = normChat({ content: 'hi' });
  assert.equal(out.user, 'unknown');
});

test('normGift: modern payload with giftDetails and repeat streak', () => {
  const out = normGift({
    user: { displayId: 'fan_42' },
    giftId: 5655,
    giftDetails: { giftName: 'Rose', diamondCount: 1 },
    repeatCount: 3,
  });
  assert.equal(out.type, 'gift');
  assert.equal(out.gift, 'Rose');
  assert.equal(out.count, 3);
  assert.equal(out.diamonds, 3); // 1 diamond x 3 repeats
});

test('normGift: legacy flattened payload', () => {
  const out = normGift({
    user: { uniqueId: 'oldfan' },
    giftName: 'Lion',
    diamondCount: 29999,
    repeatCount: 1,
  });
  assert.equal(out.user, 'oldfan');
  assert.equal(out.gift, 'Lion');
  assert.equal(out.diamonds, 29999);
});

test('normGift: no gift info at all still yields a stable label', () => {
  const out = normGift({ user: { displayId: 'x' }, giftId: 999 });
  assert.equal(out.gift, 'gift_999');
  assert.equal(out.diamonds, 0);
});

test('normLike: per-event like count', () => {
  const out = normLike({ user: { displayId: 'liker' }, likeCount: 15 });
  assert.equal(out.type, 'like');
  assert.equal(out.count, 15);
});

test('normFollow: user passthrough', () => {
  const out = normFollow({ user: { displayId: 'newfollower' } });
  assert.equal(out.type, 'follow');
  assert.equal(out.user, 'newfollower');
  assert.ok(Number.isFinite(out.ts));
});
