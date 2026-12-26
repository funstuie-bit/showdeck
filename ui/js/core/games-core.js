// SHOWDECK — mini-game scoring engines (Phase D, task D1).
//
// Two pure games on top of the bridge event schema:
// - makeLikeRace: likes race a shared goal bar; milestone fractions fire
//   once per cycle; crossing the goal completes the race and arms a lazy
//   auto-reset resetDelayMs later.
// - makeGiftDrop: gifts become drop-chip animation payloads (bounded FIFO,
//   oldest out when full — the live event always wins) plus a per-user
//   coin leaderboard with stable ties.
//
// Pure module: no DOM, no timers, no fetch — time flows in through
// nowMs arguments so node --test drives it with a fake clock. nowMs may
// be omitted (defaults to Date.now()) but the tests always pass it.

/**
 * Like-race scoring.
 *
 * @param {object} [opts]
 * @param {number} [opts.goal=1000]          race target in likes
 * @param {number[]} [opts.milestones]       fractions of goal that fire,
 *        default [0.25, 0.5, 0.75, 1]
 * @param {number} [opts.resetDelayMs=4000] victory-lap length before the
 *        auto-reset zeroes the race
 * @returns {{onLike: (count: number, nowMs?: number) => (number|null),
 *            progress: (nowMs?: number) => number,
 *            reset: (nowMs?: number) => void,
 *            done: () => boolean}}
 */
export function makeLikeRace(opts = {}) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const goal =
    Number.isFinite(Number(o.goal)) && Number(o.goal) > 0 ? Number(o.goal) : 1000;
  const resetDelayMs =
    Number.isFinite(Number(o.resetDelayMs)) && Number(o.resetDelayMs) >= 0
      ? Number(o.resetDelayMs)
      : 4000;
  // Fractions of goal, ascending; junk entries drop out.
  const milestones = (Array.isArray(o.milestones) ? o.milestones : [0.25, 0.5, 0.75, 1])
    .map(Number)
    .filter((m) => Number.isFinite(m))
    .sort((a, b) => a - b);

  let total = 0;
  let armed = 0; // index of the first milestone not yet crossed this cycle
  let doneFlag = false;
  let completionTs = null;

  // The router has no unmount hook and the widget has no tick of its own,
  // so the reset is lazy: a LATER onLike or progress call performs it once
  // nowMs >= completionTs + resetDelayMs. done() is a plain flag read —
  // it never consults the clock, so fake-time tests stay deterministic.
  function performAutoReset(nowMs) {
    if (!doneFlag) return;
    if (nowMs >= completionTs + resetDelayMs) {
      total = 0;
      armed = 0;
      doneFlag = false;
      completionTs = null;
    }
  }

  /**
   * Add a like burst. Returns the first NEWLY crossed milestone fraction
   * since the last call, or null. A burst that crosses several milestones
   * consumes them all but reports only the first; each fires once per
   * cycle. Crossing the goal completes the race.
   * @param {number} count likes in this burst
   * @param {number} [nowMs=Date.now()]
   * @returns {number|null}
   */
  function onLike(count, nowMs) {
    const now = nowMs === undefined ? Date.now() : nowMs;
    performAutoReset(now);
    if (doneFlag) return null; // victory lap — likes resume after the reset
    total += Number(count) || 0;
    let first = null;
    while (armed < milestones.length && total >= milestones[armed] * goal) {
      if (first === null) first = milestones[armed];
      armed += 1;
    }
    if (total >= goal) {
      doneFlag = true;
      completionTs = now;
    }
    return first;
  }

  /**
   * Race progress, total/goal clamped to 0..1. Also performs the pending
   * auto-reset check.
   * @param {number} [nowMs=Date.now()]
   * @returns {number}
   */
  function progress(nowMs) {
    const now = nowMs === undefined ? Date.now() : nowMs;
    performAutoReset(now);
    return Math.min(1, Math.max(0, total / goal));
  }

  /**
   * Manual reset: zeroes totals and re-arms every milestone immediately,
   * whatever the clock says.
   * @param {number} [nowMs] accepted for signature parity, unused
   */
  function reset() {
    total = 0;
    armed = 0;
    doneFlag = false;
    completionTs = null;
  }

  /** True between completion and the (lazy) auto-reset. */
  function done() {
    return doneFlag;
  }

  return { onLike, progress, reset, done };
}

/**
 * Gift-drop scoring.
 *
 * @param {object} [opts]
 * @param {number} [opts.board=10]     leaderboard size used when top() is
 *                                     called without n
 * @param {number} [opts.dropQueue=12] pending animation-queue cap
 * @returns {{onGift: (ev: {user: string, gift: string,
 *                          diamonds: number, count: number}) =>
 *              {user: string, gift: string, coins: number},
 *            top: (n?: number) => Array<{user: string, coins: number}>,
 *            drops: () => Array<{user: string, gift: string, coins: number}>}}
 */
export function makeGiftDrop(opts = {}) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const board =
    Number.isFinite(Number(o.board)) && Number(o.board) > 0
      ? Math.floor(Number(o.board))
      : 10;
  const dropQueue =
    Number.isFinite(Number(o.dropQueue)) && Number(o.dropQueue) > 0
      ? Math.floor(Number(o.dropQueue))
      : 12;

  // Keep first-appearance order as a tiebreaker across score updates.
  const totals = new Map();
  const compare = (a, b) => b.coins - a.coins || a.order - b.order;
  const capacity = 60; // Largest board shown by the OBS widget.
  let leaders = null;
  let finite = true;
  const pending = []; // FIFO of drop payloads for the animation zone

  /**
   * Score one gift event. `coins` is the event's `diamonds` value directly:
   * the bridge normalizer (bridge/src/normalize.js normGift) already multiplies
   * the per-gift diamond value by the streak count, so multiplying by `count`
   * again here would double-credit. The per-user total is
   * credited even when the animation queue is full. The returned drop is
   * always queued: when the queue is at cap the OLDEST pending drop is
   * discarded — the live event always wins.
   * @param {{user?: string, gift?: string, diamonds?: number, count?: number}} ev
   * @returns {{user: string, gift: string, coins: number}}
   */
  function onGift(ev) {
    const e = ev && typeof ev === 'object' ? ev : {};
    const user = typeof e.user === 'string' && e.user !== '' ? e.user : 'unknown';
    const gift = typeof e.gift === 'string' && e.gift !== '' ? e.gift : 'gift';
    const coins = Number(e.diamonds) || 0; // diamonds is already the streak total
    let row = totals.get(user);
    if (!row) {
      row = { user, coins: 0, order: totals.size };
      totals.set(user, row);
    }
    row.coins = (row.coins || 0) + coins;
    if (!Number.isFinite(row.coins)) finite = false;

    // Only this viewer can move up. A correction can promote an unseen
    // replacement, so rebuild on the next read instead.
    if (coins < 0 || !finite) leaders = null;
    if (leaders) {
      const old = leaders.indexOf(row);
      if (old !== -1) leaders.splice(old, 1);
      const i = leaders.findIndex(other => compare(row, other) < 0);
      if (i !== -1) leaders.splice(i, 0, row);
      else if (leaders.length < capacity) leaders.push(row);
      if (leaders.length > capacity) leaders.pop();
    }
    const drop = { user, gift, coins };
    if (pending.length >= dropQueue) pending.shift();
    pending.push(drop);
    return drop;
  }

  /**
   * Leaderboard rows, coins descending, ties stable by first appearance,
   * capped at n (the board size when n is omitted).
   * @param {number} [n]
   * @returns {Array<{user: string, coins: number}>}
   */
  function top(n) {
    const size =
      n === undefined
        ? board
        : Number.isFinite(Number(n)) && Number(n) > 0
          ? Math.floor(Number(n))
          : board;
    let rows = leaders;
    if (!rows || size > capacity) {
      rows = Array.from(totals.values()).sort(compare);
      if (finite) leaders = rows.slice(0, capacity);
    }
    return rows.slice(0, size).map(({ user, coins }) => ({ user, coins }));
  }

  /**
   * Return the pending drop payloads and clear the queue — the widget
   * drains it on every gift event and on its interval tick.
   * @returns {Array<{user: string, gift: string, coins: number}>}
   */
  function drops() {
    const out = pending.slice();
    pending.length = 0;
    return out;
  }

  return { onGift, top, drops };
}
