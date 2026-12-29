// Widget URL parameter tests (Phase C, task C1). The module lives in the
// UI tree (ui/js/core/widget-url.js) but is pure — no DOM, no fetch — so
// node imports it directly. The parser contract is totality: junk in,
// defaults out, never a throw.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWidgetUrl, buildWidgetUrl } from '../../ui/js/core/widget-url.js';

const DEFAULTS = { widgets: null, theme: 'dark', max: 20, game: null };

test('absent params return all defaults (all widgets, dark, 20, no game)', () => {
  assert.deepEqual(parseWidgetUrl('?foo=bar&other=1'), DEFAULTS); // unknown params ignored
  assert.deepEqual(parseWidgetUrl('?'), DEFAULTS);
});

test('empty string input returns defaults', () => {
  assert.deepEqual(parseWidgetUrl(''), DEFAULTS);
});

test('unknown widget names are dropped, known ones kept in order', () => {
  const out = parseWidgetUrl('?widgets=likes,bogus,goal,neon,gift');
  assert.deepEqual(out.widgets, ['likes', 'goal', 'gift']);
});

test('a widgets param with only unknown names becomes null (render all)', () => {
  assert.equal(parseWidgetUrl('?widgets=bogus,neon').widgets, null);
  assert.equal(parseWidgetUrl('?widgets=').widgets, null);
});

test('max clamps to 1..60: 999 → 60, 0 → 1, junk keeps the default', () => {
  assert.equal(parseWidgetUrl('?max=999').max, 60);
  assert.equal(parseWidgetUrl('?max=0').max, 1);
  assert.equal(parseWidgetUrl('?max=15').max, 15);
  assert.equal(parseWidgetUrl('?max=-5').max, 1);
  assert.equal(parseWidgetUrl('?max=abc').max, 20);
  assert.equal(parseWidgetUrl('?max=').max, 20);
});

test('theme: only light is accepted, anything else stays dark', () => {
  assert.equal(parseWidgetUrl('?theme=light').theme, 'light');
  assert.equal(parseWidgetUrl('?theme=neon').theme, 'dark');
  assert.equal(parseWidgetUrl('?theme=').theme, 'dark');
});

test('game: accepts likerace, giftdrop, wheel, or timer, else null', () => {
  assert.equal(parseWidgetUrl('?game=likerace').game, 'likerace');
  assert.equal(parseWidgetUrl('?game=giftdrop').game, 'giftdrop');
  assert.equal(parseWidgetUrl('?game=wheel').game, 'wheel');
  assert.equal(parseWidgetUrl('?game=timer').game, 'timer');
  assert.equal(parseWidgetUrl('?game=chess').game, null);
});

test('full example from the plan parses end to end', () => {
  assert.deepEqual(
    parseWidgetUrl('?widgets=likes,goal&theme=light&max=15&game=likerace'),
    { widgets: ['likes', 'goal'], theme: 'light', max: 15, game: 'likerace' }
  );
});

test('widget names are trimmed around commas', () => {
  assert.deepEqual(
    parseWidgetUrl('?widgets=likes, goal ,gift').widgets,
    ['likes', 'goal', 'gift']
  );
});

test('parse is total: junk input never throws', () => {
  assert.doesNotThrow(() => parseWidgetUrl(undefined));
  assert.doesNotThrow(() => parseWidgetUrl('?widgets=%zz&max=!!&theme='));
  // non-string / garbage input just means "no params"
  assert.deepEqual(parseWidgetUrl(null), DEFAULTS);
  assert.deepEqual(parseWidgetUrl(42), DEFAULTS);
  // percent garbage inside a widget list is just an unknown name → dropped
  assert.equal(parseWidgetUrl('?widgets=%zz').widgets, null);
});

test('buildWidgetUrl omits params equal to their defaults', () => {
  assert.equal(buildWidgetUrl('#/overlay-live', DEFAULTS), '#/overlay-live');
  assert.equal(buildWidgetUrl('#/overlay-live', {}), '#/overlay-live');
  assert.equal(buildWidgetUrl('#/overlay-live'), '#/overlay-live');
});

test('buildWidgetUrl round trip: parse → build reproduces the short link', () => {
  assert.equal(
    buildWidgetUrl('#/overlay-live', parseWidgetUrl('?widgets=gift,goal&max=5')),
    '#/overlay-live?widgets=gift,goal&max=5'
  );
});

test('game=likerace round trips through build', () => {
  assert.equal(
    buildWidgetUrl('#/overlay-live', parseWidgetUrl('?game=likerace')),
    '#/overlay-live?game=likerace'
  );
});

test('full param set round trips in canonical order', () => {
  assert.equal(
    buildWidgetUrl('#/overlay-live', parseWidgetUrl('?widgets=likes,goal&theme=light&max=15&game=likerace')),
    '#/overlay-live?widgets=likes,goal&theme=light&max=15&game=likerace'
  );
});

test('build drops unknown widget names and treats an empty list as all', () => {
  assert.equal(
    buildWidgetUrl('#/overlay-live', { widgets: ['likes', 'bogus'] }),
    '#/overlay-live?widgets=likes'
  );
  assert.equal(buildWidgetUrl('#/overlay-live', { widgets: [] }), '#/overlay-live');
});

test('build encodes light theme and clamps max like parse', () => {
  assert.equal(buildWidgetUrl('#/overlay-live', { theme: 'light' }), '#/overlay-live?theme=light');
  assert.equal(buildWidgetUrl('#/overlay-live', { theme: 'dark' }), '#/overlay-live');
  assert.equal(buildWidgetUrl('#/overlay-live', { max: 999 }), '#/overlay-live?max=60');
});
