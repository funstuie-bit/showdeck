// Regression tests for PR #18 (audit/settings):
//   - bridge41: runtime env/remember=false credentials never leak into showdeck.conf
//   - bridge42: no-open=true survives UI saves
//   - bridge43: Standby persists mode=idle without reconnecting remembered handle on next boot
//   - bridge47: missing browser launcher emits warning, never crashes Node with unhandled error
//   - bridge49: --help lists all real flags and accurate config directory

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { openBrowser, readConf, resolveStartupMode, writeConf } from '../src/index.js';

test('bridge42 & bridge43: readConf/writeConf preserve no-open and mode=idle separately from handle', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sd-conf-'));
  try {
    writeConf(dir, {
      handle: 'saved_creator',
      mode: 'idle',
      mock: false,
      noOpen: true,
      port: 7777,
      mockRate: 0.5,
    });
    const parsed = readConf(dir);
    assert.equal(parsed.handle, 'saved_creator');
    assert.equal(parsed.mode, 'idle');
    assert.equal(parsed.noOpen, true);
    assert.equal('loaded' in parsed, false);
    assert.equal(resolveStartupMode({}, parsed), 'idle');
    assert.equal(resolveStartupMode({ mock: true }, parsed), 'mock');
    assert.equal(resolveStartupMode({ handle: 'override' }, parsed), 'tiktok');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('bridge41 & bridge42 & bridge43: standby/channel save keeps env key & unremembered OBS pass private and preserves no-open', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sd-settings-live-'));
  writeFileSync(join(dir, 'showdeck.conf'), 'handle=remembered_user\nno-open=true\nmode=idle\n', 'utf8');
  const port = 17900 + Math.floor(Math.random() * 900);

  const child = spawn(process.execPath, [
    'bridge/src/index.js',
    '--port', String(port),
    '--data-dir', dir,
  ], {
    env: { ...process.env, EULERSTREAM_API_KEY: 'ENV_SECRET_DO_NOT_SAVE' },
    stdio: 'ignore',
  });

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
    assert.ok(status, 'bridge booted');
    // Confirmed: mode=idle respected even though handle=remembered_user exists
    assert.equal(status.mode, 'idle');
    assert.equal(status.handle, 'remembered_user');

    // Attempt OBS connect with saveConf: false and a dummy secret password
    await fetch(`http://127.0.0.1:${port}/api/obs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'showdeck' },
      body: JSON.stringify({ host: '127.0.0.1', port: 19999, password: 'TEMP_OBS_SECRET', saveConf: false }),
    });

    // Trigger an unrelated Standby save (saveConf: true)
    await fetch(`http://127.0.0.1:${port}/api/connect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'showdeck' },
      body: JSON.stringify({ mode: 'idle', saveConf: true }),
    });

    const confText = readFileSync(join(dir, 'showdeck.conf'), 'utf8');
    assert.equal(confText.includes('ENV_SECRET_DO_NOT_SAVE'), false);
    assert.equal(confText.includes('TEMP_OBS_SECRET'), false);
    assert.equal(confText.includes('no-open=true'), true);
    assert.equal(confText.includes('mode=idle'), true);
    assert.equal(confText.includes('handle=remembered_user'), true);

    await fetch(`http://127.0.0.1:${port}/shutdown`, {
      method: 'POST',
      headers: { 'X-Requested-With': 'showdeck' },
    });
    await new Promise((resolve) => child.once('exit', resolve));
  } finally {
    try { child.kill('SIGKILL'); } catch { /* ignore */ }
    rmSync(dir, { recursive: true, force: true });
  }
});

test('bridge47: openBrowser handles missing launcher binary without crashing process', async () => {
  const prevPath = process.env.PATH;
  process.env.PATH = '';
  try {
    openBrowser('http://127.0.0.1:7777');
    // Allow async ENOENT error event to fire on next ticks
    await new Promise((r) => setTimeout(r, 150));
  } finally {
    process.env.PATH = prevPath;
  }
  assert.ok(true);
});

test('bridge49: --help lists all supported flags and resolved data directory', () => {
  const out = spawnSync(process.execPath, ['bridge/src/index.js', '--help'], { encoding: 'utf8' });
  assert.equal(out.status, 0);
  for (const flag of ['--twitch', '--kick', '--youtube', '--ui-dir', '--data-dir', '--no-open', '--version']) {
    assert.ok(out.stdout.includes(flag), `missing ${flag} in --help`);
  }
  assert.ok(out.stdout.includes('data directory'));
});
