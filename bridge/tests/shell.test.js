// Tests for PR #36 (audit/shell): shutdown error handling, light-mode heading
// contrast, tool unmount disposers (brand/analytics/games), hoisted bridge
// shutdown, and shell cleanups.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('main.js checks r.ok on global Quit shutdown and preserves route fallback & cleanups (shell13, shell02-05, shell09, shell16-17)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'main.js'), 'utf8');
  assert.match(src, /const r = await fetch\('\/shutdown', \{ method: 'POST', headers: \{ 'X-Requested-With': 'showdeck' \} \}\);\s*ok = Boolean\(r && r\.ok\);/);
  assert.match(src, /if \(!ok\) \{\s*armed = false;\s*quitBtn\.disabled = false;/);
  assert.doesNotMatch(src, /dataset\.wired/);
  assert.doesNotMatch(src, /no build step, no network/);
  assert.match(src, /This page could not be loaded/); // shell16 updated copy
  assert.match(src, /if \(!root\.isConnected\) \{ offS\(\); return; \}/); // shell17 preserved
});

test('app.css uses theme-aware shutdown heading color and drops unused --border-hi (shell14, shell01)', () => {
  const css = fs.readFileSync(path.join(ROOT, 'ui', 'css', 'app.css'), 'utf8');
  assert.match(css, /\.shutdown-card h2 \{[^}]*color:\s*var\(--text-strong\)/);
  assert.doesNotMatch(css, /--border-hi/);
});

test('brand, analytics & games return unmount cleanup disposers (tools46)', () => {
  const brand = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'tools', 'brand.js'), 'utf8');
  assert.match(brand, /return \(\) => offBrand\(\);/);

  const analytics = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'tools', 'analytics.js'), 'utf8');
  assert.match(analytics, /return \(\) => off\(\);/);

  const games = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'tools', 'games.js'), 'utf8');
  assert.match(games, /return \(\) => \{\s*clearInterval\(clockInterval\);\s*off\(\);\s*\};/);
});

test('bridge/src/index.js hoists shared shutdown() for UI and signal handlers (bridge08)', () => {
  const idx = fs.readFileSync(path.join(ROOT, 'bridge', 'src', 'index.js'), 'utf8');
  assert.match(idx, /onShutdown\(\) \{\s*console\.log\([^)]+\);\s*shutdown\(\);\s*\}/);
  assert.match(idx, /function shutdown\(\) \{/);
});
