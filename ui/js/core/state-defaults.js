// SHOWDECK — Pure shared defaults & clock formatting used by bridge & UI.
// Zero DOM or Node dependencies so both bridge/src and ui/js can import it.

export const WHEEL_MAX_SLICES = 16;
export const WHEEL_LABEL_MAX = 40;

export const DEFAULT_WHEEL_SLICES = [
  { label: 'Hydrate', weight: 2, color: '#38bdf8' },
  { label: '10 Pushups', weight: 1, color: '#e63946' },
  { label: 'Song Pick', weight: 2, color: '#3dd68c' },
  { label: 'Shoutout', weight: 3, color: '#f5b942' },
  { label: 'Voice FX 2m', weight: 1, color: '#a855f7' },
  { label: 'Bonus Spin!', weight: 1, color: '#ec4899' },
];

export function makeSharedDefaults() {
  return {
    moderation: {
      blockedUsers: [],
      blockedWords: [],
      blockLinks: false,
      featuredAutoHideSec: 12,
    },
    highlights: {
      enabled: true,
      questions: true,
      keywords: [],
      bigGiftDiamonds: 100,
    },
    poll: { active: false, question: '', options: [], total: 0 },
    giveaway: { active: false, keyword: '!enter', gifterWeight: 2, entrantsCount: 0, entrants: [], winner: null },
    timer: {
      running: false,
      remainingSec: 1800,
      endsAt: null,
      label: 'SUBATHON TIMER',
      secPerFollow: 30,
      secPerSub: 300,
      secPerDiamond: 1,
      lastBump: null,
    },
  };
}

export function sanitizeWheelSlices(rawSlices) {
  if (!Array.isArray(rawSlices) || rawSlices.length === 0) {
    return DEFAULT_WHEEL_SLICES.map((s) => ({ ...s }));
  }
  const clean = rawSlices
    .filter((s) => s && typeof s === 'object' && String(s.label || '').trim())
    .slice(0, WHEEL_MAX_SLICES)
    .map((s, idx) => ({
      label: String(s.label).trim().slice(0, WHEEL_LABEL_MAX),
      weight: Math.max(0.1, Math.min(100, Number(s.weight) || 1)),
      color: typeof s.color === 'string' && /^#[0-9a-f]{6}$/i.test(s.color)
        ? s.color
        : DEFAULT_WHEEL_SLICES[idx % DEFAULT_WHEEL_SLICES.length].color,
    }));
  return clean.length ? clean : DEFAULT_WHEEL_SLICES.map((s) => ({ ...s }));
}

export function formatClock(sec) {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(r)}`;
}
