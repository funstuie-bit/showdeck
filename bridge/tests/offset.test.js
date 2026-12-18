// BACKSTAGE — offset.test.js (Phase 5, task 5.3).
//
// Proves the alignment math that maps session-log wall-clock events onto a
// recording's timeline, plus the auto-mark scorer that turns an aligned log
// into ranked moments. The worked example in the clips-core.js doc comment
// is asserted here verbatim.
//
// The module under test is ../../ui/js/core/clips-core.js (pure, no DOM).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  formatTC,
  parseTC,
  parseSession,
  videoTimeOf,
  computeOffset,
  scoreMoments,
} from '../../ui/js/core/clips-core.js';

// ---- timecode formatting -------------------------------------------------

test('formatTC renders HH:MM:SS.mmm and clamps negatives to zero', () => {
  assert.equal(formatTC(0), '00:00:00.000');
  assert.equal(formatTC(42.5), '00:00:42.500');
  assert.equal(formatTC(92.5), '00:01:32.500');
  assert.equal(formatTC(3661.2345), '01:01:01.235'); // ms rounds to nearest
  assert.equal(formatTC(-5), '00:00:00.000');
});

test('parseTC accepts seconds, MM:SS and HH:MM:SS.mmm; rejects junk', () => {
  assert.equal(parseTC('42.5'), 42.5);
  assert.equal(parseTC('01:05'), 65);
  assert.equal(parseTC('00:01:02.250'), 62.25);
  assert.equal(parseTC('1:2:3.5'), 3723.5);
  assert.equal(parseTC('  00:00:08.000  '), 8); // trimmed
  assert.equal(parseTC(''), null);
  assert.equal(parseTC('soon'), null);
  assert.equal(parseTC('1:2:3:4'), null);
  assert.equal(parseTC('1.2:30'), null); // fraction only allowed on the tail
});

// ---- session log parsing -------------------------------------------------

test('parseSession skips blank and bad lines, keeps valid events in order', () => {
  const text = [
    '{"ts":1000000,"type":"system","text":"session start"}',
    '',
    'this line is not json',
    '{"ts":1010000,"type":"comment","user":"u1","text":"hi"}',
    '{"type":"comment","text":"no ts"}',
    '{"ts":"1060000","type":"gift"}',
    '[1, 2, 3]',
    '{"ts":1060000,"type":"gift","user":"u2","gift":"rose","diamonds":1,"count":1}',
    '   ',
    '{"ts":1060001,"type":""}',
  ].join('\n');

  const events = parseSession(text);
  assert.equal(events.length, 3);
  assert.deepEqual(events.map((e) => e.type), ['system', 'comment', 'gift']);
  assert.equal(events[1].ts, 1010000);
  assert.equal(events[2].gift, 'rose');
});

// ---- alignment math: the worked example ------------------------------------

// In-test session fixture: base ts 1000000, events at 0s / 10s / 60s wall.
const BASE_TS = 1000000;
const EVENT_0S = { ts: 1000000, type: 'system', text: 'session start' };
const EVENT_10S = { ts: 1010000, type: 'system', text: 'flash' };
const EVENT_60S = { ts: 1060000, type: 'gift', user: 'u', gift: 'rose', diamonds: 1, count: 1 };

test('flash event at +10s seen at video 42.5 maps the +60s event to 92.5', () => {
  // the flash logged at ts 1010000 (+10s wall) is VISIBLE at video second 42.5
  const offset = computeOffset(1010000, BASE_TS, 42.5);
  assert.equal(offset, -32.5);

  // so the event +60s into the session lands at video second 92.5
  assert.equal(videoTimeOf(EVENT_60S, BASE_TS, offset), 92.5);
  assert.equal(formatTC(videoTimeOf(EVENT_60S, BASE_TS, offset)), '00:01:32.500');

  // and the flash itself maps back onto its own video time through the offset
  assert.equal(videoTimeOf(EVENT_10S, BASE_TS, offset), 42.5);
  assert.equal(videoTimeOf(EVENT_0S, BASE_TS, offset), 32.5);
});

test('a second alignment pair yields the same offset and both pairs map through it', () => {
  // pair 1: flash at +10s visible at 42.5
  const o1 = computeOffset(1010000, BASE_TS, 42.5);
  // pair 2: the +60s event visible at 92.5 (checked independently by hand:
  // (1060000 - 1000000)/1000 - 92.5 = 60 - 92.5 = -32.5)
  const o2 = computeOffset(1060000, BASE_TS, 92.5);
  assert.equal(o1, o2);

  // Invariant: one shared offset maps BOTH pairs onto their video times.
  assert.equal(videoTimeOf(EVENT_10S, BASE_TS, o1), 42.5);
  assert.equal(videoTimeOf(EVENT_60S, BASE_TS, o1), 92.5);
  assert.equal(videoTimeOf(EVENT_10S, BASE_TS, o2), 42.5);
  assert.equal(videoTimeOf(EVENT_60S, BASE_TS, o2), 92.5);

  // And a mismatched pair (what a mistyped timecode looks like) disagrees,
  // which is exactly how the UI knows to refuse alignment.
  assert.notEqual(computeOffset(1010000, BASE_TS, 43.5), o1);
});

// ---- moment scoring -------------------------------------------------------

// A session with a calm comment floor, one lone rose, and a lion gift that
// lands inside a sharp comment spike. Deterministic fixture: comments every
// 6s across 0..600s (rate 5/30 = 0.167/s), a rose at t=100, then a 25-comment
// burst at t=400..402 and the lion at t=402.5.
function lionSession() {
  const base = 1_000_000;
  const events = [];
  for (let t = 0; t <= 600; t += 6) {
    events.push({ ts: base + t * 1000, type: 'comment', user: 'chatter', text: 'steady' });
  }
  events.push({ ts: base + 100_000, type: 'gift', user: 'quietfan', gift: 'rose', diamonds: 1, count: 1 });
  for (let i = 0; i < 25; i++) {
    events.push({
      ts: base + (400 + (i % 3)) * 1000,
      type: 'comment',
      user: 'spiker' + i,
      text: 'LETS GOOO',
    });
  }
  events.push({
    ts: base + 402_500,
    type: 'gift',
    user: 'bigfan',
    gift: 'lion',
    diamonds: 29999,
    count: 1,
  });
  return events;
}

test('a lion gift with a comment spike outranks a lone rose', () => {
  const moments = scoreMoments(lionSession(), { baseTs: 1_000_000 });

  // exactly two scoreable windows: the rose window and the lion window
  // (steady comment floor scores nothing on its own)
  assert.equal(moments.length, 2);

  const lion = moments[0];
  const rose = moments[1];
  assert.ok(lion.score > rose.score, 'lion must outrank the rose');

  // the lion moment is the greedy window [396, 426]: the steady comment at
  // t=396 opens it, the burst, the lion and the steady comments through
  // t=426 fall inside, the next steady comment at t=432 opens the next one
  assert.equal(lion.startSec, 396);
  assert.equal(lion.endSec, 426);
  assert.equal(lion.top, 'gift lion x1 (29999 diamonds) from bigfan');

  // diamonds alone would give 299990; the comment spike's z bonus (z over
  // 2.5) pushes it higher
  assert.ok(lion.score > 299990, 'expected the z bonus on top of the diamonds');

  // the lone rose: 1 diamond x 10 = 10, its own window [72, 102]
  assert.equal(rose.startSec, 72);
  assert.equal(rose.endSec, 102);
  assert.equal(rose.top, 'gift rose x1 (1 diamonds) from quietfan');
  assert.ok(Math.abs(rose.score - 10) < 1e-9, 'no z bonus reaches the calm rose');
});

test('a comment spike with no gift at all still earns moments', () => {
  const base = 1_000_000;
  const events = [];
  for (let t = 0; t <= 600; t += 6) {
    events.push({ ts: base + t * 1000, type: 'comment', user: 'c', text: 'steady' });
  }
  for (let i = 0; i < 25; i++) {
    events.push({ ts: base + (300 + (i % 3)) * 1000, type: 'comment', user: 's' + i, text: 'W' });
  }
  const moments = scoreMoments(events, { baseTs: base, topN: 8 });

  // Two windows score: the burst window [288, 318] (steady comment at t=288
  // opens it, the burst lands inside) and its afterglow [324, 354] — the
  // steady comments just after the burst still carry the burst in their
  // trailing 30s rate. Both rank on the z x 5 bonus alone; the burst window
  // is stronger and comes first.
  assert.equal(moments.length, 2);
  assert.ok(moments[0].score > moments[1].score, 'burst window outranks the afterglow');
  assert.equal(moments[0].startSec, 288);
  assert.equal(moments[0].endSec, 318);
  assert.equal(moments[1].startSec, 324);
  assert.equal(moments[1].endSec, 354);
  for (const m of moments) {
    assert.ok(m.score > 0, 'z x 5 bonus alone must score the window');
    assert.ok(m.top.startsWith('comment spike'), m.top);
  }
});

test('a calm, steady session yields no moments at all', () => {
  const base = 1_000_000;
  const events = [];
  for (let t = 0; t <= 300; t += 5) {
    events.push({ ts: base + t * 1000, type: 'comment', user: 'c', text: 'hi' });
  }
  assert.deepEqual(scoreMoments(events, { baseTs: base }), []);
});

test('topN caps the list, best score first', () => {
  const base = 1_000_000;
  const events = [
    { ts: base, type: 'gift', user: 'a', gift: 'galaxy', diamonds: 40, count: 1 },
    { ts: base + 100_000, type: 'gift', user: 'b', gift: 'crown', diamonds: 30, count: 1 },
    { ts: base + 200_000, type: 'gift', user: 'c', gift: 'hat', diamonds: 20, count: 1 },
    { ts: base + 300_000, type: 'gift', user: 'd', gift: 'rose', diamonds: 10, count: 1 },
  ];
  const moments = scoreMoments(events, { baseTs: base, topN: 2 });
  assert.equal(moments.length, 2);
  assert.deepEqual(moments.map((m) => m.score), [400, 300]);
  assert.deepEqual(moments.map((m) => m.startSec), [0, 100]);
});

test('returned windows never overlap, whatever the ranking', () => {
  for (const moments of [
    scoreMoments(lionSession(), { baseTs: 1_000_000 }),
    scoreMoments(lionSession(), { baseTs: 1_000_000, topN: 1 }),
  ]) {
    for (let i = 0; i < moments.length; i++) {
      for (let j = i + 1; j < moments.length; j++) {
        const [a, b] = moments[i].startSec <= moments[j].startSec
          ? [moments[i], moments[j]]
          : [moments[j], moments[i]];
        assert.ok(a.endSec <= b.startSec, `windows overlap: ${a.startSec}-${a.endSec} vs ${b.startSec}-${b.endSec}`);
      }
    }
  }
});

test('offsetSec shifts moment windows onto the recording timeline', () => {
  // aligned so that session t=0 sits at video second 5: every window moves
  // back by the offset through videoTimeOf's minus sign
  const moments = scoreMoments(lionSession(), { baseTs: 1_000_000, offsetSec: 5 });
  assert.equal(moments[0].startSec, 396 - 5);
  assert.equal(moments[0].endSec, 426 - 5);
});
