// Games scoring tests (Phase D, task D1). The engine lives in the UI tree
// (ui/js/core/games-core.js) and is pure — no DOM, no timers, no fetch —
// so node drives it with a fake clock: onLike/progress take an explicit
// nowMs and the auto-reset is pure arithmetic on it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeLikeRace, makeGiftDrop } from '../../ui/js/core/games-core.js';

const T0 = 1_000_000; // fake "now" for auto-reset arithmetic

// -- makeLikeRace -----------------------------------------------------------

test('milestone fires once per cycle and not again while below the next', () => {
  const race = makeLikeRace({ goal: 1000 });
  assert.equal(race.onLike(260, T0), 0.25); // 260/1000 crosses 0.25
  assert.equal(race.onLike(5, T0 + 1), null); // 265 — same milestone, nothing new
  assert.equal(race.onLike(235, T0 + 2), 0.5); // 500 — next one arms and fires
  assert.equal(race.onLike(1, T0 + 3), null); // 501
  assert.equal(race.progress(T0 + 4), 0.501);
});

test('one like burst crossing two milestones returns only the first', () => {
  const race = makeLikeRace({ goal: 1000 });
  assert.equal(race.onLike(600, T0), 0.25); // 600 crosses 0.25 AND 0.5
  assert.equal(race.onLike(10, T0 + 1), null); // 610 — 0.5 was consumed by the burst
  assert.equal(race.onLike(140, T0 + 2), 0.75); // 750
});

test('progress clamps to 0..1 around the goal', () => {
  const race = makeLikeRace({ goal: 100 });
  assert.equal(race.progress(T0), 0);
  race.onLike(250, T0 + 1); // way past the goal
  assert.equal(race.progress(T0 + 2), 1);
  assert.equal(race.progress(T0 + 3), 1);
});

test('crossing the goal marks done; a full-cycle burst still returns the first milestone', () => {
  const race = makeLikeRace({ goal: 100 });
  assert.equal(race.done(), false);
  assert.equal(race.onLike(100, T0), 0.25); // one burst crosses all four
  assert.equal(race.done(), true);
  assert.equal(race.progress(T0 + 1), 1);
});

test('onLike before the reset delay keeps the completed state', () => {
  const race = makeLikeRace({ goal: 100, resetDelayMs: 4000 });
  race.onLike(100, T0); // complete at T0
  assert.equal(race.onLike(50, T0 + 3999), null); // still inside the victory lap
  assert.equal(race.done(), true);
  assert.equal(race.progress(T0 + 3999), 1);
});

test('auto-reset zeroes totals and re-arms milestones after resetDelayMs', () => {
  const race = makeLikeRace({ goal: 100, resetDelayMs: 4000 });
  race.onLike(100, T0); // complete at T0
  // progress() performs the pending auto-reset check too:
  assert.equal(race.progress(T0 + 4000), 0);
  assert.equal(race.done(), false);
  assert.equal(race.onLike(30, T0 + 4001), 0.25); // milestones re-armed, fresh cycle
});

test('a later onLike performs the auto-reset, then scores the new cycle', () => {
  const race = makeLikeRace({ goal: 100, resetDelayMs: 4000 });
  race.onLike(100, T0); // complete at T0
  assert.equal(race.onLike(20, T0 + 4000), null); // reset happened, 20 < 25
  assert.equal(race.done(), false);
  assert.equal(race.progress(T0 + 4001), 0.2);
  assert.equal(race.onLike(10, T0 + 4002), 0.25); // 30/100 in the NEW cycle
});

test('manual reset() zeroes everything regardless of the delay', () => {
  const race = makeLikeRace({ goal: 100, resetDelayMs: 4000 });
  race.onLike(50, T0);
  race.reset(T0 + 1);
  assert.equal(race.progress(T0 + 1), 0);
  assert.equal(race.onLike(26, T0 + 2), 0.25); // re-armed by the manual reset
});

// -- makeGiftDrop -----------------------------------------------------------

test('coins = the diamonds total directly (no double multiply by count)', () => {
  const g = makeGiftDrop();
  const d = g.onGift({ user: 'tester', gift: 'rose', diamonds: 3, count: 3 });
  assert.deepEqual(d, { user: 'tester', gift: 'rose', coins: 3 });
  assert.deepEqual(g.drops(), [d]);
});

test('per-user coins accumulate on the leaderboard', () => {
  const g = makeGiftDrop();
  g.onGift({ user: 'alice', gift: 'rose', diamonds: 1, count: 3 }); // 1
  g.onGift({ user: 'alice', gift: 'rose', diamonds: 2, count: 5 }); // 2
  g.onGift({ user: 'bob', gift: 'lion', diamonds: 29999, count: 1 });
  assert.deepEqual(g.top(10), [
    { user: 'bob', coins: 29999 },
    { user: 'alice', coins: 3 },
  ]);
});

test('leaderboard sorts desc with ties stable by first appearance', () => {
  const g = makeGiftDrop();
  g.onGift({ user: 'alice', gift: 'rose', diamonds: 100, count: 1 }); // 100
  g.onGift({ user: 'bob', gift: 'rose', diamonds: 100, count: 2 }); // 100 (tie)
  g.onGift({ user: 'carol', gift: 'rose', diamonds: 300, count: 1 }); // 300
  assert.deepEqual(g.top(10), [
    { user: 'carol', coins: 300 },
    { user: 'alice', coins: 100 },
    { user: 'bob', coins: 100 },
  ]); // alice appeared before bob → stays ahead on the tie
});

test('top(n) caps the board size', () => {
  const g = makeGiftDrop({ board: 10 });
  for (let i = 1; i <= 15; i++) {
    g.onGift({ user: 'u' + i, gift: 'rose', diamonds: i, count: 1 });
  }
  const rows = g.top(10);
  assert.equal(rows.length, 10);
  assert.deepEqual(rows[0], { user: 'u15', coins: 15 }); // highest coins wins
  assert.deepEqual(rows[9], { user: 'u6', coins: 6 });
});

test('drop queue caps at 12 and discards the OLDEST pending drop', () => {
  const g = makeGiftDrop(); // dropQueue default 12
  for (let i = 1; i <= 13; i++) {
    g.onGift({ user: 'u' + String(i).padStart(2, '0'), gift: 'rose', diamonds: 1, count: 1 });
  }
  const drops = g.drops();
  assert.equal(drops.length, 12); // capped
  assert.equal(drops[0].user, 'u02'); // u01 was the OLDEST -> discarded
  assert.equal(drops[11].user, 'u13'); // the live event always wins
  // the discarded DROP still credited the leaderboard — only the animation
  // slot was dropped:
  assert.deepEqual(g.top(1), [{ user: 'u01', coins: 1 }]); // all tied -> first seen
});

test('drops() clears the queue: the second drain is empty', () => {
  const g = makeGiftDrop();
  g.onGift({ user: 'a', gift: 'rose', diamonds: 1, count: 1 });
  g.onGift({ user: 'b', gift: 'rose', diamonds: 1, count: 1 });
  assert.equal(g.drops().length, 2);
  assert.deepEqual(g.drops(), []); // drained
  g.onGift({ user: 'c', gift: 'rose', diamonds: 1, count: 1 });
  assert.deepEqual(g.drops().map((d) => d.user), ['c']); // fresh queue after drain
});

test('top matches a stable full sort over mixed gifts, corrections and changing board sizes', () => {
  const game = makeGiftDrop({ board: 7 });
  const totals = new Map();
  const give = (user, diamonds) => {
    game.onGift({ user, diamonds });
    totals.set(user, (totals.get(user) || 0) + diamonds);
  };
  const check = n => {
    const expected = [...totals].sort((a, b) => b[1] - a[1])
      .slice(0, n ?? 7).map(([user, coins]) => ({ user, coins }));
    assert.deepEqual(game.top(n), expected);
  };
  check();
  for (let i = 0; i < 150; i++) give('u' + i, i % 5);
  check(60);
  // An earlier arrival catches up on coins, then drops below the cutoff.
  give('u0', 4);
  assert.equal(game.top(1)[0].user, 'u0');
  give('u0', -8);
  check(60);
  for (let i = 0; i < 600; i++) {
    give('u' + (i * 137 % 211), i % 7 === 0 ? -5 : i % 4);
    check([1, 10, 60, 3, undefined, 59][i % 6]);
  }
  check(61);
  check(500);
  const copy = game.top();
  copy[0].coins = -999;
  copy.reverse();
  check();
});

test('non-finite corrections keep original sorting and subsequent score recovery', () => {
  const game = makeGiftDrop();
  game.onGift({ user: 'a', diamonds: 1 });
  game.onGift({ user: 'b', diamonds: 2 });
  game.top();
  game.onGift({ user: 'a', diamonds: Infinity });
  assert.equal(game.top(1)[0].user, 'a');
  game.onGift({ user: 'a', diamonds: -Infinity });
  assert.ok(Number.isNaN(game.top(1)[0].coins));
  game.onGift({ user: 'a', diamonds: 1 });
  assert.deepEqual(game.top(), [{ user: 'b', coins: 2 }, { user: 'a', coins: 1 }]);
});
