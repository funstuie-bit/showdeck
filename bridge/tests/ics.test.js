// ics core tests: exact wire format with RFC 5545 escapes and CRLF, the
// weekly RRULE line, 75-octet folding, and the buildIcs/parseIcs round trip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIcs, parseIcs } from '../../ui/js/core/ics.js';

// Fixed clock so the exact-text assertions are deterministic.
const FIXED_NOW = new Date(Date.UTC(2026, 11, 16, 12, 30, 45)); // 2026-12-16T12:30:45Z

test('buildIcs emits the exact VCALENDAR text with RFC 5545 escapes', () => {
  const text = buildIcs(
    [
      {
        id: 'ev1',
        title: 'Stream night',
        dateYYYYMMDD: '20261217',
        timeHHMM: '2000',
        durMin: 90,
        desc: 'first; second, third\nnew line',
        weekly: false,
      },
    ],
    { now: FIXED_NOW }
  );
  const expected =
    'BEGIN:VCALENDAR\r\n' +
    'VERSION:2.0\r\n' +
    'PRODID:-//BACKSTAGE//Calendar//EN\r\n' +
    'BEGIN:VEVENT\r\n' +
    'UID:ev1@backstage\r\n' +
    'DTSTAMP:20261216T123045Z\r\n' +
    'SUMMARY:Stream night\r\n' +
    'DTSTART:20261217T200000\r\n' +
    'DTEND:20261217T213000\r\n' +
    'DESCRIPTION:first\\; second\\, third\\nnew line\r\n' +
    'END:VEVENT\r\n' +
    'END:VCALENDAR\r\n';
  assert.equal(text, expected);
});

test('weekly events add the RRULE line after DTEND', () => {
  const text = buildIcs(
    [
      {
        id: 'ev2',
        title: 'Weekly raid',
        dateYYYYMMDD: '20261215',
        timeHHMM: '0900',
        durMin: 30,
        desc: 'every tuesday',
        weekly: true,
      },
    ],
    { now: FIXED_NOW }
  );
  assert.ok(
    text.includes('DTEND:20261215T093000\r\nRRULE:FREQ=WEEKLY\r\nDESCRIPTION:every tuesday\r\n'),
    'RRULE line missing or misplaced:\n' + text
  );
});

test('a 120-char description folds at 75 octets with space continuations', () => {
  const text = buildIcs(
    [
      {
        id: 'ev3',
        title: 'Long one',
        dateYYYYMMDD: '20261218',
        timeHHMM: '1200',
        durMin: 45,
        desc: 'D'.repeat(120),
        weekly: false,
      },
    ],
    { now: FIXED_NOW }
  );
  const lines = text.split('\r\n');
  const firstIdx = lines.findIndex(l => l.startsWith('DESCRIPTION:'));
  assert.ok(firstIdx >= 0, 'no DESCRIPTION line');
  assert.equal(Buffer.byteLength(lines[firstIdx], 'utf8'), 75);
  assert.equal(lines[firstIdx], 'DESCRIPTION:' + 'D'.repeat(63));
  assert.equal(lines[firstIdx + 1], ' ' + 'D'.repeat(57));
  assert.equal(lines[firstIdx + 2], 'END:VEVENT');
  for (const line of lines) {
    assert.ok(
      Buffer.byteLength(line, 'utf8') <= 75,
      'line over 75 octets: ' + JSON.stringify(line)
    );
  }
});

test('parseIcs round-trips id, title, durMin, weekly and escaped text', () => {
  const events = [
    {
      id: 'rt1',
      title: 'Round trip; yes',
      dateYYYYMMDD: '20261219',
      timeHHMM: '2130',
      durMin: 75,
      desc: 'line one,\nline two; done',
      weekly: true,
    },
  ];
  const back = parseIcs(buildIcs(events, { now: FIXED_NOW }));
  assert.equal(back.length, 1);
  assert.equal(back[0].id, 'rt1');
  assert.equal(back[0].title, 'Round trip; yes');
  assert.equal(back[0].dateYYYYMMDD, '20261219');
  assert.equal(back[0].timeHHMM, '2130');
  assert.equal(back[0].durMin, 75);
  assert.equal(back[0].weekly, true);
  assert.equal(back[0].desc, 'line one,\nline two; done');
});

test('parseIcs unfolds folded description lines back into one value', () => {
  const desc = 'z'.repeat(120);
  const back = parseIcs(
    buildIcs(
      [
        {
          id: 'ev3',
          title: 't',
          dateYYYYMMDD: '20261218',
          timeHHMM: '1200',
          durMin: 45,
          desc,
          weekly: false,
        },
      ],
      { now: FIXED_NOW }
    )
  );
  assert.equal(back.length, 1);
  assert.equal(back[0].desc, desc);
});
