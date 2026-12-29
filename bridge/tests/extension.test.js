// Tests for PR #37 (audit/extension): direct & nested message extraction across
// all 6 platforms (incl. Facebook & Instagram), reinserted-node dedupe vs
// repeated identical messages from the same user, selector table consolidation,
// and background status payload cleanup.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CONTENT_SRC = fs.readFileSync(path.join(ROOT, 'extension', 'content.js'), 'utf8');
const BG_SRC = fs.readFileSync(path.join(ROOT, 'extension', 'background.js'), 'utf8');

function runContentHarness(hostname) {
  const sent = [];
  let observerCb = null;

  class FakeHTMLElement {
    constructor({ sel = [], queries = {}, nested = {}, textContent = '', id = '', attrs = {} } = {}) {
      this.nodeType = 1;
      this._sel = new Set(sel);
      this._queries = queries;
      this._nested = nested;
      this.textContent = textContent;
      this.id = id;
      this._attrs = attrs;
    }
    matches(selector) {
      return this._sel.has(selector);
    }
    querySelector(selector) {
      return this._queries[selector] || null;
    }
    querySelectorAll(selector) {
      return this._nested[selector] || [];
    }
    getAttribute(name) {
      return this._attrs[name] ?? null;
    }
  }

  class FakeMutationObserver {
    constructor(cb) { observerCb = cb; }
    observe() {}
  }

  const sandbox = {
    window: {},
    location: { hostname },
    document: { body: {} },
    HTMLElement: FakeHTMLElement,
    MutationObserver: FakeMutationObserver,
    setTimeout: (fn) => { fn(); return 1; },
    chrome: {
      runtime: {
        sendMessage(msg) { sent.push(msg); },
      },
    },
  };
  vm.runInNewContext(CONTENT_SRC, sandbox);

  return {
    FakeHTMLElement,
    sent,
    mutate(nodes) {
      observerCb([{ addedNodes: nodes }]);
    },
  };
}

test('extension/content.js extracts direct & nested Facebook/Instagram nodes and allows repeated identical commands (pack17, pack20, pack08, pack06)', () => {
  // Facebook: direct [role="article"] node + reinsert dedupe + two distinct identical messages
  const fb = runContentHarness('www.facebook.com');
  const makeFbArt = (user, body) => new fb.FakeHTMLElement({
    sel: ['[role="article"]'],
    queries: {
      'a[role="link"] span': { textContent: user },
      'div[dir="auto"]': { textContent: body },
    },
  });
  const directFb = makeFbArt('Alice', '!enter');
  fb.mutate([directFb]);
  assert.equal(fb.sent.length, 1);
  assert.deepEqual({ ...fb.sent[0].event }, { type: 'comment', platform: 'facebook', user: 'Alice', text: '!enter' });

  // Reinserting the exact same DOM node must not duplicate
  fb.mutate([directFb]);
  assert.equal(fb.sent.length, 1);

  // A second distinct message node with the same user & text MUST be delivered
  const secondFb = makeFbArt('Alice', '!enter');
  fb.mutate([secondFb]);
  assert.equal(fb.sent.length, 2);

  // Instagram: direct div[role="listitem"] node
  const ig = runContentHarness('www.instagram.com');
  const igItem = new ig.FakeHTMLElement({
    sel: ['section span[dir="auto"], div[role="listitem"]'],
    queries: { 'a[href^="/"]': { textContent: 'bob_live' } },
    textContent: 'bob_live hello world',
  });
  ig.mutate([igItem]);
  assert.equal(ig.sent.length, 1);
  assert.deepEqual({ ...ig.sent[0].event }, { type: 'comment', platform: 'instagram', user: 'bob_live', text: 'hello world' });

  // Twitch (from PLATFORM_SELECTORS table): direct & nested + ID dedupe on cloned re-render
  const tw = runContentHarness('www.twitch.tv');
  const twDirect = new tw.FakeHTMLElement({
    sel: ['[data-a-target="chat-line-message"]'],
    attrs: { 'data-message-id': 'msg-1' },
    queries: {
      '[data-a-target="chat-message-username"]': { textContent: 'carol:' },
      '[data-a-target="chat-line-message-body"]': { textContent: '!vote 1' },
    },
  });
  const twCloneSameId = new tw.FakeHTMLElement({
    sel: ['[data-a-target="chat-line-message"]'],
    attrs: { 'data-message-id': 'msg-1' },
    queries: {
      '[data-a-target="chat-message-username"]': { textContent: 'carol:' },
      '[data-a-target="chat-line-message-body"]': { textContent: '!vote 1' },
    },
  });
  const twNestedWrap = new tw.FakeHTMLElement({
    nested: {
      '[data-a-target="chat-line-message"]': [
        new tw.FakeHTMLElement({
          queries: {
            '[data-a-target="chat-message-username"]': { textContent: 'carol' },
            '[data-a-target="chat-line-message-body"]': { textContent: '!vote 1' },
          },
        }),
      ],
    },
  });
  tw.mutate([twDirect, twCloneSameId, twNestedWrap]);
  assert.equal(tw.sent.length, 2, 'same-id clone deduped, distinct nested repeat delivered');
});

test('extension/background.js drops unused lastOk/lastErr from status payload while keeping chat-event error (pack07)', async () => {
  let listener = null;
  let nextFetchOk = false;
  const sandbox = {
    chrome: {
      storage: { local: { get: async (d) => d } },
      runtime: { onMessage: { addListener(fn) { listener = fn; } } },
    },
    fetch: async () => (nextFetchOk ? { ok: true, status: 200 } : { ok: false, status: 503 }),
  };
  vm.runInNewContext(BG_SRC, sandbox);

  const chatFail = await new Promise((res) => listener({ kind: 'chat-event', event: { type: 'comment' } }, null, res));
  assert.equal(chatFail.ok, false);
  assert.match(chatFail.error, /HTTP 503/);

  nextFetchOk = true;
  const chatOk = await new Promise((res) => listener({ kind: 'chat-event', event: { type: 'comment' } }, null, res));
  assert.deepEqual({ ...chatOk }, { ok: true, sentCount: 1 });

  const status = await new Promise((res) => listener({ kind: 'get-status' }, null, res));
  assert.deepEqual({ ...status }, { enabled: true, port: 7777, sentCount: 1, bridgeLive: true });
  assert.equal('lastOk' in status, false);
  assert.equal('lastErr' in status, false);
});
