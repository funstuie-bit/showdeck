// BACKSTAGE — bounded sound queue (Phase B).
//
// Pure module: no DOM, no timers, no WebAudio — node-testable. The
// browser shell (ui/js/live/sounds.js) owns the clock: it pushes clips
// as rule actions arrive and drains pop(Date.now()) on an interval,
// scheduling whatever pops. All time here is an opaque ms counter
// supplied by the caller, so tests drive it with a fake clock.
//
// Bounds (the spec): at most `cap` (30) waiting clips — a full queue
// drops the OLDEST waiter, never the newcomer — and every clip occupies
// the playing slot for at most `maxClipMs` (120000ms), so one long
// sample can never wedge the queue.
//
// Semantics choices (documented once, here):
// - push() returns undefined. An interrupt item is stored as the sole
//   waiting item and is returned by the NEXT pop — pop() is the only
//   way items leave the queue, so pop semantics stay consistent.
// - An interrupt flush is a deliberate clear, not a capacity loss, so
//   it does NOT increment stats.dropped (only cap-drops do).
// - mode is 'queue' or 'interrupt'; anything else is treated as
//   'queue' (the sounds.js default path never touches this module).
// - A missing/invalid durMs occupies the slot for 0ms (the queue never
//   guesses a duration it was not told).

/**
 * Make a bounded FIFO sound queue with one playing slot.
 * @param {object} [opts]
 * @param {number} [opts.cap=30]        max WAITING clips (drop-oldest when full)
 * @param {number} [opts.maxClipMs=120000] per-clip slot occupancy cap
 * @returns {{push: Function, pop: Function, stop: Function,
 *            size: Function, stats: Function}}
 */
export function makeSoundQueue({ cap = 30, maxClipMs = 120000 } = {}) {
  let waiting = [];   // FIFO of { id, gain, mode, durMs } — stored by reference
  let slot = null;     // { slotEnd } while a popped clip is sounding
  let dropped = 0;     // clips lost to the cap
  let played = 0;      // clips handed out by pop()

  function pushInterrupt(item) {
    slot = null;        // kill the playing clip's slot...
    waiting.length = 0; // ...and flush every waiter
    waiting.push(item); // the NEXT pop returns this item
  }

  function pushQueue(item) {
    if (waiting.length >= cap) {
      if (waiting.length > 0) waiting.shift(); // drop the OLDEST waiter
      dropped += 1;
      if (waiting.length >= cap) return; // cap <= 0: nothing ever fits
    }
    waiting.push(item);
  }

  /**
   * Enqueue a clip: { id, gain, mode, durMs } with mode 'queue' or
   * 'interrupt'. Returns undefined in both modes (pop() hands items out).
   * @param {object} item
   */
  function push(item) {
    if (item && item.mode === 'interrupt') pushInterrupt(item);
    else pushQueue(item);
  }

  /**
   * Hand out the next waiting clip, or null while the slot is busy.
   * A popped clip occupies the slot for min(durMs, maxClipMs) from this
   * call's nowMs; the slot frees automatically once nowMs >= slotEnd.
   * @param {number} nowMs caller-supplied clock (ms)
   * @returns {object|null}
   */
  function pop(nowMs) {
    if (slot && nowMs < slot.slotEnd) return null; // still sounding
    if (waiting.length === 0) return null;
    const item = waiting.shift();
    const dur = Number(item && item.durMs);
    const clipMs = Math.min(Number.isFinite(dur) && dur > 0 ? dur : 0, maxClipMs);
    slot = { slotEnd: nowMs + clipMs };
    played += 1;
    return item;
  }

  /** Clear the playing slot and the waiting list (counters survive). */
  function stop() {
    slot = null;
    waiting.length = 0;
  }

  /** @returns {number} WAITING clips only — the slot is never counted. */
  function size() {
    return waiting.length;
  }

  /** @returns {{dropped: number, played: number}} snapshot counters */
  function stats() {
    return { dropped, played };
  }

  return { push, pop, stop, size, stats };
}
