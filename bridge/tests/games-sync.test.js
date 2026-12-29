import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

import { makeStateStore, sanitizeTimer, sanitizeWheel } from '../src/state.js';
import {
  makeSharedDefaults,
  sanitizeWheelSlices,
  formatClock,
  WHEEL_MAX_SLICES,
  WHEEL_LABEL_MAX,
} from '../../ui/js/core/state-defaults.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_DIR = path.resolve(__dirname, '../../ui/js');

describe('PR #33 audit/games — wheel bounds, timer null sentinel & shared defaults', () => {
  it('bridge48: sanitizeTimer and persisted stopped timers preserve explicit null endsAt and explicit 0 rates', () => {
    const t = sanitizeTimer({
      running: false,
      remainingSec: 0,
      endsAt: null,
      secPerFollow: 0,
      secPerSub: 0,
      secPerDiamond: 0,
    });
    assert.equal(t.endsAt, null);
    assert.equal(t.remainingSec, 0);
    assert.equal(t.secPerFollow, 0);
    assert.equal(t.secPerSub, 0);
    assert.equal(t.secPerDiamond, 0);

    // Full disk round-trip through makeStateStore
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'showdeck-timer-'));
    const filePath = path.join(tmpDir, 'showdeck-state.json');
    try {
      const store1 = makeStateStore({ filePath });
      store1.patch({ timer: { running: false, remainingSec: 900, endsAt: null, secPerFollow: 0 } });
      const store2 = makeStateStore({ filePath });
      const reloaded = store2.get();
      assert.equal(reloaded.timer.endsAt, null);
      assert.equal(reloaded.timer.remainingSec, 900);
      assert.equal(reloaded.timer.secPerFollow, 0);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('tools29: wheel sanitisation caps at 16 slices and 40-char labels consistently on UI and bridge', () => {
    const raw = Array.from({ length: 20 }, (_, i) => ({
      label: 'X'.repeat(60) + i,
      weight: i === 0 ? 500 : 2,
      color: '#38bdf8',
    }));
    const uiClean = sanitizeWheelSlices(raw);
    const bridgeClean = sanitizeWheel({ slices: raw }).slices;
    assert.equal(uiClean.length, WHEEL_MAX_SLICES);
    assert.equal(bridgeClean.length, 16);
    assert.equal(uiClean[0].label.length, WHEEL_LABEL_MAX);
    assert.equal(uiClean[0].weight, 100);
    assert.deepEqual(uiClean, bridgeClean);
  });

  it('cross01 & tools05: makeSharedDefaults returns independent objects and formatClock formats HH:MM:SS', () => {
    const a = makeSharedDefaults();
    const b = makeSharedDefaults();
    a.moderation.blockedUsers.push('spam');
    a.highlights.keywords.push('vip');
    assert.deepEqual(b.moderation.blockedUsers, []);
    assert.deepEqual(b.highlights.keywords, []);
    assert.equal(formatClock(0), '00:00:00');
    assert.equal(formatClock(3661), '01:01:01');
    assert.equal(formatClock(-5), '00:00:00');
  });

  it('tools27, tools28, tools29, tools11, display04 verified in games.js, session.js, overlay-live.js & monitor.js', () => {
    const gamesSrc = fs.readFileSync(path.join(UI_DIR, 'tools/games.js'), 'utf8');
    const sessionSrc = fs.readFileSync(path.join(UI_DIR, 'live/session.js'), 'utf8');
    const overlaySrc = fs.readFileSync(path.join(UI_DIR, 'tools/overlay-live.js'), 'utf8');
    const monitorSrc = fs.readFileSync(path.join(UI_DIR, 'tools/monitor.js'), 'utf8');

    // tools27: commit & remove read live s.wheel.slices instead of stale renderSlices closure
    assert.match(gamesSrc, /const commit = \(\) => \{\s*const cur = s\.wheel\.slices \|\| \[\];/);
    assert.match(gamesSrc, /rm\.addEventListener\('click', \(\) => \{\s*const cur = s\.wheel\.slices \|\| \[\];/);
    // tools28: remote updates refresh slices & timer rate inputs unless focused
    assert.match(gamesSrc, /if \(!slicesList\.contains\(document\.activeElement\)\) renderSlices\(\);/);
    assert.match(gamesSrc, /if \(document\.activeElement !== rFollow\.inp\)/);
    // tools29: enforces maxLength & WHEEL_MAX_SLICES in UI + sanitizeWheelSlices in session
    assert.match(gamesSrc, /lbl\.maxLength = WHEEL_LABEL_MAX;/);
    assert.match(gamesSrc, /addSliceBtn\.disabled = slices\.length >= WHEEL_MAX_SLICES;/);
    assert.match(sessionSrc, /sanitizeWheelSlices\(slices\)/);
    // display04: overlay-live reuses readGamesLocal from session.js
    assert.match(sessionSrc, /export function readGamesLocal\(/);
    assert.match(overlaySrc, /readGamesLocal\(\)/);
    assert.equal(/\breadGamesFallback\b/.test(overlaySrc), false);
    // tools05: shared formatClock imported across games, overlay-live, and monitor
    assert.match(gamesSrc, /formatClock/);
    assert.match(overlaySrc, /formatClock/);
    assert.match(monitorSrc, /formatClock\(rem \|\| 0\)/);
  });
});
