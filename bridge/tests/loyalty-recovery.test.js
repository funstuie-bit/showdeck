// Regression tests for PR #17 (audit/loyalty-recovery):
//   - bridge45: protect malformed or unreadable loyalty file from being overwritten on flush/mutations
//   - bridge44: isolate Demo/Mock traffic from persistent real loyalty balances
//   - bridge46: zero-rate gifts still persist & flag changed for leaderboard tie-breakers
//   - tests19: pending onEvent save flushed on shutdown persists to disk

import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { makeLoyaltyStore } from '../src/loyalty.js';
import { makeLoyaltyEngine } from '../../ui/js/core/loyalty-core.js';

test('bridge45: malformed loyalty JSON survives load, events, and flush intact', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sd-loy-corrupt-'));
  const fp = join(dir, 'showdeck-loyalty.json');
  const original = '{ "viewers": [ BROKEN JSON ';
  writeFileSync(fp, original, 'utf8');

  try {
    const store = makeLoyaltyStore({ filePath: fp });
    assert.equal(store.hasLoadError(), true);
    store.onEvent({ type: 'comment', user: 'Alice', text: 'hi' });
    store.adjustPoints('Alice', 50);
    store.flush();
    assert.equal(readFileSync(fp, 'utf8'), original);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('bridge45: unreadable loyalty file survives load and flush intact', () => {
  if (process.platform === 'win32' || process.getuid?.() === 0) return;
  const dir = mkdtempSync(join(tmpdir(), 'sd-loy-perm-'));
  const fp = join(dir, 'showdeck-loyalty.json');
  const original = JSON.stringify({ viewers: [{ user: 'Protected', points: 999 }] });
  writeFileSync(fp, original, 'utf8');
  chmodSync(fp, 0o000);

  try {
    const store = makeLoyaltyStore({ filePath: fp });
    assert.equal(store.hasLoadError(), true);
    store.flush();
    chmodSync(fp, 0o600);
    assert.equal(readFileSync(fp, 'utf8'), original);
  } finally {
    try { chmodSync(fp, 0o600); } catch { /* ignore */ }
    rmSync(dir, { recursive: true, force: true });
  }
});

test('bridge46: zero-rate gift sets changed=true and persists updated tie-breaker order', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sd-loy-zero-'));
  const fp = join(dir, 'showdeck-loyalty.json');
  try {
    const store = makeLoyaltyStore({ filePath: fp });
    store.setConfig({ pointsPerDiamond: 0 });
    store.adjustPoints('Alice', 100);
    store.adjustPoints('Bob', 100);
    assert.equal(store.snapshot(10).topViewers[0].user, 'Alice');

    const res = store.onEvent({ type: 'gift', user: 'Bob', gift: 'rose', diamonds: 5 });
    assert.equal(res.earned, 0);
    assert.equal(res.changed, true);
    assert.equal(store.snapshot(10).topViewers[0].user, 'Bob');

    // Flushing pending save persists Bob's diamond tie-breaker
    store.flush();
    const reloaded = makeLoyaltyStore({ filePath: fp });
    assert.equal(reloaded.snapshot(10).topViewers[0].user, 'Bob');
    assert.equal(reloaded.snapshot(10).topViewers[0].diamonds, 5);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('tests19: pending onEvent save is flushed to disk before shutdown', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sd-loy-flush-'));
  const fp = join(dir, 'showdeck-loyalty.json');
  try {
    const store = makeLoyaltyStore({ filePath: fp });
    store.onEvent({ type: 'follow', user: 'PendingUser' });
    // Flush immediately before 1500ms debounce timer fires
    assert.equal(store.flush(), true);
    const reloaded = makeLoyaltyStore({ filePath: fp });
    assert.equal(reloaded.snapshot(10).topViewers[0].user, 'PendingUser');
    assert.equal(reloaded.snapshot(10).topViewers[0].points, 50);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('bridge44: Demo Mode traffic stays isolated from real persisted loyalty balances', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sd-loy-demo-'));
  const fp = join(dir, 'showdeck-loyalty.json');
  const seed = makeLoyaltyEngine({});
  seed.adjustPoints('RealViewer', 420, 'tiktok');
  writeFileSync(fp, JSON.stringify(seed.serialize(), null, 2) + '\n', 'utf8');

  const port = 17800 + Math.floor(Math.random() * 1000);
  const child = spawn(process.execPath, [
    'bridge/src/index.js',
    '--mock',
    '--mock-rate', '25',
    '--no-open',
    '--port', String(port),
    '--data-dir', dir,
  ], { stdio: 'ignore' });

  try {
    const deadline = Date.now() + 5000;
    let status = null;
    while (Date.now() < deadline) {
      try {
        const r = await fetch(`http://127.0.0.1:${port}/api/status`);
        if (r.ok) { status = await r.json(); break; }
      } catch { /* wait */ }
      await new Promise((r) => setTimeout(r, 80));
    }
    assert.ok(status, 'bridge started');
    // Let mock emit events
    await new Promise((r) => setTimeout(r, 400));

    // Switch back to Standby and request clean shutdown
    await fetch(`http://127.0.0.1:${port}/api/connect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'showdeck' },
      body: JSON.stringify({ mode: 'idle' }),
    });
    await fetch(`http://127.0.0.1:${port}/shutdown`, {
      method: 'POST',
      headers: { 'X-Requested-With': 'showdeck' },
    });
    await new Promise((resolve) => child.once('exit', resolve));

    const reloaded = makeLoyaltyStore({ filePath: fp });
    const snap = reloaded.snapshot(50);
    assert.equal(snap.totalViewers, 1);
    assert.equal(snap.topViewers[0].user, 'RealViewer');
    assert.equal(snap.topViewers[0].points, 420);
  } finally {
    try { child.kill('SIGKILL'); } catch { /* ignore */ }
    rmSync(dir, { recursive: true, force: true });
  }
});
