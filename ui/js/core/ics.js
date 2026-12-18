// BACKSTAGE — iCalendar (.ics) core: build and re-parse BACKSTAGE calendars.
// Pure module: no DOM, no storage, node-testable.
//
// The RFC 5545 subset BACKSTAGE emits and understands: a VCALENDAR wrapper
// (VERSION 2.0, PRODID) around one VEVENT per entry with UID, DTSTAMP (UTC
// basic), SUMMARY, DTSTART (local floating YYYYMMDDTHHMMSS), DTEND (start
// plus durMin), DESCRIPTION and, for weekly entries, RRULE:FREQ=WEEKLY.
// DTSTART/DTEND carry no timezone on purpose: local floating times open in
// whatever timezone imports the file. Text values escape backslash,
// semicolon, comma and newline. Every physical line folds at 75 octets
// with a CRLF plus single-space continuation (RFC 5545 section 3.1). CRLF
// line endings throughout.

const CRLF = '\r\n';

// -- small utilities ---------------------------------------------------------

function pad2(n) {
  return String(n).padStart(2, '0');
}

function digits(value, keep) {
  return String(value ?? '').replace(/\D/g, '').slice(0, keep);
}

function cpOctets(cp) {
  return cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
}

function octets(str) {
  let n = 0;
  for (const ch of str) n += cpOctets(ch.codePointAt(0));
  return n;
}

// -- RFC 5545 text escaping --------------------------------------------------

function escapeText(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\') // backslash first, or its own escapes double up
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

function unescapeText(value) {
  const src = String(value ?? '');
  let out = '';
  for (let i = 0; i < src.length; i++) {
    if (src[i] === '\\' && i + 1 < src.length) {
      const next = src[++i];
      out += next === 'n' || next === 'N' ? '\n' : next;
    } else {
      out += src[i];
    }
  }
  return out;
}

// -- folding -----------------------------------------------------------------

// First line carries up to 75 octets; each continuation pays one octet for
// the leading space, so it carries up to 74. Cuts land between code points,
// never inside a multi-octet UTF-8 sequence.
function foldLine(line) {
  if (octets(line) <= 75) return line;
  const chars = [...line];
  const parts = [];
  let i = 0;
  let first = true;
  while (i < chars.length) {
    const budget = first ? 75 : 74;
    let used = 0;
    let end = i;
    while (end < chars.length) {
      const w = cpOctets(chars[end].codePointAt(0));
      if (used + w > budget) break;
      used += w;
      end++;
    }
    parts.push((first ? '' : ' ') + chars.slice(i, end).join(''));
    i = end;
    first = false;
  }
  return parts.join(CRLF);
}

// -- stamps ------------------------------------------------------------------

function utcStamp(date) {
  return (
    date.getUTCFullYear() +
    pad2(date.getUTCMonth() + 1) +
    pad2(date.getUTCDate()) +
    'T' +
    pad2(date.getUTCHours()) +
    pad2(date.getUTCMinutes()) +
    pad2(date.getUTCSeconds()) +
    'Z'
  );
}

// Local floating YYYYMMDDTHHMMSS — no timezone designator on purpose.
function localStamp(dateStr, timeStr) {
  return dateStr + 'T' + timeStr + '00';
}

// DTEND = DTSTART + durMin. Date.UTC is only the arithmetic engine — inputs
// and output are local floating wall-clock strings, never real timezones,
// so DST can never shift an end time.
function endStamp(dateStr, timeStr, durMin) {
  const end = new Date(
    Date.UTC(
      Number(dateStr.slice(0, 4)),
      Number(dateStr.slice(4, 6)) - 1,
      Number(dateStr.slice(6, 8)),
      Number(timeStr.slice(0, 2)),
      Number(timeStr.slice(2, 4)) + durMin
    )
  );
  return (
    end.getUTCFullYear() +
    pad2(end.getUTCMonth() + 1) +
    pad2(end.getUTCDate()) +
    'T' +
    pad2(end.getUTCHours()) +
    pad2(end.getUTCMinutes()) +
    '00'
  );
}

function normEvent(raw) {
  const date = digits(raw?.dateYYYYMMDD, 8);
  const time = digits(raw?.timeHHMM, 4);
  if (date.length !== 8 || time.length !== 4) {
    throw new Error(
      'ics event needs dateYYYYMMDD and timeHHMM, got ' +
        String(raw?.dateYYYYMMDD) +
        ' / ' +
        String(raw?.timeHHMM)
    );
  }
  const durMin = Number(raw?.durMin);
  return {
    id: String(raw?.id ?? '').trim() || 'event',
    title: String(raw?.title ?? ''),
    dateYYYYMMDD: date,
    timeHHMM: time,
    durMin: Number.isFinite(durMin) && durMin > 0 ? Math.round(durMin) : 60,
    desc: String(raw?.desc ?? ''),
    weekly: Boolean(raw?.weekly),
  };
}

// -- build -------------------------------------------------------------------

/**
 * Serialize events to .ics text. Event shape:
 * { id, title, dateYYYYMMDD, timeHHMM, durMin, desc, weekly }.
 * @param {Array<object>} events
 * @param {{now?: Date}} [opts] DTSTAMP source; tests pass a fixed Date.
 * @returns {string} CRLF-terminated calendar text
 */
export function buildIcs(events, opts) {
  const now = opts && opts.now instanceof Date ? opts.now : new Date();
  const stamp = utcStamp(now);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//BACKSTAGE//Calendar//EN',
  ];
  for (const raw of Array.from(events ?? [])) {
    const ev = normEvent(raw);
    lines.push('BEGIN:VEVENT');
    lines.push('UID:' + ev.id + '@backstage');
    lines.push('DTSTAMP:' + stamp);
    lines.push('SUMMARY:' + escapeText(ev.title));
    lines.push('DTSTART:' + localStamp(ev.dateYYYYMMDD, ev.timeHHMM));
    lines.push('DTEND:' + endStamp(ev.dateYYYYMMDD, ev.timeHHMM, ev.durMin));
    if (ev.weekly) lines.push('RRULE:FREQ=WEEKLY');
    lines.push('DESCRIPTION:' + escapeText(ev.desc));
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join(CRLF) + CRLF;
}

// -- parse -------------------------------------------------------------------

function unfold(text) {
  const rawLines = String(text ?? '').split(/\r\n|\n|\r/);
  const lines = [];
  for (const raw of rawLines) {
    if ((raw.startsWith(' ') || raw.startsWith('\t')) && lines.length) {
      lines[lines.length - 1] += raw.slice(1);
    } else {
      lines.push(raw);
    }
  }
  return lines;
}

function stampToMs(stamp) {
  const ds = digits(stamp, 14);
  return Date.UTC(
    Number(ds.slice(0, 4)),
    Number(ds.slice(4, 6)) - 1,
    Number(ds.slice(6, 8)),
    Number(ds.slice(8, 10)),
    Number(ds.slice(10, 12)),
    Number(ds.slice(12, 14))
  );
}

function parseEvent(cur) {
  const start = digits(cur.DTSTART, 14);
  let durMin = 60;
  const ms = stampToMs(cur.DTEND) - stampToMs(start);
  if (ms > 0 && ms % 60000 === 0) durMin = ms / 60000;
  return {
    id: String(cur.UID ?? '').replace(/@backstage$/, ''),
    title: unescapeText(cur.SUMMARY ?? ''),
    dateYYYYMMDD: start.slice(0, 8),
    timeHHMM: start.slice(8, 12),
    durMin,
    desc: unescapeText(cur.DESCRIPTION ?? ''),
    weekly: /\bFREQ\s*=\s*WEEKLY\b/i.test(String(cur.RRULE ?? '')),
  };
}

/**
 * Parse .ics text built by buildIcs back into the event shape. Unfolds
 * continuation lines and ignores everything outside VEVENT blocks.
 * @param {string} text
 * @returns {Array<object>} events:
 *   { id, title, dateYYYYMMDD, timeHHMM, durMin, desc, weekly }
 */
export function parseIcs(text) {
  const events = [];
  let cur = null;
  for (const line of unfold(text)) {
    if (line === 'BEGIN:VEVENT') {
      cur = {};
      continue;
    }
    if (line === 'END:VEVENT') {
      if (cur) events.push(parseEvent(cur));
      cur = null;
      continue;
    }
    if (!cur) continue;
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const name = line.slice(0, colon).split(';')[0].trim().toUpperCase();
    if (
      name === 'UID' || name === 'SUMMARY' || name === 'DTSTART' ||
      name === 'DTEND' || name === 'RRULE' || name === 'DESCRIPTION'
    ) {
      cur[name] = line.slice(colon + 1);
    }
  }
  return events;
}
