// Widget URL parameters for the OBS overlay route (#/overlay-live).
//
// The overlay URL grows optional params — ?widgets=likes,goal selects a
// widget subset, ?theme=light flips the palette, ?max= caps the feed
// items, ?game= arms a mini-game — so an OBS browser source can be
// configured by link alone, with no app round-trip. Defaults reproduce
// the no-param behavior (all widgets, dark, 20 items).
//
// Pure module: no DOM, no fetch, node-testable. parseWidgetUrl and
// parseOverlayOptions are total: junk input yields defaults, never a throw.

/** The only widget names the widgets param accepts. */
export const WIDGET_NAMES = ['likes', 'follow', 'gift', 'goal', 'featured', 'chat'];

/** The only games the game param accepts. */
const GAMES = ['likerace', 'giftdrop', 'wheel', 'timer'];

const CHAT_THEMES = ['cards', 'minimal', 'neon'];

const MAX_FLOOR = 1;
const MAX_CEIL = 60;
const MAX_DEFAULT = 20;

function clampMax(n) {
  return Math.min(MAX_CEIL, Math.max(MAX_FLOOR, n));
}

/**
 * Extended parser for overlay-live: parses location.search-style strings
 * into the full overlay config including layout ('horizontal' | 'vertical'),
 * safezone (boolean), and chatTheme ('cards' | 'minimal' | 'neon').
 * Total: any input returns a full config object with defaults.
 *
 * @param {string} search
 * @returns {{widgets: (string[] | null), theme: ('dark' | 'light'),
 *            max: number, game: ('likerace' | 'giftdrop' | 'wheel' | 'timer' | null),
 *            layout: ('horizontal' | 'vertical'), safezone: boolean,
 *            chatTheme: ('cards' | 'minimal' | 'neon')}}
 */
export function parseOverlayOptions(search) {
  const out = {
    widgets: null,
    theme: 'dark',
    max: MAX_DEFAULT,
    game: null,
    layout: 'horizontal',
    safezone: false,
    chatTheme: 'cards',
  };

  let params;
  try {
    let q = typeof search === 'string' ? search : '';
    // Tolerate a full URL by mistake: keep everything from the '?' on.
    const qAt = q.indexOf('?');
    if (qAt > 0) q = q.slice(qAt);
    // A fragment is never part of a query string; cut it.
    const hashAt = q.indexOf('#');
    if (hashAt !== -1) q = q.slice(0, hashAt);
    params = new URLSearchParams(q);
  } catch {
    return out; // unreachable for string input, but totality is the contract
  }

  // widgets: absent -> null (render all). Present: split, trim, keep known
  // names in order; nothing known left -> null (still render all).
  const rawWidgets = params.get('widgets');
  if (rawWidgets !== null) {
    const names = rawWidgets
      .split(',')
      .map((name) => name.trim())
      .filter((name) => WIDGET_NAMES.includes(name));
    out.widgets = names.length > 0 ? names : null;
  }

  // theme: only 'light' is representable; dark is the default.
  if (params.get('theme') === 'light') out.theme = 'light';

  // max: integer clamped to 1..60; junk or absent keeps the default.
  const rawMax = params.get('max');
  if (rawMax !== null) {
    const n = parseInt(rawMax, 10);
    if (Number.isFinite(n)) out.max = clampMax(n);
  }

  // game: only known games, else no game.
  const rawGame = params.get('game');
  if (GAMES.includes(rawGame)) out.game = rawGame;

  if (params.get('layout') === 'vertical') out.layout = 'vertical';
  const sz = params.get('safezone');
  if (sz === '1' || sz === 'true') out.safezone = true;
  const ct = params.get('chatTheme');
  if (CHAT_THEMES.includes(ct)) out.chatTheme = ct;

  return out;
}

/**
 * Parse a location.search-style string ('?widgets=likes,goal&theme=light')
 * into core widget config. Total: any input returns a full config object.
 *
 * @param {string} search  location.search-style query string; anything a
 *                        WHATWG parser cannot read just means "no params".
 * @returns {{widgets: (string[] | null), theme: ('dark' | 'light'),
 *            max: number, game: ('likerace' | 'giftdrop' | 'wheel' | 'timer' | null)}}
 *          widgets null means "render all". Unknown params are
 *          ignored, never errors.
 */
export function parseWidgetUrl(search) {
  const { widgets, theme, max, game } = parseOverlayOptions(search);
  return { widgets, theme, max, game };
}

/**
 * Inverse of parseWidgetUrl: build a widget URL from config, omitting
 * params equal to their defaults so links stay short.
 *
 * @param {string} base  link base, e.g. '#/overlay-live'.
 * @param {object} [opts] same shape parseWidgetUrl returns; nullish or
 *                        default values are simply not encoded, and
 *                        unknown widget names are dropped like on parse.
 * @returns {string} base unchanged when every opt is default, else
 *          base + '?widgets=…&theme=…&max=…&game=…' (canonical order,
 *          only the non-default parts present).
 */
export function buildWidgetUrl(base, opts) {
  const o = (opts && typeof opts === 'object') ? opts : {};
  const parts = [];

  const widgets = Array.isArray(o.widgets)
    ? o.widgets.filter((name) => WIDGET_NAMES.includes(name))
    : null;
  if (widgets !== null && widgets.length > 0) parts.push(`widgets=${widgets.join(',')}`);

  if (o.theme === 'light') parts.push('theme=light');

  const max = Number(o.max);
  if (Number.isFinite(max) && max !== MAX_DEFAULT) {
    parts.push(`max=${clampMax(Math.trunc(max))}`);
  }

  if (GAMES.includes(o.game)) parts.push(`game=${o.game}`);

  if (o.layout === 'vertical') parts.push('layout=vertical');
  if (o.safezone === true) parts.push('safezone=1');
  if (o.chatTheme && o.chatTheme !== 'cards' && CHAT_THEMES.includes(o.chatTheme)) {
    parts.push(`chatTheme=${o.chatTheme}`);
  }

  return parts.length > 0 ? `${base}?${parts.join('&')}` : base;
}
