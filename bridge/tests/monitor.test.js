import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { PLATFORM_META, makePlatformBadge } from '../../ui/js/core/platform-badge.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_DIR = path.resolve(__dirname, '../../ui/js');

describe('PR #31 audit/monitor — preference sync, pin availability & shared helpers', () => {
  const prevDoc = globalThis.document;

  afterEach(() => {
    globalThis.document = prevDoc;
  });

  it('display02: makePlatformBadge builds badges with requested class and returns null for unknown platforms', () => {
    globalThis.document = {
      createElement(tag) {
        return { tagName: tag.toUpperCase(), className: '', textContent: '', style: {} };
      },
    };
    assert.equal(Object.keys(PLATFORM_META).length, 8);
    const tt = makePlatformBadge('TikTok', 'cm-badge');
    assert.equal(tt.className, 'cm-badge');
    assert.equal(tt.textContent, 'TT');
    assert.equal(tt.style.background, '#fe2c55');

    const yt = makePlatformBadge('youtube', 'obs-plat-badge');
    assert.equal(yt.className, 'obs-plat-badge');
    assert.equal(yt.textContent, 'YT');

    assert.equal(makePlatformBadge('unknown-plat', 'cm-badge'), null);
    assert.equal(makePlatformBadge('', 'cm-badge'), null);
  });

  it('display21, display22, display05, display08, display11-14 verified in monitor.js, overlay-live.js & session.js', () => {
    const monSrc = fs.readFileSync(path.join(UI_DIR, 'tools/monitor.js'), 'utf8');
    const ovSrc = fs.readFileSync(path.join(UI_DIR, 'tools/overlay-live.js'), 'utf8');
    const sessSrc = fs.readFileSync(path.join(UI_DIR, 'live/session.js'), 'utf8');

    // display22: storage listener + monitor:prefs bus + non-echoing persist:false + theme label sync
    assert.match(monSrc, /window\.addEventListener\('storage', onStorage\)/);
    assert.match(monSrc, /window\.removeEventListener\('storage', onStorage\)/);
    assert.match(monSrc, /setFontSize\(Number\(raw\) \|\| 22, \{ persist: false \}\)/);
    assert.match(monSrc, /setCompactMode\(raw === '1', \{ persist: false \}\)/);
    assert.match(monSrc, /syncMonTheme\(\)/);
    assert.match(sessSrc, /busEmit\('monitor:prefs'/);

    // display21: pin disabled when native API absent & checks setAlwaysOnTop return value
    assert.match(monSrc, /pinBtn\.disabled = !hasNativeFloat;/);
    assert.match(monSrc, /if \(!hasNativeFloat\) return false;/);
    assert.match(monSrc, /if \(ok === false\) return false;/);
    assert.match(monSrc, /if \(hasNativeFloat\) setPinState\(!pinnedOnTop\);/);

    // display05: monitor-mode removed in disposer, no wireCleanup hashchange listener
    assert.equal(/\bwireCleanup\b/.test(monSrc), false);
    assert.match(monSrc, /document\.body\.classList\.remove\('monitor-mode'\)/);

    // display02, display08, display11, display12, display13, display14
    assert.match(monSrc, /from '\.\.\/core\/platform-badge\.js'/);
    assert.match(ovSrc, /from '\.\.\/core\/platform-badge\.js'/);
    assert.equal(/--cm-chat-size:\s*22px;/.test(monSrc), false);
    assert.match(monSrc, /searchClearBtn\.click\(\)/);
    assert.match(monSrc, /pinnedDismiss\.click\(\)/);
    assert.match(monSrc, /fsBtn\.click\(\)/);
    assert.match(monSrc, /const appendHlTag =/);
    assert.match(monSrc, /function processFeedEvent\(/);
    assert.match(monSrc, /function ctrlBtn\(/);
  });
});
