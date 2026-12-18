// BACKSTAGE — rule engine (gift-trigger actions, local), Phase 3.
//
// Pure module: no DOM, no localStorage, no fetch — importable from node
// tests (bridge/tests/rules.test.js) and from the browser alike. The UI
// layer (tools/live.js) owns persistence; the bridge never imports this.
//
// Rule shape (newRule() for defaults):
//   { id, enabled, when: {type, name?, gte?, command?}, then: [action...],
//     cooldown: <seconds>, lastFired: <ms epoch> }
// Event schema is the bridge's internal one:
//   { type, user, gift, diamonds, count, text, ts }
//   type one of gift like follow share subscribe comment system.
// Action shapes (the `do` discriminates):
//   sound: { do:'sound', id:'chime', gain?:1 }
//   tts:   { do:'tts', text:'thanks {user}!', rate?:1.1, voiceName?:'' }
//   alert: { do:'alert', text:'{user} sent {gift}!', seconds?:3 }
//   obs:   { do:'obs', scene:'Wheel Spin' }
//   goal:  { do:'goal', ... }   (executor logs only, for now)
//   keys:  { do:'keys', text }  (executor logs: keys disabled in this build)
// {user} / {gift} tokens inside .text / .scene are substituted on fire.

let seq = 0;

/**
 * A fresh rule: gift trigger, no conditions, no actions, 10s cooldown.
 * @returns {{id: string, enabled: boolean, when: {type: string},
 *            then: Array, cooldown: number, lastFired: number}}
 */
export function newRule() {
  seq += 1;
  return {
    id: 'r' + seq + '-' + Math.random().toString(36).slice(2, 8),
    enabled: true,
    when: { type: 'gift' },
    then: [],
    cooldown: 10,
    lastFired: 0,
  };
}

function isSet(value) {
  return value !== undefined && value !== null && value !== '';
}

/**
 * Does `rule.when` accept `event`?
 * - when.type must equal event.type.
 * - when.name (if set): must equal event.gift (gift-name triggers).
 * - when.gte (if set): must be <= the event's count (likes) or
 *   diamonds (gifts).
 * - when.command (if set): event.text must start with it (chat commands).
 * @param {{when: object}} rule
 * @param {object} event
 * @returns {boolean}
 */
export function match(rule, event) {
  if (!rule || !rule.when || !event) return false;
  const when = rule.when;
  if (when.type !== event.type) return false;
  if (isSet(when.name) && event.gift !== when.name) return false;
  if (isSet(when.gte)) {
    const actual = when.type === 'gift' ? Number(event.diamonds) || 0 : Number(event.count) || 0;
    if (Number(when.gte) > actual) return false;
  }
  if (isSet(when.command) && !String(event.text || '').startsWith(String(when.command))) {
    return false;
  }
  return true;
}

/**
 * Replace the {user} and {gift} tokens with the event's values.
 * @param {string} text
 * @param {object} event
 * @returns {string}
 */
export function substitute(text, event) {
  const user = event && event.user != null ? String(event.user) : '';
  const gift = event && event.gift != null ? String(event.gift) : '';
  return String(text).replaceAll('{user}', user).replaceAll('{gift}', gift);
}

function substituteAction(action, event) {
  const out = { ...action };
  // Only free-text fields carry tokens; selector fields (sound id,
  // voiceName) never do.
  if (typeof out.text === 'string') out.text = substitute(out.text, event);
  if (typeof out.scene === 'string') out.scene = substitute(out.scene, event);
  return out;
}

/**
 * Fire a (matching) rule at time `now` (ms epoch).
 * - Under cooldown (now - lastFired < cooldown seconds): { blocked:'cooldown' },
 *   lastFired untouched.
 * - Otherwise: sets lastFired = now and returns { actions } — the
 *   then-chain with {user}/{gift} substituted per action.
 * Does NOT check match() — applyRules() does that; call match() first when
 * driving this by hand.
 * @param {object} rule
 * @param {object} event
 * @param {number} now
 * @returns {{actions: Array}|{blocked: string}}
 */
export function apply(rule, event, now) {
  const cooldownMs = (Number(rule.cooldown) || 0) * 1000;
  if (cooldownMs > 0 && now - (rule.lastFired || 0) < cooldownMs) {
    return { blocked: 'cooldown' };
  }
  rule.lastFired = now;
  return { actions: (rule.then || []).map((a) => substituteAction(a, event)) };
}

/**
 * Run every enabled, matching rule against one event.
 * @param {Array<object>} rules
 * @param {object} event
 * @param {number} now ms epoch
 * @returns {Array<{rule: object, actions: Array<object>}>} fired rules only —
 *   disabled rules and cooldown-blocked rules are left out.
 */
export function applyRules(rules, event, now) {
  const fired = [];
  if (!Array.isArray(rules)) return fired;
  for (const rule of rules) {
    if (!rule || !rule.enabled) continue;
    if (!match(rule, event)) continue;
    const res = apply(rule, event, now);
    if (res.actions) fired.push({ rule, actions: res.actions });
  }
  return fired;
}
