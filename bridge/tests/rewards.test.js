import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  makeLoyaltyEngine,
  sanitizeLoyaltyConfig,
  MAX_REWARDS,
} from '../../ui/js/core/loyalty-core.js';
import { summarizeSessions } from '../../ui/js/core/analytics-core.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_DIR = path.resolve(__dirname, '../../ui/js');

describe('PR #28 audit/rewards — loyalty accrual, redemptions & analytics feedback', () => {
  it('core33: ten single likes at default 0.1 rate accrue exact 1 point and pass a 1-point redemption', () => {
    const engine = makeLoyaltyEngine({
      config: {
        rewards: [{ id: 'tiny', name: 'Tiny Reward', cost: 1, action: 'none' }],
      },
    });
    for (let i = 0; i < 10; i++) {
      engine.onEvent({ type: 'like', user: 'fan', count: 1 }, 1000 + i * 10);
    }
    const top = engine.topViewers(5);
    assert.equal(top[0].points, 1);

    const out = engine.redeem('fan', 'tiny', 2000);
    assert.equal(out.ok, true);
    assert.equal(out.viewer.points, 0);
  });

  it('tools32: sanitizeLoyaltyConfig deduplicates normalized IDs and caps rewards at 24', () => {
    const rawRewards = [
      { id: 'Dance!', name: 'First Dance', cost: 50, action: 'alert' },
      { id: 'dance', name: 'Duplicate Dance', cost: 999, action: 'alert' },
      ...Array.from({ length: 30 }, (_, i) => ({
        id: 'rew' + i,
        name: 'Reward ' + i,
        cost: 100,
        action: 'alert',
      })),
    ];
    const cfg = sanitizeLoyaltyConfig({ rewards: rawRewards });
    assert.equal(cfg.rewards.length, MAX_REWARDS);
    assert.equal(cfg.rewards[0].id, 'dance');
    assert.equal(cfg.rewards[0].name, 'First Dance');
    assert.equal(cfg.rewards.filter((r) => r.id === 'dance').length, 1);
  });

  it('core34: unsupported sound rewards are rejected without charging points; none rewards remain valid', () => {
    const engine = makeLoyaltyEngine({
      config: {
        rewards: [
          { id: 'horn', name: 'Airhorn', cost: 50, action: 'sound' },
          { id: 'logonly', name: 'Log Only', cost: 50, action: 'none' },
        ],
      },
    });
    engine.adjustPoints('alice', 100);
    const snap = engine.snapshot();
    assert.equal(snap.config.rewards.some((r) => r.id === 'horn'), false);
    assert.equal(snap.config.rewards.some((r) => r.id === 'logonly'), true);

    const bad = engine.redeem('alice', 'horn', 1000);
    assert.equal(bad.ok, false);
    assert.equal(engine.topViewers(1)[0].points, 100, 'points must not be deducted for unsupported sound reward');

    const ok = engine.redeem('alice', 'logonly', 2000);
    assert.equal(ok.ok, true);
    assert.equal(ok.redemption.action, 'none');
    assert.equal(ok.viewer.points, 50);
  });

  it('core40: gift-only session log produces empty topChatters instead of a zero-comment entry', () => {
    const res = summarizeSessions([
      {
        name: '2026-12-28-gift.jsonl',
        text: JSON.stringify({ type: 'gift', user: 'whale', gift: 'lion', diamonds: 500, ts: 1700000000000 }) + '\n',
      },
    ]);
    assert.equal(res.topGifters.length, 1);
    assert.equal(res.topGifters[0].user, 'whale');
    assert.deepEqual(res.topChatters, []);
  });

  it('tools30, tools31, tools32, tools01, tools02 verified in analytics.js and games.js', () => {
    const anSrc = fs.readFileSync(path.join(UI_DIR, 'tools/analytics.js'), 'utf8');
    const gamesSrc = fs.readFileSync(path.join(UI_DIR, 'tools/games.js'), 'utf8');

    assert.equal(/Lifetime stream history/i.test(anSrc), false);
    assert.match(anSrc, /latest 30 local session logs/i);
    assert.equal(/\bredeemViewerReward\b/.test(anSrc), false);
    assert.equal(/\binitSession\b/.test(anSrc), false);
    assert.equal(/\binitSession\b/.test(gamesSrc), false);
    assert.match(anSrc, /maximum of \$\{MAX_REWARDS\} rewards reached/);
    assert.match(anSrc, /already exists/);
    assert.match(anSrc, /could not update rate/);
    assert.match(anSrc, /could not add reward/);
    assert.match(anSrc, /could not remove reward/);
    assert.match(anSrc, /could not adjust points/);
    assert.match(anSrc, /reset failed/);
  });
});
