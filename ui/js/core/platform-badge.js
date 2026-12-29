// SHOWDECK — Shared platform badge metadata and DOM badge factory.

export const PLATFORM_META = {
  tiktok:    { tag: 'TT', bg: '#fe2c55', fg: '#ffffff' },
  twitch:    { tag: 'TW', bg: '#9146ff', fg: '#ffffff' },
  kick:      { tag: 'KK', bg: '#53fc18', fg: '#0a0f0a' },
  youtube:   { tag: 'YT', bg: '#ff0000', fg: '#ffffff' },
  instagram: { tag: 'IG', bg: '#e1306c', fg: '#ffffff' },
  facebook:  { tag: 'FB', bg: '#1877f2', fg: '#ffffff' },
  rumble:    { tag: 'RB', bg: '#85c742', fg: '#0a1205' },
  custom:    { tag: 'EX', bg: '#38bdf8', fg: '#091118' },
};

export function makePlatformBadge(platform, className) {
  const m = PLATFORM_META[String(platform || '').toLowerCase()];
  if (!m) return null;
  const el = document.createElement('span');
  el.className = className;
  el.textContent = m.tag;
  el.style.background = m.bg;
  el.style.color = m.fg;
  return el;
}
