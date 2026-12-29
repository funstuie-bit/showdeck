// Tests for PR #39 (audit/safety): IPv4/IPv6/wildcard lsof parsing, report
// path beside script, byte-identical distributed copies, and accurate UI claims.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('scripts/safety-check.unix.sh and ui/files/safety-check.unix.sh are byte-identical and valid sh (pack10)', () => {
  const a = fs.readFileSync(path.join(ROOT, 'scripts', 'safety-check.unix.sh'));
  const b = fs.readFileSync(path.join(ROOT, 'ui', 'files', 'safety-check.unix.sh'));
  assert.ok(a.equals(b), 'unix safety scripts must remain byte-identical');

  const wa = fs.readFileSync(path.join(ROOT, 'scripts', 'safety-check.windows.ps1'));
  const wb = fs.readFileSync(path.join(ROOT, 'ui', 'files', 'safety-check.windows.ps1'));
  assert.ok(wa.equals(wb), 'windows safety scripts must remain byte-identical');

  execFileSync('/bin/sh', ['-n', path.join(ROOT, 'scripts', 'safety-check.unix.sh')]);
});

test('safety-check.unix.sh parses IPv4, bracketed IPv6, and wildcard fixtures and writes beside script (pack18, tools47)', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'showdeck-safety-test-'));
  const scriptDir = path.join(tmpDir, 'bin');
  const otherCwd = path.join(tmpDir, 'elsewhere');
  const fakeBin = path.join(tmpDir, 'fakebin');
  fs.mkdirSync(scriptDir);
  fs.mkdirSync(otherCwd);
  fs.mkdirSync(fakeBin);

  try {
    const scriptCopy = path.join(scriptDir, 'safety-check.unix.sh');
    fs.copyFileSync(path.join(ROOT, 'scripts', 'safety-check.unix.sh'), scriptCopy);

    // Stub uname (Darwin) and lsof with IPv4, bracketed IPv6 loopback, bracketed IPv6 LAN risk, and wildcard risk
    fs.writeFileSync(path.join(fakeBin, 'uname'), '#!/bin/sh\necho Darwin\n', { mode: 0o755 });
    fs.writeFileSync(path.join(fakeBin, 'lsof'), `#!/bin/sh
cat <<'EOF'
COMMAND   PID USER   FD   TYPE DEVICE SIZE/OFF NODE NAME
node      101 user   10u  IPv4 0x1    0t0      TCP  127.0.0.1:7777 (LISTEN)
node      102 user   11u  IPv6 0x2    0t0      TCP  [::1]:7777 (LISTEN)
exposed   103 user   12u  IPv6 0x3    0t0      TCP  [2001:db8::1]:7777 (LISTEN)
obs       104 user   13u  IPv4 0x4    0t0      TCP  *:4455 (LISTEN)
vnc       105 user   14u  IPv6 0x5    0t0      TCP  [::]:5900 (LISTEN)
EOF
`, { mode: 0o755 });

    const out = execFileSync('/bin/sh', [scriptCopy], {
      cwd: otherCwd,
      env: { ...process.env, PATH: `${fakeBin}:${process.env.PATH}` },
      encoding: 'utf8',
    });

    const expectedReport = path.join(scriptDir, 'showdeck-safety-report.html');
    const wrongReport = path.join(otherCwd, 'showdeck-safety-report.html');
    assert.ok(fs.existsSync(expectedReport), 'report must be written beside the script');
    assert.ok(!fs.existsSync(wrongReport), 'report must NOT be written in arbitrary cwd');
    assert.match(out, new RegExp(expectedReport.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

    const html = fs.readFileSync(expectedReport, 'utf8');
    // 127.0.0.1:7777 -> FINE
    assert.match(html, /<tr><td class="FINE">FINE<\/td><td>127\.0\.0\.1<\/td><td>7777<\/td><td>node<\/td><\/tr>/);
    // [::1]:7777 -> FINE with clean port 7777
    assert.match(html, /<tr><td class="FINE">FINE<\/td><td>::1<\/td><td>7777<\/td><td>node<\/td><\/tr>/);
    // [2001:db8::1]:7777 -> RISK with clean port 7777
    assert.match(html, /<tr><td class="RISK">RISK<\/td><td>2001:db8::1<\/td><td>7777<\/td><td>exposed<\/td><\/tr>/);
    // *:4455 -> RISK
    assert.match(html, /<tr><td class="RISK">RISK<\/td><td>0\.0\.0\.0 \(all interfaces\)<\/td><td>4455<\/td><td>obs<\/td><\/tr>/);
    // [::]:5900 -> RISK
    assert.match(html, /<tr><td class="RISK">RISK<\/td><td>:: \(all interfaces\)<\/td><td>5900<\/td><td>vnc<\/td><\/tr>/);
    assert.match(html, /3 risk-classified listener\(s\) found/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('ui/js/tools/safety.js accurately reflects bridge checks and drops unused return from p() (tools48, tools10)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'ui', 'js', 'tools', 'safety.js'), 'utf8');
  assert.doesNotMatch(src, /re-reads its own socket/);
  assert.doesNotMatch(src, /records the source of anything that connects/);
  assert.match(src, /before listening, the bridge validates/);
  assert.doesNotMatch(src, /parent\.appendChild\(e\);\s*return e;/);
});
