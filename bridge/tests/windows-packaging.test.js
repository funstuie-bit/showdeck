import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');

describe('PR #27 audit/windows — Windows installer, launcher & release ZIP consistency', () => {
  it('pack13: install.windows.ps1 resolves repo root, validates before replacing, and supports showdeck.exe + bridge/', () => {
    const src = fs.readFileSync(path.join(ROOT, 'scripts/install.windows.ps1'), 'utf8');
    assert.match(src, /\$parentDir = Split-Path -Parent \$scriptDir/);
    assert.match(src, /Test-Path \(Join-Path \$parentDir 'ui'\)/);
    assert.match(src, /Existing install was left untouched/);
    assert.match(src, /showdeck\.exe/);
    assert.match(src, /showdeck-windows-x64\.exe/);
    assert.match(src, /\$stage = "\$dest\.staging"/);
    // Validation must occur before any Remove-Item on $dest
    const validatePos = src.indexOf('Incomplete SHOWDECK source');
    const removeDestPos = src.indexOf('Remove-Item -Recurse -Force $dest');
    assert.ok(validatePos > 0 && removeDestPos > validatePos);
  });

  it('pack13 & pack14: run.windows.ps1 resolves parent root, checks showdeck.exe, and starts in Standby (no forced --mock)', () => {
    const src = fs.readFileSync(path.join(ROOT, 'scripts/run.windows.ps1'), 'utf8');
    assert.match(src, /\$parentDir = Split-Path -Parent \$scriptDir/);
    assert.match(src, /Join-Path \$appDir 'showdeck\.exe'/);
    assert.match(src, /Join-Path \$appDir 'showdeck-windows-x64\.exe'/);
    assert.equal(/--mock/.test(src), false, 'run.windows.ps1 must not force --mock on fresh installs');
  });

  it('pack14: release.yml Start SHOWDECK.bat launches in Standby instead of forcing --mock', () => {
    const yml = fs.readFileSync(path.join(ROOT, '.github/workflows/release.yml'), 'utf8');
    const batSection = yml.slice(yml.indexOf('Start SHOWDECK.bat') - 300, yml.indexOf('Start SHOWDECK.bat') + 50);
    assert.equal(/--mock/.test(batSection), false, 'Start SHOWDECK.bat must not pass --mock');
    assert.match(batSection, /showdeck\.exe/);
  });

  it('pack19 & pack11: showdeck.iss version matches bridge VERSION and keeps --ui-dir shortcut', () => {
    const bridgeSrc = fs.readFileSync(path.join(ROOT, 'bridge/src/index.js'), 'utf8');
    const verMatch = bridgeSrc.match(/APP_VERSION = '([^']+)'/);
    assert.ok(verMatch, 'bridge APP_VERSION found');
    const iss = fs.readFileSync(path.join(ROOT, 'packaging/windows/showdeck.iss'), 'utf8');
    assert.match(iss, new RegExp(`#define MyAppVersion "${verMatch[1].replace(/\./g, '\\.')}"`));
    assert.match(iss, /AppVersion=\{#MyAppVersion\}/);
    assert.match(iss, /OutputBaseFilename=SHOWDECK-\{#MyAppVersion\}-windows-x64-Setup/);
    assert.match(iss, /--ui-dir/);
  });
});
