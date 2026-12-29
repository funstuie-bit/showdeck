// Tests for PR #41 (audit/downloads): shared el, downloadBlob, downloadText,
// downloadJson helpers and adoption across tools/stores/session.

import test from 'node:test';
import assert from 'node:assert/strict';
import { el, downloadBlob, downloadText, downloadJson } from '../../ui/js/core/dom-utils.js';

test('el builds nodes and preserves falsy non-null text values like 0 and empty string (tools03)', () => {
  const origDoc = globalThis.document;
  globalThis.document = {
    createElement(tag) { return { tag, className: '', textContent: undefined }; },
  };
  try {
    assert.deepEqual(el('span', 'cls', 0), { tag: 'span', className: 'cls', textContent: 0 });
    assert.deepEqual(el('div', null, ''), { tag: 'div', className: '', textContent: '' });
    assert.deepEqual(el('p', 'x'), { tag: 'p', className: 'x', textContent: undefined });
  } finally {
    globalThis.document = origDoc;
  }
});

test('downloadBlob, downloadText & downloadJson preserve MIME types, filenames, and revoke timing (tools04, shell08, cross03)', async () => {
  const origDoc = globalThis.document;
  const origCreate = URL.createObjectURL;
  const origRevoke = URL.revokeObjectURL;
  const origSetTimeout = globalThis.setTimeout;

  const downloads = [];
  const revokes = [];
  let seq = 0;

  globalThis.document = {
    createElement(tag) {
      return {
        tag,
        href: '',
        download: '',
        clicked: false,
        removed: false,
        click() { this.clicked = true; },
        remove() { this.removed = true; },
      };
    },
    body: {
      appendChild(node) { downloads.push(node); },
    },
  };
  URL.createObjectURL = (blob) => {
    const id = 'blob:test-' + (++seq);
    downloads._lastBlob = blob;
    return id;
  };
  URL.revokeObjectURL = (url) => revokes.push(url);
  globalThis.setTimeout = (fn, ms) => { revokes.push(ms); fn(); return 1; };

  try {
    downloadText('hello', 'cut-clips.sh');
    assert.equal(downloads[0].download, 'cut-clips.sh');
    assert.equal(downloads[0].clicked, true);
    assert.equal(downloads[0].removed, true);
    assert.equal(downloads._lastBlob.type, 'text/plain; charset=utf-8');
    assert.equal(revokes[0], 1000);

    downloadText('BEGIN:VCALENDAR', 'showdeck-calendar.ics', 'text/calendar');
    assert.equal(downloads[1].download, 'showdeck-calendar.ics');
    assert.equal(downloads._lastBlob.type, 'text/calendar');

    downloadJson({ a: 1 }, 'showdeck-brand.json');
    assert.equal(downloads[2].download, 'showdeck-brand.json');
    assert.equal(downloads._lastBlob.type, 'application/json');
    assert.equal(await downloads._lastBlob.text(), '{\n  "a": 1\n}');

    downloadBlob(new Blob(['vid'], { type: 'video/webm' }), 'clip.webm', 2000);
    assert.equal(downloads[3].download, 'clip.webm');
    assert.equal(revokes[6], 2000);
  } finally {
    globalThis.document = origDoc;
    URL.createObjectURL = origCreate;
    URL.revokeObjectURL = origRevoke;
    globalThis.setTimeout = origSetTimeout;
  }
});
