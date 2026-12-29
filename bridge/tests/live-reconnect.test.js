import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_DIR = path.resolve(__dirname, '../../ui/js');

describe('PR #26 audit/live-reconnect — ws reconnect, hydration, unmount & physics sleep', () => {
  const prevWS = globalThis.WebSocket;
  const prevLocation = globalThis.location;

  afterEach(() => {
    globalThis.WebSocket = prevWS;
    globalThis.location = prevLocation;
  });

  it('display26: startBridge({ loyalty: false }) reconnects after socket close even with zero onEvent listeners', async () => {
    const sockets = [];
    class FakeWebSocket {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSED = 3;
      constructor(url) {
        this.url = url;
        this.readyState = FakeWebSocket.CONNECTING;
        this.sent = [];
        sockets.push(this);
      }
      send(data) { this.sent.push(data); }
      close() {
        this.readyState = FakeWebSocket.CLOSED;
        if (this.onclose) this.onclose();
      }
    }

    globalThis.WebSocket = FakeWebSocket;
    globalThis.location = { protocol: 'http:', host: '127.0.0.1:7777' };

    const { on } = await import('../../ui/js/core/bus.js');
    const ws = await import('../../ui/js/live/ws.js?test=' + Date.now());
    const statuses = [];
    const offStatus = on('bridge-status', (s) => statuses.push(s.state));

    try {
      // Standalone wheel/timer only calls startBridge({ loyalty: false }) and busOn(...), never onEvent()
      ws.startBridge({ loyalty: false });
      assert.equal(sockets.length, 1);
      assert.match(sockets[0].url, /loyalty=off/);

      sockets[0].readyState = FakeWebSocket.OPEN;
      sockets[0].onopen();
      assert.equal(statuses.at(-1), 'live');

      // Force socket drop
      sockets[0].close();
      assert.equal(statuses.at(-1), 'retrying');

      // Wait just over the initial 1000ms backoff for reconnect
      await new Promise((r) => setTimeout(r, 1150));
      assert.equal(sockets.length, 2, 'should have opened a second socket after drop');
      sockets[1].readyState = FakeWebSocket.OPEN;
      sockets[1].onopen();
      assert.equal(statuses.at(-1), 'live');
    } finally {
      offStatus();
      // Prevent further retries after test ends
      for (const s of sockets) {
        s.onclose = null;
        s.onerror = null;
      }
    }
  });

  it('display25, display27, display31 & cleanups verified in overlay-live.js', () => {
    const src = fs.readFileSync(path.join(UI_DIR, 'tools/overlay-live.js'), 'utf8');

    // display25: consumes session-hydrate for likes, followers, diamonds, latestFollower & clears chat
    assert.match(src, /busOn\('session-hydrate'/);
    assert.match(src, /chatBox\.replaceChildren\(\)/);
    assert.match(src, /sess\.latestFollower/);

    // display06 & display27: mount returns explicit disposer, no global wireChromeCleanup hashchange listener
    assert.equal(/\bwireChromeCleanup\b/.test(src), false);
    assert.equal(/\bchromeCleanupWired\b/.test(src), false);
    assert.match(src, /return \(\) => \{\s*if \(disposed\) return;\s*disposed = true;\s*for \(const fn of disposers\.splice\(0\)\) fn\(\);/);
    assert.match(src, /disposers\.push\(\(\) => window\.removeEventListener\('resize', onResize\)\)/);
    assert.match(src, /disposers\.push\(\(\) => confetti\.stop\(\)\)/);
    assert.match(src, /disposers\.push\(\(\) => physics\.stop\(\)\)/);
    assert.match(src, /disposers\.push\(\(\) => wheel\.stop\(\)\)/);
    assert.match(src, /disposers\.push\(\(\) => clearInterval\(tickId\)\)/);

    // display31: physics sleeps settled bodies and giftdrop board only rebuilds when boardN changes
    assert.match(src, /SETTLE_FRAMES/);
    assert.match(src, /b\.sleeping = true/);
    assert.match(src, /if \(gamesCfg\.board !== boardN\)/);

    // display15: latestState removed, onStateUpdate declared without dummy closure
    assert.equal(/\blatestState\b/.test(src), false);
    assert.match(src, /let onStateUpdate;/);
    assert.match(src, /onStateUpdate\(st\);/);

    // display10: redundant if (!spin) return removed from spinTo
    assert.equal(/function spinTo\(spin\) \{\s*if \(!spin\) return;/.test(src), false);
  });
});
