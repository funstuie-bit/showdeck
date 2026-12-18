const enabledCb = document.getElementById('enabled-cb');
const portIn = document.getElementById('port-in');
const pill = document.getElementById('bridge-pill');
const sentEl = document.getElementById('sent-count');

function refresh() {
  chrome.runtime.sendMessage({ kind: 'get-status' }, (res) => {
    if (!res) return;
    enabledCb.checked = res.enabled !== false;
    portIn.value = String(res.port || 7777);
    sentEl.textContent = String(res.sentCount || 0);
    pill.textContent = res.bridgeLive ? 'SHOWDECK live' : 'Bridge offline';
    pill.className = 'pill ' + (res.bridgeLive ? 'ok' : 'err');
  });
}

enabledCb.addEventListener('change', () => {
  chrome.storage.local.set({ enabled: enabledCb.checked }, refresh);
});

portIn.addEventListener('change', () => {
  const p = Number(portIn.value) || 7777;
  chrome.storage.local.set({ port: p }, refresh);
});

refresh();
