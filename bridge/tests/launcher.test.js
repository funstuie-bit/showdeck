// Tests for PR #38 (audit/launcher): macOS native launcher custom port support,
// readiness loop deduplication, packaging comments, and .gitignore accuracy.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('ShowdeckLauncher.m reads custom port from showdeck.conf and simplifies readiness/focus (pack15, pack03-05)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'packaging', 'macos', 'ShowdeckLauncher.m'), 'utf8');
  assert.match(src, /resolveConfiguredPort/);
  assert.match(src, /showdeck\.conf/);
  assert.match(src, /\[self studioURL\]/);
  assert.match(src, /\[self monitorURL\]/);
  assert.match(src, /\[self statusURL\]/);
  assert.doesNotMatch(src, /kStudioURL|kMonitorURL|kStatusURL/);
  // pack04: single post-loop dispatch after break
  assert.match(src, /if \(\[strongSelf isBridgeAlive:0\.25\]\) break;/);
  // pack05: direct message send to self.mainWindow
  assert.match(src, /\[self\.mainWindow makeKeyAndOrderFront:nil\];/);
  assert.doesNotMatch(src, /if \(self\.mainWindow\) \{\s*\[self\.mainWindow makeKeyAndOrderFront:nil\];/);
});

test('scripts/package.sh and .gitignore documentation match shipped artifacts (pack01, pack02)', () => {
  const pkg = fs.readFileSync(path.join(ROOT, 'scripts', 'package.sh'), 'utf8');
  assert.doesNotMatch(pkg, /\.dmg \+ \.zip/);
  assert.doesNotMatch(pkg, /clicking Dock opens/);

  const gi = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  assert.doesNotMatch(gi, /showdeck\.conf\.example/);
  assert.match(gi, /^showdeck\.conf$/m);
});
