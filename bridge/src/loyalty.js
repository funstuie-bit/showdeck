// SHOWDECK — Disk-backed Viewer Loyalty Store (showdeck-loyalty.json).
// Wraps ui/js/core/loyalty-core.js with throttled persistence so viewers keep
// their points, ranks, and redemption history across restarts and streams.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { makeLoyaltyEngine } from '../../ui/js/core/loyalty-core.js';

export function makeLoyaltyStore({ filePath } = {}) {
  let initial = {};
  if (filePath && existsSync(filePath)) {
    try {
      initial = JSON.parse(readFileSync(filePath, 'utf8'));
    } catch {
      initial = {};
    }
  }

  const engine = makeLoyaltyEngine(initial);
  let saveTimer = null;

  function saveNow() {
    if (!filePath) return;
    clearTimeout(saveTimer);
    saveTimer = null;
    try {
      writeFileSync(filePath, JSON.stringify(engine.serialize(), null, 2) + '\n', 'utf8');
    } catch {
      // non-fatal disk write error
    }
  }

  function scheduleSave() {
    if (!filePath || saveTimer) return;
    saveTimer = setTimeout(saveNow, 1500);
  }

  return {
    onEvent(ev, now = Date.now()) {
      const res = engine.onEvent(ev, now);
      if (res.earned > 0 || res.redemption || res.rankUp) scheduleSave();
      return res;
    },
    adjustPoints(user, delta, platform) {
      const v = engine.adjustPoints(user, delta, platform);
      saveNow();
      return v;
    },
    redeem(user, rewardIdOrName) {
      const out = engine.redeem(user, rewardIdOrName);
      if (out.ok) saveNow();
      return out;
    },
    setConfig(patch) {
      const cfg = engine.setConfig(patch);
      saveNow();
      return cfg;
    },
    resetViewers() {
      engine.resetViewers();
      saveNow();
    },
    snapshot(limit = 50) {
      return engine.snapshot(limit);
    },
    flush: saveNow,
  };
}
