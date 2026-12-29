// Regression tests for PR #21 (audit/tiktok):
//   - bridge32: LinkMicBattleBattleAction OPEN=4 starts battle, FINISH=5 / CUT_SHORT=6 ends it
//   - bridge33: v3 anchorsInfo wrappers & keyed armies map with hostscore
//   - bridge34: v3 WebcastLikeMessage uses count (not cumulative total)
//   - bridge35: v3 WebcastGiftMessage reads native gift.name & gift.diamondCount without enrichment
//   - bridge13: shared mergeBattleState preserves names across score-only armies updates

import test from 'node:test';
import assert from 'node:assert/strict';
import { normBattle, normGift, normLike } from '../src/normalize.js';
import { mergeBattleState } from '../../ui/js/core/highlights-core.js';

test('bridge32 & bridge33: v3 LINK_MIC_BATTLE OPEN=4/FINISH=5, anchorsInfo & keyed armies hostscore', () => {
  const opened = normBattle({
    action: 4, // LinkMicBattleBattleAction.OPEN
    anchorsInfo: [
      { key: '42', value: { user: { userId: '42', nickName: 'HostAlpha' } } },
      { key: '99', value: { user: { userId: '99', nickName: 'HostBeta' } } },
    ],
  }, 'start');

  assert.equal(opened.active, true);
  assert.equal(opened.status, 'start');
  assert.deepEqual(opened.competitors, [
    { id: '42', name: 'HostAlpha', score: 0 },
    { id: '99', name: 'HostBeta', score: 0 },
  ]);

  const armies = normBattle({
    armies: {
      '42': { anchorIdStr: '42', hostscore: '513', userArmies: [] },
      '99': { anchorIdStr: '99', hostscore: '240', userArmies: [] },
    },
  }, 'update');

  assert.equal(armies.active, true);
  assert.equal(armies.competitors[0].id, '42');
  assert.equal(armies.competitors[0].score, 513);

  const merged = mergeBattleState(opened, armies);
  assert.equal(merged.competitors[0].name, 'HostAlpha');
  assert.equal(merged.competitors[0].score, 513);
  assert.equal(merged.competitors[1].name, 'HostBeta');
  assert.equal(merged.competitors[1].score, 240);

  const finished = normBattle({ action: 5 }, 'start'); // LinkMicBattleBattleAction.FINISH
  assert.equal(finished.active, false);
  assert.equal(finished.status, 'end');
});

test('bridge34: v3 WebcastLikeMessage reads count and ignores cumulative total', () => {
  const ev = normLike({ user: { displayId: 'fan' }, count: 13, total: '1221' });
  assert.equal(ev.count, 13);
  const legacy = normLike({ user: { displayId: 'fan' }, likeCount: 7, totalLikeCount: 500 });
  assert.equal(legacy.count, 7);
  const cumulativeOnly = normLike({ user: { displayId: 'fan' }, totalLikeCount: 500 });
  assert.equal(cumulativeOnly.count, 1);
});

test('bridge35: v3 WebcastGiftMessage reads native gift.name and gift.diamondCount without enrichment', () => {
  const ev = normGift({
    user: { displayId: 'gifter' },
    giftId: '4',
    repeatCount: 2,
    gift: { name: 'Rose', diamondCount: 5 },
  });
  assert.equal(ev.gift, 'Rose');
  assert.equal(ev.count, 2);
  assert.equal(ev.diamonds, 10);
});
