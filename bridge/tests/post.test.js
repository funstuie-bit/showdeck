// Post core tests: limit-table shape, count boundaries, whole-word flag
// matching, handles line, hashtag dedupe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PLATFORM_LIMITS,
  DEFAULT_FLAG_WORDS,
  countStatus,
  findFlags,
  buildHandlesLine,
  parseHashtags,
} from '../../ui/js/core/post-core.js';

test('PLATFORM_LIMITS covers the six platform fields with sane limits', () => {
  assert.deepEqual(
    PLATFORM_LIMITS.map(p => p.id),
    ['tiktok', 'instagram', 'youtube', 'youtube-desc', 'kick', 'x']
  );
  for (const p of PLATFORM_LIMITS) {
    assert.equal(typeof p.label, 'string');
    assert.ok(p.field === 'title' || p.field === 'caption');
    assert.ok(Number.isInteger(p.limit) && p.limit > 0);
  }
});

test('countStatus at the limit is ok with pct exactly 100', () => {
  assert.deepEqual(countStatus('x'.repeat(280), 280), { count: 280, ok: true, pct: 100 });
});

test('countStatus over the limit flags it and reports pct past 100', () => {
  assert.deepEqual(countStatus('x'.repeat(315), 280), { count: 315, ok: false, pct: 113 });
});

test('countStatus under the limit is ok with proportional pct', () => {
  assert.deepEqual(countStatus('hello', 280), { count: 5, ok: true, pct: 2 });
  assert.deepEqual(countStatus('', 2200), { count: 0, ok: true, pct: 0 });
});

test('findFlags matches whole words only: shot never inside screenshot', () => {
  const hits = findFlags('Nice shot! Check this screenshot and the SHOT list.', ['shot']);
  assert.deepEqual(hits, [
    { word: 'shot', index: 5 },
    { word: 'shot', index: 41 },
  ]);
});

test('findFlags is case-insensitive and skips plurals/compounds', () => {
  const text = 'GUN sale, gunslinger, kill the lights';
  assert.deepEqual(findFlags(text, DEFAULT_FLAG_WORDS), [
    { word: 'gun', index: 0 },
    { word: 'kill', index: 22 },
  ]);
});

test('findFlags returns nothing for clean text and tolerates punctuation', () => {
  assert.deepEqual(findFlags('totally fine stream today', DEFAULT_FLAG_WORDS), []);
  const hits = findFlags('"gun", (fight); dead!', ['gun', 'fight', 'dead']);
  assert.deepEqual(hits.map(h => h.word), ['gun', 'fight', 'dead']);
});

test('buildHandlesLine lists only non-empty handles, pipe-separated', () => {
  const brand = {
    handles: {
      kick: 'sam',
      twitch: '',
      youtube: '@stu_streams',
      tiktok: '   ',
      facebook: '',
      instagram: 'sam.ig',
    },
  };
  assert.equal(
    buildHandlesLine(brand),
    'kick: sam | youtube: @stu_streams | instagram: sam.ig'
  );
});

test('buildHandlesLine falls back when no handles are set', () => {
  assert.equal(buildHandlesLine({ handles: {} }), 'no handles set yet');
  assert.equal(buildHandlesLine({ handles: { kick: '  ' } }), 'no handles set yet');
  assert.equal(buildHandlesLine(null), 'no handles set yet');
});

test('parseHashtags dedupes case-insensitively, keeping first-seen casing', () => {
  const tags = parseHashtags(
    '#stream #Stream #stream tonight #Late_Night #late_night nothing #123go'
  );
  assert.deepEqual(tags, ['stream', 'Late_Night', '123go']);
});

test('parseHashtags returns an empty list without hashtags', () => {
  assert.deepEqual(parseHashtags('no tags here, just words'), []);
  assert.deepEqual(parseHashtags(''), []);
});
