// SHOWDECK v0.10.0 Quick Wins tests:
//   - TikTok live viewers, PK battles & coin drop normalizers
//   - Chat auto-highlights, search filter & stream duration formatter
//   - State store highlights persistence
//   - 1-click Settings Backup & Restore serializer/validator

import test from 'node:test';
import assert from 'node:assert/strict';
import { normRoomUser, normEnvelope, normBattle } from '../src/normalize.js';
import { makeStateStore, sanitizeHighlights } from '../src/state.js';
import {
  classifyHighlight,
  matchesChatSearch,
  formatStreamDuration,
} from '../../ui/js/core/highlights-core.js';
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  buildBackupPayload,
  parseBackupPayload,
} from '../../ui/js/core/backup-core.js';

test('normRoomUser parses viewerCount defensively', () => {
  const a = normRoomUser({ viewerCount: 342 });
  assert.equal(a.type, 'viewers');
  assert.equal(a.count, 342);

  const b = normRoomUser({ viewer_count: '89' });
  assert.equal(b.count, 89);

  const c = normRoomUser({});
  assert.equal(c.count, 0);
});

test('normEnvelope extracts coin drop sender, coins and people', () => {
  const ev = normEnvelope({
    envelopeInfo: { sendUserName: 'generous_fan', coins: 50, peopleCount: 10 },
  });
  assert.equal(ev.type, 'envelope');
  assert.equal(ev.user, 'generous_fan');
  assert.equal(ev.coins, 50);
  assert.equal(ev.people, 10);
});

test('normBattle normalizes LINK_MIC_BATTLE start, LINK_MIC_ARMIES scores, and end', () => {
  const start = normBattle({
    battleUsers: [
      { hostUserId: '101', battleGroup: { user: { nickname: 'Alice' } }, points: 0 },
      { hostUserId: '202', battleGroup: { user: { nickname: 'Bob' } }, points: 0 },
    ],
  }, 'start');
  assert.equal(start.type, 'battle');
  assert.equal(start.active, true);
  assert.equal(start.status, 'start');
  assert.equal(start.competitors.length, 2);
  assert.equal(start.competitors[0].name, 'Alice');

  const armies = normBattle({
    battleItems: [
      { hostUserId: '101', battleGroups: [{ points: 420 }, { points: 80 }] },
      { hostUserId: '202', battleGroups: [{ points: 310 }] },
    ],
  }, 'update');
  assert.equal(armies.active, true);
  assert.equal(armies.competitors[0].score, 500);
  assert.equal(armies.competitors[1].score, 310);

  const ended = normBattle({ action: 5 }, 'update');
  assert.equal(ended.active, false);
  assert.equal(ended.status, 'end');
});

test('formatStreamDuration formats elapsed HH:MM:SS cleanly', () => {
  const now = 1_700_000_000_000;
  assert.equal(formatStreamDuration(null, now), null);
  assert.equal(formatStreamDuration(now - 5_000, now), '00:00:05');
  assert.equal(formatStreamDuration(now - 3_665_000, now), '01:01:05');
});

test('classifyHighlight flags questions, keywords/brand mentions, big gifts & envelopes', () => {
  const cfg = { enabled: true, questions: true, keywords: ['mic', 'giveaway'], bigGiftDiamonds: 100 };

  const q = classifyHighlight({ type: 'comment', user: 'u1', text: 'What camera is that?' }, cfg, 'StuLive');
  assert.equal(q.highlighted, true);
  assert.deepEqual(q.reasons, ['question']);

  // Bare "?" or "!cmd?" should not trigger question highlight
  assert.equal(classifyHighlight({ type: 'comment', text: '?' }, cfg).highlighted, false);
  assert.equal(classifyHighlight({ type: 'comment', text: '!vote 1?' }, cfg).highlighted, false);

  // Brand name mention
  const mention = classifyHighlight({ type: 'comment', text: 'Hey stulive love the stream!' }, cfg, 'StuLive');
  assert.equal(mention.highlighted, true);
  assert.ok(mention.reasons.includes('keyword'));
  assert.equal(mention.matchedKeyword, 'StuLive');

  // Custom keyword + question together
  const both = classifyHighlight({ type: 'comment', text: 'Which mic do you use?' }, cfg, 'StuLive');
  assert.ok(both.reasons.includes('question'));
  assert.ok(both.reasons.includes('keyword'));

  // Big gift vs small gift
  assert.equal(classifyHighlight({ type: 'gift', gift: 'rose', diamonds: 5 }, cfg).highlighted, false);
  const big = classifyHighlight({ type: 'gift', gift: 'galaxy', diamonds: 1000 }, cfg);
  assert.equal(big.highlighted, true);
  assert.deepEqual(big.reasons, ['big-gift']);

  // Envelope
  const env = classifyHighlight({ type: 'envelope', coins: 50 }, cfg);
  assert.equal(env.highlighted, true);
  assert.deepEqual(env.reasons, ['envelope']);

  // Disabled
  assert.equal(classifyHighlight({ type: 'comment', text: 'Hello?' }, { ...cfg, enabled: false }).highlighted, false);
});

test('matchesChatSearch filters by user, message text, gift, or platform', () => {
  const ev = { type: 'comment', platform: 'twitch', user: 'NeonFox', text: 'Loving the new lighting!' };
  assert.equal(matchesChatSearch(ev, ''), true);
  assert.equal(matchesChatSearch(ev, 'neon'), true);
  assert.equal(matchesChatSearch(ev, 'LIGHTING'), true);
  assert.equal(matchesChatSearch(ev, 'twitch'), true);
  assert.equal(matchesChatSearch(ev, 'kick'), false);
});

test('state store sanitizes and patches highlights config', () => {
  const clean = sanitizeHighlights({ questions: false, keywords: ['  VIP ', '', 'collab'], bigGiftDiamonds: 250 });
  assert.equal(clean.questions, false);
  assert.deepEqual(clean.keywords, ['VIP', 'collab']);
  assert.equal(clean.bigGiftDiamonds, 250);

  const store = makeStateStore();
  const next = store.patch({ highlights: { keywords: ['shoutout'], bigGiftDiamonds: 500 } });
  assert.deepEqual(next.highlights.keywords, ['shoutout']);
  assert.equal(next.highlights.bigGiftDiamonds, 500);
});

test('backup-core round-trips settings, rules, loyalty & UI prefs and rejects bad input', () => {
  const payload = buildBackupPayload({
    appVersion: '0.10.0',
    brand: { name: 'Studio Alpha', accent: '#38bdf8' },
    goals: { diamonds: 8000, followers: 100, likes: 25000 },
    moderation: { blockedUsers: ['troll1'], blockedWords: ['spam'], blockLinks: true, featuredAutoHideSec: 15 },
    highlights: { enabled: true, questions: true, keywords: ['alpha'], bigGiftDiamonds: 200 },
    rules: [{ id: 'r1', enabled: true, when: { type: 'gift', gte: 10 }, then: [{ do: 'sound', id: 'airhorn' }], cooldown: 5 }],
    loyaltyConfig: { enabled: true, pointsPerComment: 5 },
    theme: 'light',
    monitorPrefs: { fontSize: 26, compact: true },
  });

  // tests27: pin exact independent format & schema values rather than comparing against exports
  assert.equal(payload.format, 'showdeck-backup');
  assert.equal(payload.schemaVersion, 1);

  const parsed = parseBackupPayload(JSON.stringify(payload));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.summary.hasBrand, true);
  assert.equal(parsed.summary.hasGoals, true);
  assert.equal(parsed.summary.hasHighlights, true);
  assert.equal(parsed.summary.hasLoyalty, true);
  assert.equal(parsed.summary.rulesCount, 1);
  assert.equal(parsed.summary.theme, 'light');
  assert.equal(parsed.backup.statePatch.goal.target, 8000);
  assert.equal(parsed.backup.ui.monitorPrefs.compact, true);

  // Independent valid fixture varying ONLY format / schemaVersion / rules rows
  const validFixture = {
    format: 'showdeck-backup',
    schemaVersion: 1,
    settings: { goals: { diamonds: 1000, followers: 10, likes: 500 } },
    rules: [],
  };
  assert.equal(parseBackupPayload(JSON.stringify(validFixture)).ok, true);
  assert.equal(parseBackupPayload(JSON.stringify({ ...validFixture, format: 'other-backup' })).ok, false);
  assert.equal(parseBackupPayload(JSON.stringify({ settings: validFixture.settings, rules: [] })).ok, false);
  assert.equal(parseBackupPayload(JSON.stringify({ ...validFixture, rules: [{ test: 1 }] })).ok, false);
  assert.equal(parseBackupPayload(JSON.stringify({ rules: [{ test: 1 }] })).ok, false);
  assert.equal(parseBackupPayload('not json').ok, false);
  assert.equal(parseBackupPayload('{}').ok, false);
});

test('core29: backup-core preserves explicit zero timer remainingSec and rates', () => {
  const payload = buildBackupPayload({
    timer: { remainingSec: 0, label: 'ZERO', secPerFollow: 0, secPerSub: 0, secPerDiamond: 0 },
  });
  assert.equal(payload.settings.timer.remainingSec, 0);
  assert.equal(payload.settings.timer.secPerFollow, 0);
  assert.equal(payload.settings.timer.secPerSub, 0);
  assert.equal(payload.settings.timer.secPerDiamond, 0);
  const parsed = parseBackupPayload(JSON.stringify(payload));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.backup.statePatch.timer.remainingSec, 0);
  assert.equal(parsed.backup.statePatch.timer.secPerFollow, 0);
  assert.equal(parsed.backup.statePatch.timer.secPerSub, 0);
  assert.equal(parsed.backup.statePatch.timer.secPerDiamond, 0);
});
