// SHOWDECK — Disk-backed Viewer Loyalty Store (showdeck-loyalty.json).
// Wraps ui/js/core/loyalty-core.js with throttled persistence so viewers keep
// their points, ranks, and redemption history across restarts and streams.

import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { makeLoyaltyEngine } from '../../ui/js/core/loyalty-core.js';

export function makeLoyaltyStore({ filePath } = {}) {
  let initial = {};
  let loadFailed = false;
  let loadError = null;

  if (filePath && existsSync(filePath)) {
    try {
      const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('loyalty file root must be a JSON object');
      }
      initial = parsed;
    } catch (err) {
      loadFailed = true;
      loadError = err && err.message ? err.message : String(err);
      initial = {};
      console.warn(`[loyalty] could not load ${filePath} (${loadError}) — refusing to overwrite original file`);
    }
  }

  const engine = makeLoyaltyEngine(initial);
  let saveTimer = null;
  let dirty = false;

  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (!filePath || loadFailed) return false;
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    try {
      writeFileSync(tmpPath, JSON.stringify(engine.serialize(), null, 2) + '\n', 'utf8');
      renameSync(tmpPath, filePath);
      dirty = false;
      return true;
    } catch {
      // non-fatal disk write error — keep dirty so a later flush can retry
      return false;
    }
  }

  function scheduleSave() {
    if (!filePath || loadFailed || saveTimer) return;
    saveTimer = setTimeout(saveNow, 1500);
  }

  function flush() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (!dirty || loadFailed) return false;
    return saveNow();
  }

  return {
    onEvent(ev, now = Date.now()) {
      const res = engine.onEvent(ev, now);
      if (res.changed || res.earned > 0 || res.redemption || res.rankUp) {
        dirty = true;
        scheduleSave();
      }
      return res;
    },
    adjustPoints(user, delta, platform) {
      const v = engine.adjustPoints(user, delta, platform);
      if (v) {
        dirty = true;
        saveNow();
      }
      return v;
    },
    redeem(user, rewardIdOrName) {
      const out = engine.redeem(user, rewardIdOrName);
      if (out.ok) {
        dirty = true;
        saveNow();
      }
      return out;
    },
    setConfig(patch) {
      const cfg = engine.setConfig(patch);
      dirty = true;
      saveNow();
      return cfg;
    },
    resetViewers() {
      engine.resetViewers();
      dirty = true;
      saveNow();
    },
    snapshot: engine.snapshot,
    flush,
    hasLoadError: () => loadFailed,
    getLoadError: () => loadError,
  };
}
