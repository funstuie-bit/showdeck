// SHOWDECK Chat Relay — Multi-Platform Live Chat Observer.
// Watches DOM chat feeds on Instagram Live, Facebook Live, Rumble, YouTube Live,
// Twitch, and Kick tabs and relays new messages to the local SHOWDECK bridge.

(() => {
  if (window.__SHOWDECK_RELAY_LOADED__) return;
  window.__SHOWDECK_RELAY_LOADED__ = true;

  const host = location.hostname.replace(/^www\./, '').toLowerCase();
  const seen = new Set();
  const MAX_SEEN = 600;

  function detectPlatform() {
    if (host.includes('instagram.com')) return 'instagram';
    if (host.includes('facebook.com')) return 'facebook';
    if (host.includes('rumble.com')) return 'rumble';
    if (host.includes('youtube.com')) return 'youtube';
    if (host.includes('twitch.tv')) return 'twitch';
    if (host.includes('kick.com')) return 'kick';
    return 'custom';
  }

  const platform = detectPlatform();

  function remember(sig) {
    if (seen.has(sig)) return false;
    seen.add(sig);
    if (seen.size > MAX_SEEN) {
      const first = seen.values().next().value;
      seen.delete(first);
    }
    return true;
  }

  function relay(user, text, extra = {}) {
    const cleanUser = String(user || '').trim().replace(/:$/, '').slice(0, 80);
    const cleanText = String(text || '').trim().slice(0, 400);
    if (!cleanUser || !cleanText) return;
    const sig = `${platform}|${cleanUser}|${cleanText}`;
    if (!remember(sig)) return;
    try {
      chrome.runtime.sendMessage({
        kind: 'chat-event',
        event: {
          type: extra.type || 'comment',
          platform,
          user: cleanUser,
          text: cleanText,
          ...extra,
        },
      });
    } catch {
      // Extension reloaded
    }
  }

  function extractFromNode(node) {
    if (!(node instanceof HTMLElement)) return;

    if (platform === 'rumble') {
      const rows = node.matches('.chat-history--row') ? [node] : node.querySelectorAll('.chat-history--row');
      for (const r of rows) {
        const u = r.querySelector('.chat-history--username')?.textContent;
        const m = r.querySelector('.chat-history--message')?.textContent;
        if (u && m) relay(u, m);
      }
      return;
    }

    if (platform === 'youtube') {
      const items = node.matches('yt-live-chat-text-message-renderer')
        ? [node]
        : node.querySelectorAll('yt-live-chat-text-message-renderer');
      for (const it of items) {
        const u = it.querySelector('#author-name')?.textContent;
        const m = it.querySelector('#message')?.textContent;
        if (u && m) relay(u, m);
      }
      return;
    }

    if (platform === 'twitch') {
      const lines = node.matches('[data-a-target="chat-line-message"]')
        ? [node]
        : node.querySelectorAll('[data-a-target="chat-line-message"]');
      for (const l of lines) {
        const u = l.querySelector('[data-a-target="chat-message-username"]')?.textContent;
        const m = l.querySelector('[data-a-target="chat-line-message-body"]')?.textContent;
        if (u && m) relay(u, m);
      }
      return;
    }

    if (platform === 'kick') {
      const entries = node.matches('[data-chat-entry]') ? [node] : node.querySelectorAll('[data-chat-entry]');
      for (const e of entries) {
        const u = e.querySelector('.chat-entry-username')?.textContent;
        const m = e.querySelector('.chat-entry-content')?.textContent;
        if (u && m) relay(u, m);
      }
      return;
    }

    if (platform === 'instagram') {
      // Instagram Live comment rows contain a profile link followed by message span
      const candidates = node.querySelectorAll('section span[dir="auto"], div[role="listitem"]');
      for (const el of candidates) {
        const link = el.querySelector('a[href^="/"]');
        if (!link) continue;
        const u = link.textContent;
        const full = el.textContent || '';
        const m = full.replace(u || '', '').trim();
        if (u && m && m.length > 0 && m.length < 300) relay(u, m);
      }
      return;
    }

    if (platform === 'facebook') {
      const comments = node.querySelectorAll('[role="article"]');
      for (const art of comments) {
        const u = art.querySelector('a[role="link"] span')?.textContent;
        const body = art.querySelector('div[dir="auto"]')?.textContent;
        if (u && body && body !== u) relay(u, body);
      }
    }
  }

  // Wait 2.5s before observing so historical page load backlog isn't flooded
  setTimeout(() => {
    const observer = new MutationObserver((mutations) => {
      for (const mut of mutations) {
        for (const added of mut.addedNodes) {
          if (added.nodeType === 1) extractFromNode(added);
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }, 2500);
})();
