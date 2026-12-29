// SHOWDECK — WebAudio sound bank (Phase 3; queued playback in Phase B).
//
// makeSounds() immediately synthesizes three fallbacks with
// OfflineAudioContext (no files, no network): chime, airhorn, pop — so
// rule actions work out of the box. Custom sounds land via load(id, url):
// fetch + decodeAudioData + cache, replacing the synth default for that
// id. Browsers start every AudioContext suspended until a user gesture,
// so unlock() resumes it and is wired to the FIRST document click (once).
// play() is an honest no-op — warn + false — when the id is not loaded or
// the context is still suspended.
//
// play(id, gain, { mode }) — Phase B playback modes, default unchanged:
// - no mode: schedule NOW, overlapping (exactly the pre-Phase-B behavior).
// - 'queue': append to the bounded queue (30 waiting, 2-min clips); a
//   lazily-created ~120ms interval drains popped clips into WebAudio.
// - 'interrupt': flush the playing slot AND the queue, then sound NOW.
// stop() is the panic button: queue cleared, drain interval stopped,
// every currently sounding source stopped.
//
// Browser-only module (never imported by node tests).

import { makeSoundQueue } from '../core/sound-queue.js';

export const SOUND_IDS = ['chime', 'airhorn', 'pop'];

export function makeSounds() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  const ctx = new Ctx();
  const cache = new Map(); // id -> AudioBuffer

  // -- synthesized fallbacks ------------------------------------------------

  // Render a short buffer offline: build(ctx-free graph) gets an
  // OfflineAudioContext and wires whatever it needs into .destination.
  function render(durSec, build) {
    const sampleRate = 44100;
    const offline = new OfflineAudioContext(1, Math.ceil(sampleRate * durSec), sampleRate);
    build(offline);
    return offline.startRendering();
  }

  // chime: sine sweep 880 -> 1760 with an exponential decay tail.
  function synthChime() {
    return render(1.0, (offline) => {
      const t0 = offline.currentTime;
      const osc = offline.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, t0);
      osc.frequency.exponentialRampToValueAtTime(1760, t0 + 0.85);
      const gain = offline.createGain();
      gain.gain.setValueAtTime(0.5, t0);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.95);
      osc.connect(gain).connect(offline.destination);
      osc.start(t0);
      osc.stop(t0 + 1.0);
    });
  }

  // airhorn: a stack of three sawtooths gated on/off three times.
  function synthAirhorn() {
    return render(1.05, (offline) => {
      const t0 = offline.currentTime;
      const master = offline.createGain();
      master.gain.setValueAtTime(0.0001, t0);
      for (let i = 0; i < 3; i++) {
        const gateAt = t0 + i * 0.35; // 0.28s on, 0.07s off, three times
        master.gain.setValueAtTime(0.35, gateAt);
        master.gain.setValueAtTime(0.0001, gateAt + 0.28);
      }
      for (const freq of [392, 466, 587]) {
        const osc = offline.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, t0);
        osc.connect(master);
        osc.start(t0);
        osc.stop(t0 + 1.05);
      }
      master.connect(offline.destination);
    });
  }

  // pop: a 60ms decaying noise burst plus a short sine blip under it.
  function synthPop() {
    return render(0.25, (offline) => {
      const t0 = offline.currentTime;
      const rate = 44100;
      const len = Math.ceil(rate * 0.06);
      const noise = offline.createBuffer(1, len, rate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const burst = offline.createBufferSource();
      burst.buffer = noise;
      const burstGain = offline.createGain();
      burstGain.gain.value = 0.5;
      burst.connect(burstGain).connect(offline.destination);
      burst.start(t0);

      const osc = offline.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(400, t0);
      osc.frequency.exponentialRampToValueAtTime(150, t0 + 0.12);
      const gain = offline.createGain();
      gain.gain.setValueAtTime(0.5, t0);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.22);
      osc.connect(gain).connect(offline.destination);
      osc.start(t0);
      osc.stop(t0 + 0.24);
    });
  }

  const synths = { chime: synthChime, airhorn: synthAirhorn, pop: synthPop };
  const synthBuffers = new Map(); // id -> built-in AudioBuffer fallback
  const loadGen = new Map(); // id -> monotonic counter to drop stale decodes
  for (const id of SOUND_IDS) {
    synths[id]()
      .then((buffer) => {
        synthBuffers.set(id, buffer);
        if (!customFiles.has(id) && !cache.has(id)) cache.set(id, buffer); // a load()ed file wins
      })
      .catch((err) => console.warn('[sounds] synth "' + id + '" failed:', err));
  }

  // -- queued playback (Phase B) ----------------------------------------------

  // Bounded FIFO: at most 30 waiting clips, 2-minute cap per clip. The
  // queue itself is pure (ui/js/core/sound-queue.js); this shell owns the
  // clock and does the actual WebAudio scheduling.
  const queue = makeSoundQueue();

  // Sources currently sounding. Immediate plays overlap, so this is a set
  // (stop() kills them all), cleaned as each source ends.
  const live = new Set();
  let queuedSource = null;

  function stopQueuedSource() {
    if (!queuedSource) return;
    const prev = queuedSource;
    queuedSource = null;
    live.delete(prev);
    try { prev.stop(); } catch { /* already ended */ }
  }

  // The drain: created lazily on the first queued play, cleared by stop()
  // and once the queue is fully drained (idle costs no timer).
  let drainTimer = null;

  function ensureDrain() {
    if (drainTimer) return;
    drainTimer = setInterval(() => {
      const item = queue.pop(Date.now());
      if (item) {
        schedule(item.id, item.gain, { trackQueued: true }); // same checks + warns as play()
      } else if (queue.size() === 0) {
        clearInterval(drainTimer); // nothing waiting, nothing sounding
        drainTimer = null;
      }
    }, 120);
  }

  // -- public API ------------------------------------------------------------

  /**
   * Fetch + decode a sound file into the bank (replaces the synth default
   * for that id).
   * @param {string} id
   * @param {string} url
   * @returns {Promise<AudioBuffer>}
   */
  async function load(id, url) {
    const gen = (loadGen.get(id) || 0) + 1;
    loadGen.set(id, gen);
    const res = await fetch(url);
    if (!res.ok) throw new Error('sounds.load("' + id + '"): HTTP ' + res.status);
    const bytes = await res.arrayBuffer();
    const buffer = await ctx.decodeAudioData(bytes);
    if (loadGen.get(id) !== gen) return buffer;
    cache.set(id, buffer);
    return buffer;
  }

  /**
   * Schedule a cached buffer NOW. Shared by the immediate path, interrupt
   * mode and the queue drain, so every path makes the exact same checks
   * and emits the exact same warns. A popped clip whose turn comes while
   * the context is suspended is consumed with that warn (no retry).
   * @param {string} id
   * @param {number} gain
   * @param {{ trackQueued?: boolean }} [opts]
   * @returns {boolean} true when a sound was actually scheduled
   */
  function schedule(id, gain, { trackQueued = false } = {}) {
    const buffer = cache.get(id);
    if (!buffer) {
      console.warn('[sounds] play("' + id + '"): not loaded');
      return false;
    }
    if (ctx.state === 'suspended') {
      console.warn('[sounds] play("' + id + '"): context suspended (needs a click to unlock)');
      return false;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const out = ctx.createGain();
    out.gain.value = gain;
    src.connect(out).connect(ctx.destination);
    src.onended = () => {
      live.delete(src);
      if (queuedSource === src) queuedSource = null;
    };
    src.start();
    live.add(src);
    if (trackQueued) queuedSource = src;
    return true;
  }

  /**
   * Play a cached sound.
   * - opts.mode undefined (or any unrecognized value): EXACTLY the old
   *   behavior — schedule now, overlapping, honest false when not loaded
   *   or suspended.
   * - opts.mode 'queue': push into the bounded queue; the drain schedules
   *   it once the slot frees. Honest warn + false when not loaded.
   * - opts.mode 'interrupt': flush the slot + queue, then sound NOW.
   * @param {string} id
   * @param {number} [gain=1]
   * @param {object} [opts={}] opts.mode: 'queue' | 'interrupt' | undefined
   * @returns {boolean} true when scheduled (or queued) successfully
   */
  function play(id, gain = 1, opts = {}) {
    const mode = opts && opts.mode;
    if (mode !== 'queue' && mode !== 'interrupt') {
      return schedule(id, gain); // default: unchanged immediate overlap
    }
    const buffer = cache.get(id);
    if (!buffer) {
      console.warn('[sounds] play("' + id + '"): not loaded');
      return false;
    }
    const item = { id, gain, mode, durMs: Math.round(buffer.duration * 1000) };
    if (mode === 'queue') {
      queue.push(item); // FIFO behind whatever is already waiting
      ensureDrain();
      return true;
    }
    // interrupt: stop the currently sounding queued clip (leaving independent
    // overlap sounds alone), flush the slot + waiters, claim the slot, and play NOW.
    stopQueuedSource();
    queue.push(item);
    queue.pop(Date.now());
    return schedule(id, gain, { trackQueued: true });
  }

  /**
   * Panic stop: clear the queue (waiting list + playing slot), stop the
   * drain interval, and stop every source currently sounding.
   */
  function stop() {
    queue.stop();
    if (drainTimer) {
      clearInterval(drainTimer);
      drainTimer = null;
    }
    queuedSource = null;
    for (const src of live) {
      try {
        src.stop();
      } catch {
        /* already ended */
      }
    }
    live.clear();
  }

  const customFiles = new Map(); // id -> { id, filename, url }

  async function syncCustom(items = []) {
    const list = Array.isArray(items) ? items : [];
    const nextIds = new Set(list.map((x) => x.id));
    // Drop removed custom sounds and restore built-in synths if overridden (live32)
    for (const oldId of Array.from(customFiles.keys())) {
      if (!nextIds.has(oldId)) {
        customFiles.delete(oldId);
        loadGen.set(oldId, (loadGen.get(oldId) || 0) + 1);
        if (SOUND_IDS.includes(oldId)) {
          if (synthBuffers.has(oldId)) cache.set(oldId, synthBuffers.get(oldId));
          else cache.delete(oldId);
        } else {
          cache.delete(oldId);
        }
      }
    }
    for (const item of list) {
      customFiles.set(item.id, item);
      load(item.id, item.url).catch((err) =>
        console.warn('[sounds] failed to decode "' + item.filename + '":', err)
      );
    }
    return listIds();
  }

  async function upload(file) {
    if (!file) throw new Error('no file selected');
    const buf = await file.arrayBuffer();
    const res = await fetch('/api/sounds', {
      method: 'POST',
      headers: {
        'X-Requested-With': 'showdeck',
        'X-Sound-Name': file.name,
        'Content-Type': 'application/octet-stream',
      },
      body: buf,
    });
    if (!res.ok) {
      const msg = await res.text().catch(() => 'upload failed');
      throw new Error(msg || 'HTTP ' + res.status);
    }
    const data = await res.json();
    if (Array.isArray(data.sounds)) await syncCustom(data.sounds);
    return data.added;
  }

  async function remove(filename) {
    const res = await fetch('/api/sounds/' + encodeURIComponent(filename), {
      method: 'DELETE',
      headers: { 'X-Requested-With': 'showdeck' },
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (Array.isArray(data.sounds)) await syncCustom(data.sounds);
    return listIds();
  }

  function listIds() {
    const out = SOUND_IDS.slice();
    for (const id of customFiles.keys()) {
      if (!out.includes(id)) out.push(id);
    }
    return out;
  }

  function getCustom() {
    return Array.from(customFiles.values());
  }

  /** Resume a suspended context (safe to call repeatedly). */
  function unlock() {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  }
  document.addEventListener('click', unlock, { once: true });

  return {
    ids: SOUND_IDS.slice(),
    listIds,
    getCustom,
    syncCustom,
    upload,
    remove,
    load,
    play,
    stop,
    unlock,
  };
}
