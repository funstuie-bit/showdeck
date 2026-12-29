// SHOWDECK — post checker core: platform limits, flagged-word matching,
// the brand handles line and hashtag parsing.
// Pure module: no DOM, no storage, node-testable. The post tool renders it;
// flag-word overrides persist in the UI layer under showdeck.post.flags.

// Per-platform character limits for one title + one caption. Values are the
// conservative current caps; each entry carries its source with a
// verify-before-shipping note.
export const PLATFORM_LIMITS = [
  {
    id: 'tiktok',
    label: 'TikTok',
    field: 'caption',
    limit: 2200,
    // Source: TikTok help center, "Add captions to your videos" — captions
    // allow 2,200 characters (raised from the old 150/300 caps). Verify at
    // support.tiktok.com before shipping an update.
  },
  {
    id: 'instagram',
    label: 'Instagram',
    field: 'caption',
    limit: 2200,
    // Source: Instagram help, "Share a photo" — the 2,200-character caption
    // cap, stable for years. Verify at help.instagram.com before shipping.
  },
  {
    id: 'youtube',
    label: 'YouTube title',
    field: 'title',
    limit: 100,
    // Source: YouTube Studio title field — 100 characters. Verify at
    // support.google.com/youtube before shipping an update.
  },
  {
    id: 'youtube-desc',
    label: 'YouTube description',
    field: 'caption',
    limit: 5000,
    // Source: YouTube help, "Video description" — 5,000 characters for
    // standard uploads. Verify at support.google.com/youtube before shipping.
  },
  {
    id: 'kick',
    label: 'Kick',
    field: 'title',
    limit: 139,
    // Source: Kick dashboard stream-title field — observed 139-character
    // cap; Kick's public docs do not state it, so verify in the dashboard
    // before shipping an update.
  },
  {
    id: 'x',
    label: 'X post',
    field: 'caption',
    limit: 280,
    // Source: X help, post character limit — 280 characters on standard
    // accounts (premium tiers post longer; we check the standard cap).
    // Verify at help.x.com before shipping an update.
  },
];

// Advertiser-unfriendly words checked by default. The pure functions take
// the word list as an argument; the post tool persists user overrides under
// localStorage key showdeck.post.flags.
export const DEFAULT_FLAG_WORDS = [
  'kill', 'shot', 'dead', 'gun', 'fight', 'drug', 'scam', 'fraud',
];

/**
 * Character count against a platform limit.
 * Counts Unicode code points (not UTF-16 units, not grapheme clusters) —
 * the honest middle ground for emoji-heavy captions.
 * @param {string} text
 * @param {number} limit
 * @returns {{count: number, ok: boolean, pct: number}} pct is the percentage
 *   of the limit used, NOT capped at 100 — callers cap it for progress bars.
 */
export function countStatus(text, limit) {
  const count = [...String(text ?? '')].length;
  const cap = Number(limit);
  return {
    count,
    ok: count <= cap,
    pct: cap > 0 ? Math.round((count / cap) * 100) : 0,
  };
}

function escapeRe(word) {
  return word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Whole-word, case-insensitive flag matches in `text`.
 * A word matches only at letter/number/underscore boundaries, so 'shot'
 * never matches inside 'screenshot' or 'gunslinger'. Returns one entry per
 * occurrence, sorted by index: { word, index }.
 * @param {string} text the caption to scan
 * @param {string[]} words flag words (the caller owns the list/defaults)
 */
export function findFlags(text, words) {
  const src = String(text ?? '');
  const seen = new Set();
  const matches = [];
  for (const raw of Array.isArray(words) ? words : []) {
    const word = String(raw ?? '').trim().toLowerCase();
    if (!word || seen.has(word)) continue;
    seen.add(word);
    const re = new RegExp(
      '(?<![\\p{L}\\p{N}_])' + escapeRe(word) + '(?![\\p{L}\\p{N}_])',
      'giu'
    );
    for (const m of src.matchAll(re)) {
      matches.push({ word, index: m.index });
    }
  }
  matches.sort((a, b) => a.index - b.index || (a.word < b.word ? -1 : 1));
  return matches;
}

/**
 * One paste-ready line of the brand's non-empty handles, pipe-separated:
 * 'kick: signalstudio | youtube: @signalstudio'. Falls back to a hint line when the
 * brand has no handles set.
 * @param {object} brand brand object from store/brand.js
 */
export function buildHandlesLine(brand) {
  const handles = brand && typeof brand === 'object' ? brand.handles : null;
  const parts = [];
  if (handles && typeof handles === 'object') {
    for (const [key, value] of Object.entries(handles)) {
      const handle = String(value ?? '').trim();
      if (handle) parts.push(key + ': ' + handle);
    }
  }
  return parts.length ? parts.join(' | ') : 'no handles set yet';
}

/**
 * Unique hashtags in a caption, in order of first appearance, first-seen
 * casing preserved, dedupe case-insensitive ('#Stream' after '#stream' is
 * a repeat). Returns bare tag names without the '#'.
 * @param {string} caption
 * @returns {string[]}
 */
export function parseHashtags(caption) {
  const seen = new Set();
  const tags = [];
  for (const m of String(caption ?? '').matchAll(/#([\p{L}\p{N}_]+)/gu)) {
    const tag = m[1];
    const key = tag.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      tags.push(tag);
    }
  }
  return tags;
}
