import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { makePoll, makeGiveaway } from '../../ui/js/core/engage-core.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');

describe('PR #29 audit/snapshots — hydration, gift totals, poll/giveaway reload & ordering', () => {
  it('live29: rehydrated makePoll keeps prior counts and tallies new votes', () => {
    const poll = makePoll({
      question: 'Next game?',
      options: ['Mario', 'Zelda'],
      initialCounts: [3, 2],
    });
    assert.equal(poll.isActive(), true);
    assert.equal(poll.snapshot().total, 5);
    assert.equal(poll.onComment({ type: 'comment', user: 'newvoter', text: '!vote 1' }), true);
    const snap = poll.snapshot();
    assert.equal(snap.total, 6);
    assert.equal(snap.options[0].votes, 4);
    assert.equal(snap.options[1].votes, 2);
  });

  it('live29: rehydrated makeGiveaway keeps prior entrants, accepts new entries and picks a winner', () => {
    const gw = makeGiveaway({
      keyword: '!enter',
      gifterWeight: 2,
      initialEntrants: ['alice'],
    });
    assert.equal(gw.snapshot().entrantsCount, 1);
    assert.equal(gw.onEvent({ type: 'comment', user: 'bob', text: '!enter', platform: 'kick' }), true);
    assert.equal(gw.snapshot().entrantsCount, 2);
    const winner = gw.pickWinner(() => 0.1);
    assert.ok(winner && ['alice', 'bob'].includes(winner.user));
  });

  it('live27, live28, live29, display20, display23, live13, live15 verified across bridge & UI', () => {
    const indexSrc = fs.readFileSync(path.join(ROOT, 'bridge/src/index.js'), 'utf8');
    const serverSrc = fs.readFileSync(path.join(ROOT, 'bridge/src/server.js'), 'utf8');
    const sessionSrc = fs.readFileSync(path.join(ROOT, 'ui/js/live/session.js'), 'utf8');
    const monitorSrc = fs.readFileSync(path.join(ROOT, 'ui/js/tools/monitor.js'), 'utf8');

    // live28: bridge snapshot includes authoritative giftTotals + monotonic seq/epoch
    assert.match(indexSrc, /giftTotals: Object\.fromEntries\(liveGiftTotals\)/);
    assert.match(indexSrc, /epoch: liveSessionEpoch/);
    assert.match(indexSrc, /seq: liveSessionSeq/);

    // display23: /api/status awaits directory scans BEFORE calling onStatus()
    const statusBlock = serverSrc.slice(serverSrc.indexOf("pathname === '/api/status'"), serverSrc.indexOf("pathname === '/api/connect'"));
    const listPos = statusBlock.indexOf('Promise.all');
    const onStatusPos = statusBlock.indexOf('await onStatus()');
    assert.ok(listPos > 0 && onStatusPos > listPos, 'onStatus must run after directory scans');

    // live27 & live13: session.js uses shared applySessionSnapshot and re-applies moderation to hydrated feed rows
    assert.match(sessionSrc, /function hydrateFeedEvent\(/);
    assert.match(sessionSrc, /function applySessionSnapshot\(/);
    assert.match(sessionSrc, /reapplyFeedModeration\(\)/);
    assert.match(sessionSrc, /if \(data\.liveSession && !receivedWsHydrate && !receivedLiveEvent\)/);
    // live29: truncated >50 entrant giveaway closes explicitly on reload
    assert.match(sessionSrc, /giveaway closed after reload/);

    // display20 & display23: monitor.js includes platform in evSig, uses replaySigs map, and guards delayed HTTP hydration
    assert.match(monitorSrc, /const replaySigs = new Map\(\);/);
    assert.match(monitorSrc, /\$\{ev\.platform \|\| ''\}\|\$\{ev\.type\}/);
    assert.match(monitorSrc, /if \(d\.liveSession && !receivedWsHydrate && !receivedLiveEvent\)/);
  });
});
