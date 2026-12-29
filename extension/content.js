// SHOWDECK Chat Relay — Multi-Platform Live Chat Observer.
// Watches DOM chat feeds on Instagram Live, Facebook Live, Rumble, YouTube Live,
// Twitch, and Kick tabs and relays new messages to the local SHOWDECK bridge.

(() => {
  if (window.__SHOWDECK_RELAY_LOADED__) return;
  window.__SHOWDECK_RELAY_LOADED__ = true;

  const host = location.hostname.replace(/^www\./, '').toLowerCase();
  const seenNodes = new WeakSet();
  const seenIds = new Set();
  const MAX_SEEN_IDS = 600;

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

  const PLATFORM_SELECTORS = {
    rumble: ['.chat-history--row', '.chat-history--username', '.chat-history--message'],
    youtube: ['yt-live-chat-text-message-renderer', '#author-name', '#message'],
    twitch: ['[data-a-target="chat-line-message"]', '[data-a-target="chat-message-username"]', '[data-a-target="chat-line-message-body"]'],
    kick: ['[data-chat-entry]', '.chat-entry-username', '.chat-entry-content'],
  };

  function matchNodes(node, selector) {
    return node.matches(selector) ? [node] : node.querySelectorAll(selector);
  }

  function rememberNode(el) {
    if (seenNodes.has(el)) return false;
    const msgId = el.id || el.getAttribute?.('data-message-id') || el.getAttribute?.('data-id') || '';
    if (msgId) {
      const key = `${platform}|${msgId}`;
      if (seenIds.has(key)) {
        seenNodes.add(el);
        return false;
      }
      seenIds.add(key);
      if (seenIds.size > MAX_SEEN_IDS) {
        const first = seenIds.values().next().value;
        seenIds.delete(first);
      }
    }
    seenNodes.add(el);
    return true;
  }

  function relay(el, user, text) {
    const cleanUser = String(user || '').trim().replace(/:$/, '').slice(0, 80);
    const cleanText = String(text || '').trim().slice(0, 400);
    if (!cleanUser || !cleanText) return;
    if (!rememberNode(el)) return;
    try {
      chrome.runtime.sendMessage({
        kind: 'chat-event',
        event: {
          type: 'comment',
          platform,
          user: cleanUser,
          text: cleanText,
        },
      });
    } catch {
      // Extension reloaded
    }
  }

  function extractFromNode(node) {
    if (!(node instanceof HTMLElement)) return;

    const spec = PLATFORM_SELECTORS[platform];
    if (spec) {
      const [rowSel, userSel, msgSel] = spec;
      for (const row of matchNodes(node, rowSel)) {
        const u = row.querySelector(userSel)?.textContent;
        const m = row.querySelector(msgSel)?.textContent;
        if (u && m) relay(row, u, m);
      }
      return;
    }

    if (platform === 'instagram') {
      // Instagram Live comment rows contain a profile link followed by message span
      const candidates = matchNodes(node, 'section span[dir="auto"], div[role="listitem"]');
      for (const el of candidates) {
        const link = el.querySelector('a[href^="/"]');
        if (!link) continue;
        const u = link.textContent;
        const full = el.textContent || '';
        const m = full.replace(u || '', '').trim();
        if (u && m && m.length > 0 && m.length < 300) relay(el, u, m);
      }
      return;
    }

    if (platform === 'facebook') {
      for (const art of matchNodes(node, '[role="article"]')) {
        const u = art.querySelector('a[role="link"] span')?.textContent;
        const body = art.querySelector('div[dir="auto"]')?.textContent;
        if (u && body && body !== u) relay(art, u, body);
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
