// SHOWDECK Chat Relay — Background Service Worker (Manifest V3).
// Strictly loopback: only posts to http://127.0.0.1:<port>/api/ingest.

let sentCount = 0;
let lastOk = false;
let lastErr = '';

async function getSettings() {
  const data = await chrome.storage.local.get({ enabled: true, port: 7777 });
  const port = Number.isInteger(Number(data.port)) && Number(data.port) > 0 && Number(data.port) <= 65535
    ? Number(data.port)
    : 7777;
  return { enabled: data.enabled !== false, port };
}

async function sendToBridge(ev) {
  const { enabled, port } = await getSettings();
  if (!enabled) return { ok: false, skipped: true };
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'showdeck-ext',
      },
      body: JSON.stringify(ev),
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    sentCount += 1;
    lastOk = true;
    lastErr = '';
    return { ok: true, sentCount };
  } catch (err) {
    lastOk = false;
    lastErr = err && err.message ? err.message : 'Bridge offline';
    return { ok: false, error: lastErr };
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return false;
  if (msg.kind === 'chat-event' && msg.event) {
    sendToBridge(msg.event).then(sendResponse);
    return true;
  }
  if (msg.kind === 'get-status') {
    getSettings().then(async ({ enabled, port }) => {
      let bridgeLive = false;
      try {
        const r = await fetch(`http://127.0.0.1:${port}/api/status`);
        bridgeLive = r.ok;
      } catch {
        bridgeLive = false;
      }
      sendResponse({ enabled, port, sentCount, bridgeLive, lastOk, lastErr });
    });
    return true;
  }
  return false;
});
