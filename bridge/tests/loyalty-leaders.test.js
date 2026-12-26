import test from 'node:test';
import assert from 'node:assert/strict';
import { makeLoyaltyEngine, rankForPoints } from '../../ui/js/core/loyalty-core.js';

// Compare with the pre-optimisation stable full sort using the actual saved state.
function check(engine, limit = 100) {
  const { viewers, config } = engine.serialize();
  const expected = viewers
    .sort((a, b) => b.points - a.points || b.diamonds - a.diamonds || a.user.localeCompare(b.user))
    .slice(0, Math.max(1, limit))
    .map(({ points, lastCommentTs, ...rest }) => {
      const rank = rankForPoints(Math.floor(points), config.ranks);
      return { ...rest, points: Math.floor(points), rank: rank.name, rankColor: rank.color };
    });
  const result = engine.snapshot(limit);
  assert.equal(result.totalViewers, viewers.length);
  assert.deepEqual(result.topViewers, expected);
}

test('live leaderboard matches a full sort across updates, demotions, redemption, reload and reset', () => {
  const viewers = Array.from({ length: 300 }, (_, i) => ({
    user: 'v' + i, points: 250 + (i * 17) % 29, diamonds: i % 4,
  }));
  const engine = makeLoyaltyEngine({ viewers });
  check(engine, 50);
  for (let i = 0; i < 160; i++) {
    const user = 'v' + ((i * 73) % 320);
    const type = ['like', 'comment', 'gift', 'follow', 'subscribe'][i % 5];
    engine.onEvent({ user, type, count: 3, diamonds: i % 13, platform: 'twitch' }, 20000 + i);
    check(engine, i % 2 ? 100 : 50);
  }
  const leader = () => engine.topViewers(1)[0].user;
  engine.adjustPoints(leader(), -2000);
  check(engine);
  engine.adjustPoints('New', 600);
  check(engine);
  assert.ok(engine.redeem(leader(), 'spin').ok);
  check(engine);
  assert.ok(engine.onEvent({ type: 'comment', user: leader(), text: '!redeem spin' }).redemption);
  check(engine);
  engine.setConfig({ pointsPerDiamond: 0, ranks: [{ name: 'Test', minPoints: 0 }] });
  engine.onEvent({ type: 'gift', user: leader(), diamonds: 120 });
  check(engine);
  check(engine, 201);
  check(makeLoyaltyEngine(JSON.parse(JSON.stringify(engine.serialize()))));
  engine.resetViewers();
  check(engine);
  engine.onEvent({ type: 'comment', user: 'New', text: '!points' });
  check(engine);
});

test('equal scores use raw fractional points, diamonds, local names and stable insertion order', () => {
  const engine = makeLoyaltyEngine({ viewers: [
    { user: 'e\u0301', points: 10 },
    { user: 'é', points: 11 },
    { user: 'a', points: 11 },
  ] });
  check(engine);
  engine.adjustPoints('e\u0301', 1);
  check(engine);
  engine.onEvent({ user: 'é', type: 'like', count: 1 });
  check(engine);
  engine.setConfig({ pointsPerDiamond: 0 });
  engine.onEvent({ user: 'e\u0301', type: 'gift', diamonds: 2 });
  check(engine);
  const result = engine.topViewers();
  result[0].points = -100;
  check(engine);
});

test('boundary swaps, equal names, zero-point gifts, and demotions restore the correct cutoffs', () => {
  for (const cutoff of [50, 100]) {
    const viewers = Array.from({ length: cutoff - 1 }, (_, i) => ({ user: 'v' + i, points: 1000 }));
    // These names compare equal under localeCompare but are different Map keys.
    viewers.push({ user: 'é', points: 299 }, { user: 'e\u0301', points: 300 });
    const engine = makeLoyaltyEngine({ viewers, config: { pointsPerDiamond: 0 } });
    function checkBoundary() {
      for (const n of [cutoff - 1, cutoff, cutoff + 1, 100, 1]) check(engine, n);
    }
    checkBoundary();
    engine.adjustPoints('é', 1);
    checkBoundary();
    engine.onEvent({ type: 'gift', user: 'e\u0301', diamonds: 1 });
    checkBoundary();
    engine.adjustPoints('visitor', 999.1);
    checkBoundary();
    engine.onEvent({ type: 'like', user: 'VISITOR', count: 10 });
    checkBoundary();
    engine.adjustPoints('visitor', -2000);
    checkBoundary();
    assert.ok(engine.redeem('e\u0301', 'hydrate').ok);
    checkBoundary();
  }
});

test('many changes between reads retain full-sort order at and around capacity', () => {
  const engine = makeLoyaltyEngine();
  for (const size of [99, 100, 101, 1000]) {
    engine.resetViewers();
    check(engine);
    for (let i = 0; i < size; i++) engine.adjustPoints('user' + i, i);
    check(engine);
    for (let i = 0; i < size; i++) {
      const user = 'USER' + i;
      engine.onEvent({ type: 'like', user, count: 10 * (size - i) });
      engine.onEvent({ type: 'gift', user, diamonds: i % 3 });
      engine.onEvent({ type: 'comment', user, text: '!points', platform: 'kick' });
    }
    for (const n of [0, 1, 50, 100, 101, Infinity]) check(engine, n);
    engine.setConfig({ enabled: false });
    engine.onEvent({ type: 'subscribe', user: 'IGNORED' });
    assert.equal(engine.snapshot().totalViewers, size);
    engine.setConfig({ enabled: true });
    engine.adjustPoints('user0', -1);
    check(engine);
  }
});
