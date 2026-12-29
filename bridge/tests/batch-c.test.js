import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import {
  normalizeYoutubeTarget,
  extractYoutubeBootstrap,
  parseYoutubeChatActions,
} from '../src/youtube.js';
import { makeLoyaltyEngine, rankForPoints } from '../../ui/js/core/loyalty-core.js';
import { makeLoyaltyStore } from '../src/loyalty.js';
import { summarizeSessions } from '../../ui/js/core/analytics-core.js';
import { ingestOriginAllowed, start, LOOPBACK_HOST } from '../src/server.js';

test('normalizeYoutubeTarget: resolves handles, video IDs, live URLs, and channel IDs', () => {
  assert.deepEqual(normalizeYoutubeTarget('@signalstudio'), {
    label: '@signalstudio',
    watchUrl: 'https://www.youtube.com/@signalstudio/live',
  });
  assert.deepEqual(normalizeYoutubeTarget('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), {
    label: 'dQw4w9WgXcQ',
    watchUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  });
  assert.deepEqual(normalizeYoutubeTarget('https://youtu.be/abcDEF12345'), {
    label: 'abcDEF12345',
    watchUrl: 'https://www.youtube.com/watch?v=abcDEF12345',
  });
  assert.deepEqual(normalizeYoutubeTarget('https://www.youtube.com/live/xyz98765432'), {
    label: 'xyz98765432',
    watchUrl: 'https://www.youtube.com/watch?v=xyz98765432',
  });
  assert.deepEqual(normalizeYoutubeTarget('UC1234567890abcdef123456'), {
    label: 'UC1234567890abcdef123456',
    watchUrl: 'https://www.youtube.com/channel/UC1234567890abcdef123456/live',
  });
  assert.equal(normalizeYoutubeTarget(''), null);
});

test('extractYoutubeBootstrap: pulls InnerTube key, version, and liveChat continuation', () => {
  const html = `
    <script>var ytcfg = {"INNERTUBE_API_KEY":"AIzaSyTestKey123","INNERTUBE_CLIENT_VERSION":"2.20261218.01.00"};</script>
    <script>var ytInitialData = {"liveChatRenderer":{"continuations":[{"reloadContinuationData":{"continuation":"0ofMyAOAARo8Q2hhdENvbnRpbnVhdGlvblRva2VuMTIzNDU2"}}]}};
  `;
  const boot = extractYoutubeBootstrap(html);
  assert.deepEqual(boot, {
    apiKey: 'AIzaSyTestKey123',
    clientVersion: '2.20261218.01.00',
    continuation: '0ofMyAOAARo8Q2hhdENvbnRpbnVhdGlvblRva2VuMTIzNDU2',
  });
  assert.equal(extractYoutubeBootstrap('<html>no live chat here</html>'), null);
});

test('parseYoutubeChatActions: parses text, Super Chat, Super Sticker, Membership, and next continuation', () => {
  const json = {
    continuationContents: {
      liveChatContinuation: {
        continuations: [
          { timedContinuationData: { continuation: 'NEXT_CONT_TOKEN_1234567890', timeoutMs: 3200 } },
        ],
        actions: [
          {
            addChatItemAction: {
              item: {
                liveChatTextMessageRenderer: {
                  authorName: { simpleText: 'YT_Viewer' },
                  message: { runs: [{ text: 'hello ' }, { emoji: { shortcuts: [':fire:'] } }] },
                },
              },
            },
          },
          {
            addChatItemAction: {
              item: {
                liveChatPaidMessageRenderer: {
                  authorName: { simpleText: 'BigSupporter' },
                  purchaseAmountText: { simpleText: '$5.00' },
                  message: { runs: [{ text: 'keep it up!' }] },
                },
              },
            },
          },
          {
            addChatItemAction: {
              item: {
                liveChatPaidStickerRenderer: {
                  authorName: { simpleText: 'StickerFan' },
                  purchaseAmountText: { simpleText: '$2.00' },
                },
              },
            },
          },
          {
            addChatItemAction: {
              item: {
                liveChatMembershipItemRenderer: {
                  authorName: { simpleText: 'NewMember' },
                },
              },
            },
          },
        ],
      },
    },
  };
  const out = parseYoutubeChatActions(json, 5000);
  assert.equal(out.nextContinuation, 'NEXT_CONT_TOKEN_1234567890');
  assert.equal(out.timeoutMs, 3200);
  assert.equal(out.events.length, 5);
  assert.deepEqual(out.events[0], { type: 'comment', platform: 'youtube', user: 'YT_Viewer', text: 'hello :fire:', ts: 5000 });
  assert.equal(out.events[1].type, 'gift');
  assert.equal(out.events[1].diamonds, 500);
  assert.equal(out.events[2].type, 'comment');
  assert.equal(out.events[3].type, 'gift');
  assert.equal(out.events[3].user, 'StickerFan');
  assert.equal(out.events[3].diamonds, 200);
  assert.equal(out.events[4].type, 'subscribe');
  assert.equal(out.events[4].user, 'NewMember');
});

test('makeLoyaltyEngine: awards points, enforces comment cooldown, ranks up, and processes !redeem', () => {
  const eng = makeLoyaltyEngine();
  assert.equal(rankForPoints(0).name, 'Newcomer');
  assert.equal(rankForPoints(150).name, 'Regular');

  // Comment earns 5 pts, immediate second comment within cooldown earns 0
  const r1 = eng.onEvent({ type: 'comment', platform: 'twitch', user: 'Alice', text: 'hi!' }, 10_000);
  assert.equal(r1.earned, 5);
  const r2 = eng.onEvent({ type: 'comment', platform: 'twitch', user: 'Alice', text: 'spam!' }, 12_000);
  assert.equal(r2.earned, 0);

  // Gift 60 diamonds -> +120 pts -> total 125 pts -> ranks up to Regular (100+)!
  const r3 = eng.onEvent({ type: 'gift', platform: 'tiktok', user: 'Alice', diamonds: 60 }, 20_000);
  assert.equal(r3.earned, 120);
  assert.equal(r3.rankUp.rank, 'Regular');

  // Redeem 'hydrate' (cost 100) via chat command
  const r4 = eng.onEvent({ type: 'comment', platform: 'tiktok', user: 'Alice', text: '!redeem hydrate' }, 25_000);
  assert.ok(r4.redemption);
  assert.equal(r4.redemption.rewardId, 'hydrate');
  assert.equal(eng.topViewers(5)[0].points, 25);

  // Insufficient points fails cleanly
  const fail = eng.redeem('Alice', 'spin');
  assert.equal(fail.ok, false);
});

test('makeLoyaltyStore: persists viewers and config across restarts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'showdeck-loy-'));
  const filePath = join(dir, 'showdeck-loyalty.json');
  try {
    const s1 = makeLoyaltyStore({ filePath });
    s1.setConfig({ pointsPerComment: 15 });
    s1.adjustPoints('Nova', 650, 'kick');
    s1.flush();

    const s2 = makeLoyaltyStore({ filePath });
    const snap = s2.snapshot();
    assert.equal(snap.config.pointsPerComment, 15);
    assert.equal(snap.totalViewers, 1);
    assert.equal(snap.topViewers[0].user, 'Nova');
    assert.equal(snap.topViewers[0].points, 650);
    assert.equal(snap.topViewers[0].rank, 'VIP');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('summarizeSessions: aggregates multi-session analytics, platform mix, peak/min & top gifters', () => {
  const t0 = Date.UTC(2026, 11, 18, 20, 0, 0);
  const s1 = [
    JSON.stringify({ type: 'gift', platform: 'tiktok', user: 'Whale', gift: 'Lion', diamonds: 1000, ts: t0 }),
    JSON.stringify({ type: 'comment', platform: 'twitch', user: 'Jay', text: 'yo!', ts: t0 + 5000 }),
    JSON.stringify({ type: 'follow', platform: 'tiktok', user: 'Kai', ts: t0 + 10000 }),
  ].join('\n');
  const s2 = [
    JSON.stringify({ type: 'gift', platform: 'youtube', user: 'Whale', gift: 'Super Chat', diamonds: 500, ts: t0 + 86400000 }),
    JSON.stringify({ type: 'like', platform: 'tiktok', user: 'Fan', count: 250, ts: t0 + 86405000 }),
  ].join('\n');

  const out = summarizeSessions([
    { name: '2026-12-18-stream1.jsonl', text: s1 },
    { name: '2026-12-19-stream2.jsonl', text: s2 },
  ]);
  assert.equal(out.totals.streams, 2);
  assert.equal(out.totals.diamonds, 1500);
  assert.equal(out.totals.likes, 250);
  assert.equal(out.totals.follows, 1);
  assert.equal(out.totals.uniqueUsers, 4);
  assert.equal(out.topGifters[0].user, 'Whale');
  assert.equal(out.topGifters[0].diamonds, 1500);
  assert.equal(out.platforms.tiktok, 3);
  assert.equal(out.platforms.twitch, 1);
  assert.equal(out.platforms.youtube, 1);
  assert.equal(out.totals.peakPerMin, 3);
});

test('ingestOriginAllowed: permits loopback & official extension header, blocks random sites', () => {
  assert.equal(ingestOriginAllowed({ headers: {} }), true);
  assert.equal(ingestOriginAllowed({ headers: { origin: 'http://127.0.0.1:7777' } }), true);
  assert.equal(ingestOriginAllowed({ headers: { origin: 'https://evil.example' } }), false);
  assert.equal(ingestOriginAllowed({ headers: { origin: 'chrome-extension://abcdefghijklmnop' } }), false);
  assert.equal(
    ingestOriginAllowed({ headers: { origin: 'chrome-extension://abcdefghijklmnop', 'x-requested-with': 'showdeck-ext' } }),
    true
  );
});

test('server integration: /api/analytics, /api/loyalty CRUD, and chrome-extension /api/ingest', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'showdeck-c-int-'));
  const sessionsDir = join(dir, 'sessions');
  mkdirSync(sessionsDir, { recursive: true });
  writeFileSync(
    join(sessionsDir, '2026-12-18-demo.jsonl'),
    JSON.stringify({ type: 'gift', platform: 'tiktok', user: 'Nova', gift: 'Galaxy', diamonds: 1000, ts: Date.now() }) + '\n'
  );
  const loyaltyStore = makeLoyaltyStore({ filePath: join(dir, 'loyalty.json') });
  const srv = await start({ uiDir: dir, port: 0, host: LOOPBACK_HOST, sessionsDir, loyaltyStore });
  const base = `http://127.0.0.1:${srv.server.address().port}`;

  try {
    // /api/analytics
    const an = await (await fetch(`${base}/api/analytics`)).json();
    assert.equal(an.totals.streams, 1);
    assert.equal(an.totals.diamonds, 1000);

    // /api/loyalty adjust + redeem
    const adj = await (await fetch(`${base}/api/loyalty/adjust`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'showdeck' },
      body: JSON.stringify({ user: 'Nova', delta: 300, platform: 'instagram' }),
    })).json();
    assert.equal(adj.viewer.points, 300);

    const red = await (await fetch(`${base}/api/loyalty/redeem`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'showdeck' },
      body: JSON.stringify({ user: 'Nova', reward: 'hydrate' }),
    })).json();
    assert.equal(red.ok, true);
    assert.equal(red.viewer.points, 200);

    // Chrome extension preflight + ingest
    const opt = await fetch(`${base}/api/ingest`, {
      method: 'OPTIONS',
      headers: { Origin: 'chrome-extension://abcdefghijklmnop' },
    });
    assert.equal(opt.status, 204);

    const extRes = await fetch(`${base}/api/ingest`, {
      method: 'POST',
      headers: {
        Origin: 'chrome-extension://abcdefghijklmnop',
        'X-Requested-With': 'showdeck-ext',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ platform: 'instagram', type: 'comment', user: 'ig_fan', text: 'hello from IG!' }),
    });
    assert.equal(extRes.status, 200);
    const extJson = await extRes.json();
    assert.equal(extJson.event.platform, 'instagram');

    // Private Producer Cue sync via /state
    const cueRes = await fetch(`${base}/state`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ producerCue: { text: 'Wrap up in 5 mins', level: 'urgent' } }),
    });
    assert.equal(cueRes.status, 200);
    const cueState = await cueRes.json();
    assert.equal(cueState.producerCue.text, 'Wrap up in 5 mins');
    assert.equal(cueState.producerCue.level, 'urgent');
  } finally {
    srv.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
