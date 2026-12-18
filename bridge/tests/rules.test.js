// Rule engine tests (Phase 3). The engine lives in the UI tree
// (ui/js/live/rules.js) but is pure — no DOM, no localStorage — so node
// imports it directly. Event shapes mirror bridge/src/mock.js output.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newRule, match, substitute, apply, applyRules } from '../../ui/js/live/rules.js';

const NOW = 1_700_000_000_000; // fixed epoch-style clock for cooldown math

function giftRule(when, then) {
  const rule = newRule();
  rule.when = { type: 'gift', ...when };
  rule.then = then || [];
  return rule;
}

test('newRule(): gift trigger, enabled, empty chain, 10s cooldown, never fired', () => {
  const rule = newRule();
  assert.equal(rule.enabled, true);
  assert.deepEqual(rule.when, { type: 'gift' });
  assert.deepEqual(rule.then, []);
  assert.equal(rule.cooldown, 10);
  assert.equal(rule.lastFired, 0);
  assert.ok(typeof rule.id === 'string' && rule.id !== '');
  assert.notEqual(newRule().id, newRule().id); // ids are unique
});

test('match: gift name matches event.gift', () => {
  const rule = giftRule({ name: 'lion' });
  assert.equal(match(rule, { type: 'gift', gift: 'lion', user: 'sam' }), true);
});

test('match: gift name mismatch does not fire', () => {
  const rule = giftRule({ name: 'lion' });
  assert.equal(match(rule, { type: 'gift', gift: 'rose', user: 'sam' }), false);
});

test('match: gte on gift diamonds (>= passes, < fails)', () => {
  const rule = giftRule({ gte: 100 });
  assert.equal(match(rule, { type: 'gift', gift: 'lion', diamonds: 29999, count: 1 }), true);
  assert.equal(match(rule, { type: 'gift', gift: 'rose', diamonds: 99, count: 1 }), false);
});

test('match: gte on like count (>= passes, < fails)', () => {
  const rule = giftRule({ type: 'like', gte: 10 });
  assert.equal(match(rule, { type: 'like', count: 15 }), true);
  assert.equal(match(rule, { type: 'like', count: 5 }), false);
});

test('match: comment command prefix matches', () => {
  const rule = giftRule({ type: 'comment', command: '!spin' });
  assert.equal(match(rule, { type: 'comment', text: '!spin the wheel' }), true);
});

test('match: comment without the command prefix does not fire', () => {
  const rule = giftRule({ type: 'comment', command: '!spin' });
  assert.equal(match(rule, { type: 'comment', text: 'nice stream!' }), false);
});

test('match: when.type must equal event.type', () => {
  const rule = giftRule({ name: 'lion' });
  assert.equal(match(rule, { type: 'follow', user: 'sam' }), false);
});

test('apply: cooldown blocks inside the window, allows after it', () => {
  const rule = giftRule({ name: 'lion' }, [{ do: 'sound', id: 'chime' }]);
  rule.lastFired = NOW;
  const blocked = apply(rule, { type: 'gift', gift: 'lion' }, NOW + 5000);
  assert.deepEqual(blocked, { blocked: 'cooldown' });
  assert.equal(rule.lastFired, NOW); // a block never refreshes the window

  const ok = apply(rule, { type: 'gift', gift: 'lion' }, NOW + 10001);
  assert.ok(Array.isArray(ok.actions)); // window elapsed -> fires again
  assert.equal(rule.lastFired, NOW + 10001);
});

test('substitute: {user} and {gift} tokens take the event values', () => {
  const out = substitute('thanks {user} for the {gift}!', {
    type: 'gift',
    user: 'sam',
    gift: 'lion',
  });
  assert.equal(out, 'thanks sam for the lion!');
});

test('applyRules: disabled rules are skipped, enabled matching ones fire', () => {
  const on = giftRule({ name: 'lion' }, [{ do: 'sound', id: 'pop' }]);
  const off = giftRule({ name: 'lion' }, [{ do: 'sound', id: 'airhorn' }]);
  off.enabled = false;
  const fired = applyRules([on, off], { type: 'gift', gift: 'lion', user: 'x' }, NOW);
  assert.equal(fired.length, 1);
  assert.equal(fired[0].rule, on);
  assert.equal(fired[0].actions[0].id, 'pop');
});

test('applyRules: every enabled matching rule fires (not just the first)', () => {
  const a = giftRule({ name: 'lion' }, [{ do: 'sound', id: 'chime' }]);
  const b = giftRule({ name: 'lion' }, [{ do: 'alert', text: 'x', seconds: 2 }]);
  const fired = applyRules([a, b], { type: 'gift', gift: 'lion' }, NOW);
  assert.equal(fired.length, 2);
});

test('apply: alert action passes through with substitution and seconds', () => {
  const rule = giftRule(
    { name: 'lion' },
    [{ do: 'alert', text: '{user} sent {gift}!', seconds: 3 }]
  );
  const { actions } = apply(rule, { type: 'gift', gift: 'lion', user: 'sam' }, NOW);
  assert.deepEqual(actions, [{ do: 'alert', text: 'sam sent lion!', seconds: 3 }]);
});

test('apply: obs action passes through with the scene intact', () => {
  const rule = giftRule({ name: 'lion' }, [{ do: 'obs', scene: 'Wheel Spin' }]);
  const { actions } = apply(rule, { type: 'gift', gift: 'lion', user: 'sam' }, NOW);
  assert.deepEqual(actions, [{ do: 'obs', scene: 'Wheel Spin' }]);
});

test('apply: sound action keeps an unknown playback field intact', () => {
  // Phase B: sound actions may carry playback:'queue'|'interrupt'. The
  // engine spreads unknown fields through substituteAction, so the field
  // must survive a fire untouched — this test locks that in.
  const rule = giftRule(
    { name: 'lion' },
    [{ do: 'sound', id: 'chime', gain: 1, playback: 'queue' }]
  );
  const { actions } = apply(rule, { type: 'gift', gift: 'lion', user: 'sam' }, NOW);
  assert.equal(actions[0].playback, 'queue');
  assert.deepEqual(actions, [{ do: 'sound', id: 'chime', gain: 1, playback: 'queue' }]);
});
