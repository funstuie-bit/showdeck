// Tests for PR #32 (audit/overlay): widget URL parser consolidation,
// overlay spotlight centering & deduplication, vertical poll/featured stacking,
// chat max contract (1..60), giftdrop leaderboard pagination, media alert
// timer cancellation, and widget builder non-empty selection guard.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseOverlayOptions, parseWidgetUrl, buildWidgetUrl, WIDGET_NAMES } from '../../ui/js/core/widget-url.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('parseOverlayOptions & parseWidgetUrl share single parse and return exact contracts (core18, core19)', () => {
  assert.deepEqual(WIDGET_NAMES, ['likes', 'follow', 'gift', 'goal', 'featured', 'chat']);

  // Exact 4 keys from parseWidgetUrl
  const core = parseWidgetUrl('?widgets=likes,chat&theme=light&max=60&game=wheel&layout=vertical&safezone=1&chatTheme=neon');
  assert.deepEqual(Object.keys(core).sort(), ['game', 'max', 'theme', 'widgets']);
  assert.deepEqual(core, {
    widgets: ['likes', 'chat'],
    theme: 'light',
    max: 60,
    game: 'wheel',
  });

  // Extended options from parseOverlayOptions
  const ext = parseOverlayOptions('http://127.0.0.1:7777/#/overlay-live?widgets=featured&layout=vertical&safezone=true&chatTheme=minimal&max=1&game=timer#frag');
  assert.deepEqual(ext, {
    widgets: ['featured'],
    theme: 'dark',
    max: 1,
    game: 'timer',
    layout: 'vertical',
    safezone: true,
    chatTheme: 'minimal',
  });

  // Malformed / non-string input returns extended defaults without throwing
  assert.deepEqual(parseOverlayOptions(null), {
    widgets: null,
    theme: 'dark',
    max: 20,
    game: null,
    layout: 'horizontal',
    safezone: false,
    chatTheme: 'cards',
  });

  // Round-trip all 4 games
  for (const g of ['likerace', 'giftdrop', 'wheel', 'timer']) {
    const built = buildWidgetUrl('#/overlay-live', { game: g });
    assert.equal(parseOverlayOptions(built).game, g);
  }
});

test('overlay-live fixes spotlight centering, vertical poll stack, chat max 1..60, board pagination, and alert media timer (display28-33)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'tools', 'overlay-live.js'), 'utf8');

  // display28: both outer and nested media timers cleared on new alert and unmount
  assert.match(src, /clearTimeout\(alertHideTimer\);\s*clearTimeout\(alertMediaTimer\);/);

  // display29: dedicated obs-featured-in animation preserves transform: translateX(-50%) and deduplicates unchanged featured item
  assert.match(src, /@keyframes obs-featured-in[\s\S]*translate:\s*0 0/);
  assert.match(src, /featuredBox\.classList\.add\('obs-featured-in'\)/);
  assert.match(src, /if \(key === lastFeaturedKey && featuredBox\.style\.display !== 'none'\) return;/);

  // display30: vertical poll does not overlap vertical featured comment
  assert.match(src, /\.obs-vertical \.obs-featured \{[^}]*bottom:\s*670px/);
  assert.match(src, /\.obs-vertical \.obs-poll \{[^}]*bottom:\s*920px/);
  assert.match(src, /function updateVerticalStack\(\)/);

  // display32: leaderboard paginates at 10 rows and constrains height
  assert.match(src, /const BOARD_PAGE_SIZE = 10;/);
  assert.match(src, /TOP GIFTERS · \$\{boardPage \+ 1\}\/\$\{totalPages\}/);
  assert.match(src, /\.obs-board \{[^}]*max-height:/);

  // display33: chat limit matches URL contract 1..60 (default 20)
  assert.match(src, /const maxMsgs = Math\.max\(1, Math\.min\(60, Number\(params\.max\) \|\| 20\)\);/);
  assert.doesNotMatch(src, /Math\.max\(3, Math\.min\(12/);
});

test('live.js overlay builder prevents unchecking the final widget (live35)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'tools', 'live.js'), 'utf8');
  assert.match(src, /if \(widgetState\.widgets\.length <= 1\) \{\s*cb\.checked = true;/);
  assert.doesNotMatch(src, /widgetState\.widgets\.length === WIDGET_LABELS\.length \|\| widgetState\.widgets\.length === 0/);
});
