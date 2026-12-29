import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkBlockedPath,
  scanTextContent,
  scanPngChunks,
  checkAuthorIdent,
} from '../../scripts/check-privacy.mjs';

test('privacy guard blocks agent instruction files and local notes', () => {
  assert.ok(checkBlockedPath('CLAUDE.md'));
  assert.ok(checkBlockedPath('AGENTS.md'));
  assert.ok(checkBlockedPath('.claude/settings.json'));
  assert.ok(checkBlockedPath('notes.local.md'));
  assert.ok(checkBlockedPath('showdeck.conf'));
  assert.equal(checkBlockedPath('README.md'), null);
  assert.equal(checkBlockedPath('ui/js/tools/brand.js'), null);
});

test('privacy guard catches private LAN IPs, vault refs, real home paths and emails', () => {
  assert.ok(scanTextContent('doc.md', 'mirror at http://192.168.1.50:3000/repo.git').length > 0);
  assert.ok(scanTextContent('doc.md', 'cd ~/obsidian-vault && git pull').length > 0);
  assert.ok(scanTextContent('doc.md', 'path: /Users/privatehost/projects/app').length > 0);
  assert.ok(scanTextContent('doc.md', 'contact: owner@private-domain.org').length > 0);

  // Synthetic placeholders remain allowed
  assert.deepEqual(scanTextContent('test.js', '/Users/alice/Library/Application Support/SHOWDECK'), []);
  assert.deepEqual(scanTextContent('doc.md', '--apple-id "you@example.com"'), []);
  assert.deepEqual(scanTextContent('doc.md', '127.0.0.1:7777'), []);
});

test('privacy guard flags PNG text and EXIF chunks', () => {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const makeChunk = (type, payload) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(payload.length, 0);
    return Buffer.concat([len, Buffer.from(type, 'ascii'), payload, Buffer.alloc(4)]);
  };
  const cleanPng = Buffer.concat([sig, makeChunk('IHDR', Buffer.alloc(13)), makeChunk('IEND', Buffer.alloc(0))]);
  const dirtyPng = Buffer.concat([sig, makeChunk('IHDR', Buffer.alloc(13)), makeChunk('tEXt', Buffer.from('Author\0x')), makeChunk('IEND', Buffer.alloc(0))]);

  assert.deepEqual(scanPngChunks('ok.png', cleanPng), []);
  assert.ok(scanPngChunks('meta.png', dirtyPng).length === 1);
});

test('privacy guard enforces GitHub noreply commit author emails', () => {
  assert.equal(checkAuthorIdent('funstuie-bit <264561520+funstuie-bit@users.noreply.github.com> 1700000000 +0000'), null);
  assert.ok(checkAuthorIdent('Dev <dev@private-domain.org> 1700000000 +0000'));
});
