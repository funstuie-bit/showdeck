// Tests for PR #35 (audit/studio-storage): brand storage & sync outcome reporting,
// logo size validation, calendar in-memory fallback, gutter alignment, midnight
// rollover end-time display, stable weekly ICS UIDs, post live flag matching,
// and cleanups.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as brandStore from '../../ui/js/store/brand.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('brandStore.saveWithStatus reports storage and bridge sync outcomes separately (tools33, shell06)', async () => {
  const origStorage = globalThis.localStorage;
  const origFetch = globalThis.fetch;
  const origLoc = globalThis.location;

  let storageBlocked = true;
  let fetchOk = false;
  let fetchCalls = 0;

  globalThis.localStorage = {
    getItem() { return null; },
    setItem() { if (storageBlocked) throw new Error('QuotaExceededError'); },
  };
  globalThis.location = { protocol: 'http:' };
  globalThis.fetch = async () => {
    fetchCalls += 1;
    return { ok: fetchOk };
  };

  try {
    assert.equal(brandStore.MAX_LOGO_CHARS, 400_000);

    // Blocked storage + failed bridge sync
    const r1 = brandStore.saveWithStatus({ name: 'TestChannel' });
    assert.equal(r1.stored, false);
    assert.equal(await r1.syncPromise, false);
    assert.equal(fetchCalls, 1);

    // Working storage + working bridge sync
    storageBlocked = false;
    fetchOk = true;
    const r2 = brandStore.saveWithStatus({ name: 'TestChannel2' });
    assert.equal(r2.stored, true);
    assert.equal(await r2.syncPromise, true);
    assert.equal(fetchCalls, 2);

    // applyRemote writes locally without triggering echo POST
    const remote = brandStore.applyRemote({ name: 'RemoteBrand' });
    assert.equal(remote.name, 'RemoteBrand');
    assert.equal(fetchCalls, 2);

    // applyRemote ignores invalid input
    assert.equal(brandStore.applyRemote(null).name, 'RemoteBrand');
  } finally {
    globalThis.localStorage = origStorage;
    globalThis.fetch = origFetch;
    globalThis.location = origLoc;
  }
});

test('brand.js, calendar.js, post.js & session.js fixes and cleanups verified (tools33/35-39, tools06-09/22, live14)', () => {
  const brandSrc = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'tools', 'brand.js'), 'utf8');
  assert.match(brandSrc, /logoUrl\.length > brandStore\.MAX_LOGO_CHARS/);
  assert.match(brandSrc, /brandStore\.saveWithStatus/);
  assert.match(brandSrc, /syncInputs\(\);\s*renderPreview\(\);/);

  const calSrc = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'tools', 'calendar.js'), 'utf8');
  // tools35: in-memory cache + save status check + preserve form on failure
  assert.match(calSrc, /let entriesCache = null;/);
  assert.match(calSrc, /const saved = saveEntries\(entries\);/);
  assert.match(calSrc, /entry kept in memory \(browser storage blocked\)/);
  // tools37: gutter header spacer & no unconditional translateY(-6px) on .cal-hour
  assert.match(calSrc, /\.cal-gutter-head \{/);
  assert.doesNotMatch(calSrc, /\.cal-hour \{[^}]*transform:\s*translateY\(-6px\)/);
  // tools38: stable weekly series UID/start (no dateOverride suffix)
  assert.doesNotMatch(calSrc, /dateOverride/);
  // tools39: separate end-time formatter that rolls over midnight
  assert.match(calSrc, /function minToEndTime\(min\)/);
  assert.match(calSrc, /total >= 1440 \? ' \(\+1d\)' : ''/);
  // tools07: unused ctx fields removed
  assert.doesNotMatch(calSrc, /previewLabel,\s*rerender/);

  const postSrc = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'tools', 'post.js'), 'utf8');
  // tools36 & tools08: live activeFlagWords used by renderFlags & storage failure surfaced
  assert.match(postSrc, /let activeFlagWords = readFlagWords\(\);/);
  assert.match(postSrc, /findFlags\(caption, activeFlagWords\)/);
  assert.match(postSrc, /flag words applied in memory \(browser storage blocked\)/);
  assert.doesNotMatch(postSrc, /if \(!readFlagWords\(\)\.length\)/);
  // tools09: marked variable removed
  assert.doesNotMatch(postSrc, /let marked = false;/);
  // tools26 preserved: clipboard fallback kept
  assert.match(postSrc, /execCommand\('copy'\)/);

  const sessSrc = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'live', 'session.js'), 'utf8');
  assert.match(sessSrc, /function hasBrandData\(b\)/);
});
