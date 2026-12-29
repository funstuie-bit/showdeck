import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { classifyHighlight } from '../../ui/js/core/highlights-core.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_DIR = path.resolve(__dirname, '../../ui/js');

describe('PR #30 audit/producer — cue/spotlight error handling, live form refresh & cleanups', () => {
  it('live36 & live37: session.js checks HTTP responses for cues and spotlight before mutating state', () => {
    const sessionSrc = fs.readFileSync(path.join(UI_DIR, 'live/session.js'), 'utf8');
    assert.match(sessionSrc, /async function postState\(/);
    assert.match(sessionSrc, /if \(res\.status !== 204 && !res\.ok\)/);
    assert.match(sessionSrc, /export async function sendProducerCue\(/);
    assert.match(sessionSrc, /if \(!res\.ok\) \{\s*addActionLog\('cue failed/);
    assert.match(sessionSrc, /export async function clearProducerCue\(/);
    // clearFeatured must await DELETE and check HTTP status BEFORE clearing featuredHideTimer & state.featured
    const cfBlock = sessionSrc.slice(sessionSrc.indexOf('export async function clearFeatured('), sessionSrc.indexOf('export async function sendProducerCue('));
    const fetchPos = cfBlock.indexOf("fetch('/featured'");
    const clearTimerPos = cfBlock.indexOf('clearTimeout(featuredHideTimer)');
    assert.ok(fetchPos > 0 && clearTimerPos > fetchPos, 'clearTimeout must happen after successful DELETE');
    // Exclusions live21, live08, live23 preserved
    assert.match(sessionSrc, /case 'keys': return 'keys \(disabled\)';/);
    assert.match(sessionSrc, /export function setGoalTarget\(/);
    assert.match(sessionSrc, /blocked: cooldown/);
  });

  it('live34, live36, live37 & cleanups verified in live.js and monitor.js', () => {
    const liveSrc = fs.readFileSync(path.join(UI_DIR, 'tools/live.js'), 'utf8');
    const monitorSrc = fs.readFileSync(path.join(UI_DIR, 'tools/monitor.js'), 'utf8');

    // live34: moderation & TTS controls refresh in renderAll when unfocused
    assert.match(liveSrc, /if \(document\.activeElement !== wordsIn\)/);
    assert.match(liveSrc, /if \(document\.activeElement !== hideSecIn\)/);
    assert.match(liveSrc, /if \(document\.activeElement !== voiceSel\)/);
    assert.match(liveSrc, /if \(document\.activeElement !== rateIn\)/);
    assert.match(liveSrc, /if \(document\.activeElement !== pitchIn\)/);
    assert.match(liveSrc, /if \(document\.activeElement !== customTtsIn\)/);

    // live36: distinguishes local preview vs bridge receipt and reports cue failures
    assert.match(liveSrc, /Local preview cue/);
    assert.match(liveSrc, /Sent to Creator Monitor/);
    assert.match(liveSrc, /cue failed:/);

    // live37: spotlight & media delete surface errors; monitor checks DELETE response before hiding
    assert.match(liveSrc, /could not hide featured comment:/);
    assert.match(liveSrc, /could not spotlight comment:/);
    assert.match(liveSrc, /could not delete media:/);
    assert.match(monitorSrc, /async function dismissPinned\(\)/);
    assert.match(monitorSrc, /if \(res\.status !== 204 && !res\.ok\) throw new Error/);

    // Cleanups live01, live02, live03, live09, live10, live11
    assert.equal(/\.live-more-box/.test(liveSrc), false);
    assert.equal(/\.live-2col/.test(liveSrc), false);
    assert.equal(/\bidleBtn\b/.test(liveSrc), false);
    assert.equal(/statCard\('shares'/.test(liveSrc), false);
    assert.match(liveSrc, /function buildTabGroup\(/);
    assert.match(liveSrc, /async function submitCue\(/);
    assert.match(liveSrc, /function makeAutoRevertSecInput\(/);
  });

  it('core15: classifyHighlight handles null/disabled cleanly and returns fresh objects', () => {
    const a = classifyHighlight(null);
    const b = classifyHighlight({ type: 'comment', text: 'hello?' }, { enabled: false });
    assert.deepEqual(a, { highlighted: false, reasons: [], matchedKeyword: null });
    assert.deepEqual(b, { highlighted: false, reasons: [], matchedKeyword: null });
    assert.notEqual(a.reasons, b.reasons);
  });
});
