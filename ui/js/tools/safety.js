// BACKSTAGE - Safety (Phase 7)
// Instructions plus downloads for the port-check scripts, plus the
// trust copy: everything here is plain text you can read first.

import { registerTool, emitStatus } from '../main.js';

const style = document.createElement('style');
style.id = 'safety-styles';
style.textContent = `
  .saf-wrap { display: grid; gap: 18px; max-width: 860px; }
  .saf-card { background: #17181b; border: 1px solid #2a2c31; border-radius: 10px; padding: 18px 20px; }
  .saf-card h2 { font-size: 15px; margin: 0 0 10px; color: #f0f0f0; letter-spacing: .02em; }
  .saf-card p, .saf-card li { color: #b9bcc2; font-size: 13.5px; line-height: 1.55; margin: 6px 0; }
  .saf-card code { background: #0d0e10; border: 1px solid #2a2c31; border-radius: 4px; padding: 1px 6px; font-size: 12.5px; color: #d7dae0; }
  .saf-btn { background: #2a2c31; color: #e8e8e8; border: 1px solid #3a3d43; border-radius: 6px; padding: 8px 14px; font-size: 13px; cursor: pointer; }
  .saf-btn:hover { background: #32353b; }
  .saf-green { color: #7dd87d; font-weight: 600; }
  .saf-amber { color: #ffd166; font-weight: 600; }
  .saf-red { color: #ff6b6b; font-weight: 600; }
  .saf-logos { display: flex; gap: 10px; margin-top: 12px; flex-wrap: wrap; }
`;

function card(title) {
  const c = document.createElement('div');
  c.className = 'saf-card';
  const h = document.createElement('h2');
  h.textContent = title;
  c.appendChild(h);
  return c;
}

function p(parent, html) {
  const e = document.createElement('p');
  e.innerHTML = html;
  parent.appendChild(e);
  return e;
}

// Fetch a file the bridge serves and trigger a save dialog with its name.
function downloadBtn(label, url, name) {
  const b = document.createElement('button');
  b.className = 'saf-btn';
  b.textContent = label;
  b.addEventListener('click', async () => {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(r.status);
      const text = await r.text();
      const blob = new Blob([text], { type: 'text/plain' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      URL.revokeObjectURL(a.href);
      emitStatus('downloaded ' + name, 'ok');
    } catch (err) {
      emitStatus('could not fetch ' + url + ' (bridge running?)', 'err');
    }
  });
  return b;
}

registerTool('safety', {
  title: 'Safety',
  group: 'PROTECT',
  mount(el) {
    if (!document.getElementById('safety-styles')) document.head.appendChild(style);

    const wrap = document.createElement('div');
    wrap.className = 'saf-wrap';

    // -- what this is ------------------------------------------------------
    const c1 = card('What the safety check does');
    p(c1, 'It lists every TCP port your machine is listening on and sorts them into three classes:');
    const ul = document.createElement('ul');
    ul.innerHTML = `
      <li><span class="saf-green">FINE</span> — loopback only (<code>127.0.0.1</code>). Other machines on your network cannot reach it. The BACKSTAGE bridge binds this way, on purpose, and refuses to start otherwise.</li>
      <li><span class="saf-amber">CHECK</span> — listening on a real network interface. Usually fine and often deliberate (file sharing, printers, games), but now you know it is there.</li>
      <li><span class="saf-red">RISK</span> — a remote-control or tool port that should never face your LAN: RDP (3389), VNC (5900), OBS WebSocket (4455), the BACKSTAGE bridge (7777).</li>`;
    c1.appendChild(ul);

    // -- the scripts --------------------------------------------------------
    const c2 = card('Run the check');
    p(c2, 'Pick your platform. The script writes <code>backstage-safety-report.html</code> next to itself; open it in any browser.');
    const row = document.createElement('div');
    row.className = 'saf-logos';
    row.appendChild(downloadBtn('Download .sh (macOS / Linux)', 'files/safety-check.unix.sh', 'safety-check.unix.sh'));
    row.appendChild(downloadBtn('Download .ps1 (Windows)', 'files/safety-check.windows.ps1', 'safety-check.windows.ps1'));
    c2.appendChild(row);
    p(c2, 'Or run it straight from your BACKSTAGE folder: <code>sh scripts/safety-check.unix.sh</code> on Mac/Linux, <code>powershell -ExecutionPolicy Bypass -File scripts\\safety-check.windows.ps1</code> on Windows.');

    // -- trust --------------------------------------------------------------
    const c3 = card('Read it before you run it (please)');
    p(c3, 'Both scripts are plain text. Open them in any editor first. No network calls, no writes outside the one report file, no admin rights needed. If a download site ever hands you a version of these that does more than listen-and-report, that version did not come from us.');

    // -- second machine -----------------------------------------------------
    const c4 = card('The honest test');
    p(c4, 'A port listed as FINE or CHECK on this machine is not proof by itself. The real test: from a second device on your network (phone on the same Wi-Fi works), try to reach this machine on the RISK ports. If something answers there, that is the thing to close. The report tells you what to aim at; the scan from outside tells you the truth.');

    // -- bridge self-check --------------------------------------------------
    const c5 = card('What the bridge checks at every start');
    const ul2 = document.createElement('ul');
    ul2.innerHTML = `
      <li>Hard loopback gate: the listener binds <code>127.0.0.1</code> only. Any attempt to widen that aborts the process before it listens.</li>
      <li>Bind tripwire: after listening starts, the bridge re-reads its own socket and aborts if the bind is not exactly loopback.</li>
      <li>Every connection is expected to come from your own machine; the log records the source of anything that connects.</li>`;
    c5.appendChild(ul2);
    p(c5, 'You do not need to trust this list. Run the port check with the bridge running: the bridge line should read <span class="saf-green">FINE</span> on <code>127.0.0.1</code>. If it ever shows anything else, that is a bug report, not a configuration option.');

    wrap.append(c1, c2, c3, c4, c5);
    el.appendChild(wrap);
    emitStatus('safety check ready', 'ok');
  },
});
