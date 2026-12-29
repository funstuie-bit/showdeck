// SHOWDECK — clip planner core (Phase 5).
//
// Pure functions only: no DOM, no fetch, no localStorage. Everything here is
// importable from node:test (see bridge/tests/cutfile.test.js and
// bridge/tests/offset.test.js) and from the Clips tool UI.
//
// The alignment math maps wall-clock session events onto a recording's
// timeline. The bridge logs every live event with a ms-epoch `ts`; the
// recording starts whenever the creator hit record, so the two clocks differ
// by one constant offset per session:
//
//   videoTimeOf(event, baseTs, offsetSec) = (event.ts - baseTs)/1000 - offsetSec
//   computeOffset(flashEventTs, baseTs, flashVideoSec)
//       = (flashEventTs - baseTs)/1000 - flashVideoSec
//
// where baseTs is the ts of the FIRST logged event (t=0 of the session) and
// offsetSec is derived from one sync pair: a logged system "flash" marker
// event in the imported session log, paired with the recording timecode
// where the creator enters that marker and hits ALIGN.
//
// Worked example (asserted verbatim in bridge/tests/offset.test.js):
//   baseTs        = 1000000            (first logged event = session t=0s)
//   flash marker  = ts 1010000         (+10s wall clock)
//   flash visible = video second 42.5  (scrubbed by the creator)
//   computeOffset(1010000, 1000000, 42.5) = 10 - 42.5 = -32.5
//   An event at ts 1060000 (+60s wall) lands at
//   videoTimeOf({ts: 1060000}, 1000000, -32.5) = 60 + 32.5 = 92.5
//   -> 00:01:32.500 in the recording.
//
// Invariant: the map is linear, so ANY alignment pair must produce the SAME
// offset. A second pair (event ts 1060000 visible at 92.5) yields
// computeOffset(1060000, 1000000, 92.5) = 60 - 92.5 = -32.5, and both
// events map through the single offset -32.5 exactly:
//   videoTimeOf({ts: 1010000}, 1000000, -32.5) === 42.5
//   videoTimeOf({ts: 1060000}, 1000000, -32.5) === 92.5

// ---- timecodes ----------------------------------------------------------

/**
 * Seconds -> HH:MM:SS.mmm, the exact form ffmpeg accepts.
 * Negative input clamps to 00:00:00.000 (a clip can never start before the
 * recording does; the UI clamps too, this is the backstop).
 * @param {number} sec seconds (fractions allowed)
 * @returns {string} e.g. formatTC(3661.2345) === '01:01:01.235'
 */
export function formatTC(sec) {
  const totalMs = Math.round(Math.max(0, Number(sec) || 0) * 1000);
  const h = Math.floor(totalMs / 3600000);
  const m = Math.floor((totalMs % 3600000) / 60000);
  const s = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  return (
    String(h).padStart(2, '0') + ':' +
    String(m).padStart(2, '0') + ':' +
    String(s).padStart(2, '0') + '.' +
    String(ms).padStart(3, '0')
  );
}

/**
 * Timecode string -> seconds. Accepts what formatTC produces plus the
 * shorthand forms a human actually types into the ALIGN box:
 *   '42.5' -> 42.5          plain seconds
 *   '01:05' -> 65           MM:SS
 *   '00:01:02.250' -> 62.25 HH:MM:SS.mmm
 * @param {string|number} text
 * @returns {number|null} seconds, or null when the text is not a timecode
 */
export function parseTC(text) {
  if (typeof text === 'number' && Number.isFinite(text)) return Math.max(0, text);
  const str = String(text == null ? '' : text).trim();
  if (str === '') return null;
  if (/^\d+(?:\.\d+)?$/.test(str)) return Number(str);
  const parts = str.split(':');
  if (parts.length < 2 || parts.length > 3) return null;
  const nums = [];
  for (let i = 0; i < parts.length; i++) {
    const last = i === parts.length - 1;
    if (!/^\d{1,2}(?:\.\d{1,3})?$/.test(parts[i])) return null;
    if (!last && parts[i].includes('.')) return null; // fraction only on the tail
    nums.push(Number(parts[i]));
  }
  if (parts.length === 3) return nums[0] * 3600 + nums[1] * 60 + nums[2];
  return nums[0] * 60 + nums[1];
}

// ---- session log ---------------------------------------------------------

/**
 * Parse a session JSONL file (one JSON object per line, as the bridge
 * writes sessions/YYYY-MM-DD-HANDLE.jsonl) into an events array.
 * Blank lines and lines that are not JSON, or not objects carrying a
 * numeric `ts` and a non-empty string `type`, are skipped — a corrupt or
 * hand-edited line must never sink the whole log.
 * @param {string} text raw file contents
 * @returns {object[]} kept events in file order
 */
export function parseSession(text) {
  const events = [];
  for (const line of String(text == null ? '' : text).split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === '') continue;
    let obj;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      continue;
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) continue;
    if (typeof obj.ts !== 'number' || !Number.isFinite(obj.ts)) continue;
    if (typeof obj.type !== 'string' || obj.type === '') continue;
    events.push(obj);
  }
  return events;
}

// ---- alignment math -----------------------------------------------------

/**
 * Where an event lands in the recording, in video seconds.
 * @param {{ts: number}} event a session event
 * @param {number} baseTs ts of the session's first event (session t=0)
 * @param {number} offsetSec the session-wide offset from computeOffset()
 * @returns {number} video seconds (may be negative if the event predates
 *   the recording start — the UI clamps such clip points to 0)
 */
export function videoTimeOf(event, baseTs, offsetSec) {
  return (Number(event.ts) - Number(baseTs)) / 1000 - Number(offsetSec);
}

/**
 * The one constant that syncs a session log to its recording, from a single
 * alignment pair: the flash event logged at flashEventTs is VISIBLE at
 * flashVideoSec in the recording. With this offset,
 * videoTimeOf({ts: flashEventTs}, baseTs, offset) === flashVideoSec.
 * @param {number} flashEventTs ts of the flash marker event
 * @param {number} baseTs ts of the session's first event
 * @param {number} flashVideoSec where the flash shows in the recording
 * @returns {number} offsetSec, applied to every event via videoTimeOf()
 */
export function computeOffset(flashEventTs, baseTs, flashVideoSec) {
  return (Number(flashEventTs) - Number(baseTs)) / 1000 - Number(flashVideoSec);
}

// ---- moment scoring -----------------------------------------------------

/**
 * Score every event, group them into non-overlapping windowSec windows and
 * return the best moments, best first. This is the auto-mark engine.
 *
 * Per event:
 *   - rolling comment rate: comments in the trailing windowSec / windowSec
 *   - z-score of that rate against the whole session's rates (population
 *     stddev; all z are 0 when the session has no comment variance)
 *   - base score: gift = diamonds x 10, follow = 5, share = 5, everything
 *     else (like, subscribe, comment, system) = 0 by spec
 *   - plus z x 5, but only while z is strictly over zThreshold — so a gift
 *     dropped into a comment pile scores even higher, and a pure comment
 *     spike earns z x 5 on its own
 *
 * Grouping: sorted by ts, the first ungrouped event opens a window of
 * windowSec; every event inside [start, start + windowSec] joins it; the
 * first event after that opens the next window. So each moment is exactly
 * one windowSec span, windows never overlap (next start is strictly past
 * the previous end) and every event belongs to exactly one window.
 *
 * A moment keeps: startSec/endSec (video seconds via videoTimeOf), the
 * summed score, and `top` — the reason string of the single highest-scoring
 * event inside it. Zero-score windows are dropped (nothing worth clipping),
 * the rest are sorted by score descending (ties: earlier window first) and
 * capped at topN.
 *
 * @param {object[]} events parsed session events
 * @param {object} [opts]
 * @param {number} [opts.windowSec=30] rolling + grouping window
 * @param {number} [opts.zThreshold=2.5] z above which the rate bonus applies
 * @param {number} [opts.topN=8] cap on returned moments
 * @param {number} [opts.baseTs] session t=0; defaults to the first event's ts
 * @param {number} [opts.offsetSec=0] alignment offset (0 = session-relative
 *   times; pass the aligned offset for true recording timecodes)
 * @returns {{startSec: number, endSec: number, score: number, top: string}[]}
 */
export function scoreMoments(events, opts = {}) {
  const windowSec =
    Number.isFinite(opts.windowSec) && opts.windowSec > 0 ? opts.windowSec : 30;
  const zThreshold = Number.isFinite(opts.zThreshold) ? opts.zThreshold : 2.5;
  const topN =
    Number.isFinite(opts.topN) && opts.topN >= 0
      ? Math.floor(opts.topN)
      : 8;
  const baseTs = Number.isFinite(opts.baseTs)
    ? opts.baseTs
    : events.length && Number.isFinite(events[0].ts)
      ? events[0].ts
      : 0;
  const offsetSec = Number.isFinite(opts.offsetSec) ? opts.offsetSec : 0;

  const sorted = (Array.isArray(events) ? events : [])
    .filter((e) => e && typeof e === 'object' && Number.isFinite(e.ts))
    .sort((a, b) => a.ts - b.ts);

  // Rolling trailing-window comment rate per event: comments with
  // ts in (t - windowSec*1000, t] divided by windowSec.
  const rates = new Array(sorted.length).fill(0);
  let left = 0; // first index still inside the current event's window
  let commentsInWindow = 0;
  for (let i = 0; i < sorted.length; i++) {
    const t = sorted[i].ts;
    while (left < i && sorted[left].ts <= t - windowSec * 1000) {
      if (sorted[left].type === 'comment') commentsInWindow--;
      left++;
    }
    if (sorted[i].type === 'comment') commentsInWindow++;
    rates[i] = commentsInWindow / windowSec;
  }

  // Session-wide baseline for the z-score (population moments).
  let mean = 0;
  for (const r of rates) mean += r;
  mean = rates.length ? mean / rates.length : 0;
  let variance = 0;
  for (const r of rates) variance += (r - mean) * (r - mean);
  variance /= rates.length || 1;
  const sd = Math.sqrt(variance);

  const eventScore = (e, z) => {
    let score = 0;
    if (e.type === 'gift') score += (Number(e.diamonds) || 0) * 10;
    else if (e.type === 'follow' || e.type === 'share') score += 5;
    if (z > zThreshold) score += z * 5;
    return score;
  };

  const user = (e) => (typeof e.user === 'string' && e.user ? e.user : 'someone');
  const reason = (e, z) => {
    switch (e.type) {
      case 'gift':
        return (
          'gift ' + String(e.gift || 'gift') +
          ' x' + (Number(e.count) || 1) +
          ' (' + (Number(e.diamonds) || 0) + ' diamonds) from ' + user(e)
        );
      case 'follow':  return 'follow from ' + user(e);
      case 'share':   return 'share from ' + user(e);
      case 'subscribe': return 'subscribe from ' + user(e);
      case 'comment':
        return (
          'comment spike (z ' + z.toFixed(1) + ') from ' + user(e) +
          ': "' + String(e.text || '') + '"'
        );
      case 'like':    return 'like burst from ' + user(e);
      default:        return String(e.type) + ' event';
    }
  };

  // Greedy non-overlapping windows.
  const moments = [];
  let i = 0;
  while (i < sorted.length) {
    const startTs = sorted[i].ts;
    const endTs = startTs + windowSec * 1000;
    let total = 0;
    let bestScore = -Infinity;
    let bestIdx = -1;
    let bestZ = 0;
    while (i < sorted.length && sorted[i].ts <= endTs) {
      const z = sd > 0 ? (rates[i] - mean) / sd : 0;
      const score = eventScore(sorted[i], z);
      total += score;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
        bestZ = z;
      }
      i++;
    }
    if (total > 0 && bestIdx >= 0) {
      const startSec = (startTs - baseTs) / 1000 - offsetSec;
      moments.push({
        startSec,
        endSec: startSec + windowSec,
        score: total,
        top: reason(sorted[bestIdx], bestZ),
      });
    }
  }

  moments.sort((a, b) => (b.score - a.score) || (a.startSec - b.startSec));
  return moments.slice(0, topN);
}

// ---- cut script generation ----------------------------------------------

/**
 * Clip label -> lowercase alphanumerics and dashes, safe for every shell
 * and for Windows filenames: runs of anything else collapse to one dash,
 * edge dashes trim, empty result falls back to 'clip'.
 *   'Cold Open!'   -> 'cold-open'
 *   'LION  Roar'   -> 'lion-roar'
 *   '*Lion$ #1!!'  -> 'lion-1'
 * @param {string} label
 * @returns {string}
 */
export function sanitizeLabel(label) {
  const s = String(label == null ? '' : label)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return s === '' ? 'clip' : s;
}

const BOX = '============================================================';

export function quoteShPath(recordingPath) {
  const path = String(recordingPath == null ? '' : recordingPath);
  if (/[\r\n\0]/.test(path)) {
    throw new Error('recording path for .sh cannot contain line breaks or NUL characters');
  }
  return "'" + path.replace(/'/g, "'\\''") + "'";
}

export function quoteBatPath(recordingPath) {
  const path = String(recordingPath == null ? '' : recordingPath);
  if (/[\r\n\0"%]/.test(path)) {
    throw new Error('recording path for .bat cannot contain quotes, %, or line breaks');
  }
  return '"' + path + '"';
}

function batHeader(quotedPath) {
  return [
    '@echo off',
    'rem ' + BOX,
    'rem  GENERATED BY SHOWDECK. This file is PLAIN TEXT: read it',
    'rem  before you run it. Each ffmpeg line cuts one clip out of',
    'rem  the recording with -c copy (no re-encode). Nothing else',
    'rem  happens: no network, no deletes, no surprises.',
    'rem  Recording: ' + quotedPath,
    'rem ' + BOX,
  ];
}

function shHeader(quotedPath) {
  return [
    '#!/bin/sh',
    '# ' + BOX,
    '#  GENERATED BY SHOWDECK. This file is PLAIN TEXT: read it',
    '#  before you run it. Each ffmpeg line cuts one clip out of',
    '#  the recording with -c copy (no re-encode). Nothing else',
    '#  happens: no network, no deletes, no surprises.',
    '#  Recording: ' + quotedPath,
    '# ' + BOX,
  ];
}

/**
 * Turn marked clips into the exact text of two runnable cut scripts.
 *
 * Each clip becomes one ffmpeg line:
 *   ffmpeg -y -ss IN -to OUT -i "PATH" -c copy clip-NN-label.mp4   (bat)
 *   ffmpeg -y -ss IN -to OUT -i 'PATH' -c copy clip-NN-label.mp4   (sh)
 * with IN/OUT in HH:MM:SS.mmm from formatTC(), platform-safe path quoting,
 * NN counting from 01, and the label run through sanitizeLabel(). Both files
 * carry the loud GENERATED BY SHOWDECK header above.
 *
 * padSec widens every clip symmetrically (IN - padSec clamped at 0,
 * OUT + padSec) — the half-second pad toggle in the tool.
 *
 * Clips with a non-finite in/out or outSec <= inSec are skipped: they
 * would produce an ffmpeg line that cannot cut anything.
 *
 * @param {{label: string, inSec: number, outSec: number}[]} clips
 * @param {string} recordingPath path of the recording, as the user typed it
 * @param {number} [padSec=0] seconds of padding on both sides
 * @param {{bat?: boolean, sh?: boolean}} [opts] platforms to build & validate
 * @returns {{bat: string|null, sh: string|null}} full file contents, each with a
 *   trailing newline (null when skipped via opts)
 */
export function buildCutScript(clips, recordingPath, padSec = 0, opts = {}) {
  const wantBat = opts.bat !== false;
  const wantSh = opts.sh !== false;
  const quotedBat = wantBat ? quoteBatPath(recordingPath) : null;
  const quotedSh = wantSh ? quoteShPath(recordingPath) : null;
  const pad = Number.isFinite(padSec) ? Math.max(0, padSec) : 0;
  const list = Array.isArray(clips) ? clips : [];

  const batLines = wantBat ? batHeader(quotedBat) : null;
  const shLines = wantSh ? shHeader(quotedSh) : null;
  let n = 0;
  for (const clip of list) {
    if (!clip || !Number.isFinite(clip.inSec) || !Number.isFinite(clip.outSec)) continue;
    const inSec = Math.max(0, clip.inSec - pad);
    const outSec = clip.outSec + pad;
    if (outSec <= inSec) continue;
    n += 1;
    const name = 'clip-' + String(n).padStart(2, '0') + '-' + sanitizeLabel(clip.label) + '.mp4';
    const tc = ' -to ' + formatTC(outSec) + ' -i ';
    if (batLines) batLines.push('ffmpeg -y -ss ' + formatTC(inSec) + tc + quotedBat + ' -c copy ' + name);
    if (shLines) shLines.push('ffmpeg -y -ss ' + formatTC(inSec) + tc + quotedSh + ' -c copy ' + name);
  }

  return {
    bat: batLines ? batLines.join('\n') + '\n' : null,
    sh: shLines ? shLines.join('\n') + '\n' : null,
  };
}
