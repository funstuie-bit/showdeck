// SHOWDECK — Pure chat auto-highlights, search & stream clock helpers.
// Zero DOM dependencies so node tests exercise every path directly.

/**
 * Format elapsed stream time (e.g. "00:14:32" or "1:05:19").
 * Returns null if startedAt is not a valid timestamp.
 */
export function formatStreamDuration(startedAt, nowMs = Date.now()) {
  const start = Number(startedAt);
  if (!Number.isFinite(start) || start <= 0) return null;
  const elapsedSec = Math.max(0, Math.floor((nowMs - start) / 1000));
  const h = Math.floor(elapsedSec / 3600);
  const m = Math.floor((elapsedSec % 3600) / 60);
  const s = elapsedSec % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

/**
 * Classify whether a stream event should be visually highlighted in chat / activity.
 *
 * @param {object} ev
 * @param {{ enabled?: boolean, questions?: boolean, keywords?: string[], bigGiftDiamonds?: number }} cfg
 * @param {string} [brandName] - Optional channel/creator name to auto-match mentions
 * @returns {{ highlighted: boolean, reasons: string[], matchedKeyword: string | null }}
 */
export function classifyHighlight(ev, cfg = {}, brandName = '') {
  if (!ev || typeof ev !== 'object') {
    return { highlighted: false, reasons: [], matchedKeyword: null };
  }
  if (cfg && cfg.enabled === false) {
    return { highlighted: false, reasons: [], matchedKeyword: null };
  }

  const reasons = [];
  let matchedKeyword = null;

  if (ev.type === 'comment') {
    const text = String(ev.text || '').trim();
    if (!text) return { highlighted: false, reasons: [], matchedKeyword: null };

    // Highlight viewer questions (skip bare "?" and bot commands like "!vote")
    if (cfg.questions !== false && text.includes('?') && text.replace(/\?/g, '').trim().length >= 2 && !text.startsWith('!')) {
      reasons.push('question');
    }

    // Highlight creator name or custom keywords (case-insensitive)
    const lower = text.toLowerCase();
    const rawKeywords = Array.isArray(cfg.keywords) ? cfg.keywords : [];
    const candidates = [];
    const cleanBrand = String(brandName || '').trim();
    if (cleanBrand.length >= 2) candidates.push(cleanBrand);
    for (const kw of rawKeywords) {
      const clean = String(kw || '').trim();
      if (clean) candidates.push(clean);
    }

    for (const cand of candidates) {
      const needle = cand.toLowerCase();
      if (lower.includes(needle)) {
        reasons.push('keyword');
        matchedKeyword = cand;
        break;
      }
    }
  } else if (ev.type === 'gift') {
    const threshold = Math.max(1, Number(cfg.bigGiftDiamonds) || 100);
    if ((Number(ev.diamonds) || 0) >= threshold) {
      reasons.push('big-gift');
    }
  } else if (ev.type === 'envelope') {
    reasons.push('envelope');
  }

  return {
    highlighted: reasons.length > 0,
    reasons,
    matchedKeyword,
  };
}

/**
 * Case-insensitive search filter across live chat & activity events.
 */
export function matchesChatSearch(ev, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return true;
  if (!ev || typeof ev !== 'object') return false;
  const fields = [ev.user, ev.text, ev.gift, ev.platform, ev.type];
  return fields.some((f) => typeof f === 'string' && f.toLowerCase().includes(q));
}

/**
 * Merge a battle start/armies/end event into the previous battle state,
 * preserving competitor names when score-only armies frames arrive.
 */
export function mergeBattleState(prev, ev) {
  const prevList = (prev && Array.isArray(prev.competitors)) ? prev.competitors : [];
  const incoming = Array.isArray(ev && ev.competitors) ? ev.competitors : [];
  const competitors = incoming.length > 0
    ? incoming.map((c, idx) => {
        const match = prevList.find((p) => p.id && c.id && String(p.id) === String(c.id)) || prevList[idx];
        return {
          id: String(c.id || idx),
          name: c.name || (match && match.name) || `Host ${idx + 1}`,
          score: Math.max(0, Math.floor(Number(c.score) || 0)),
        };
      })
    : prevList.map((p) => ({ ...p }));
  return {
    active: Boolean(ev && ev.active),
    status: (ev && ev.status) || (ev && ev.active ? 'update' : 'end'),
    competitors,
    updatedAt: Number(ev && ev.ts) || Date.now(),
  };
}
