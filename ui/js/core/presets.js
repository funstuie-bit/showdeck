// BACKSTAGE — overlay preset library (Phase 2 task 2.1 + complement Phase A).
//
// Every preset is a plain array of layers in the EXACT layers.js schema:
// fraction geometry (0..1, center-anchored: x/y are the layer CENTER) plus
// the type-specific fields, so one preset renders identically at 1280x720
// (editor stage), 1920x1080 and 1080x1920 (PNG export).
//
// All presets are image-free (text/bars/rect only) so the gallery's mini
// previews render instantly. Text may use the {brand.name} / {brand.tagline}
// placeholders, resolved at render time by both renderers; anything else in
// braces (like the {gift} token in gift-alert) is literal template text the
// streamer edits in the props panel.
//
// PRESET_META drives the editor's preset gallery: label is the card title,
// group (one of screens / lower-thirds / alerts / counters / frames) picks
// the gallery section, blurb is the one-line description under the label.
//
// Pure data module: no DOM, no imports, no side effects — node-testable.
// The editor loads these with cloneLayers(), never mutating the originals.

export const PRESETS = {
  // == screens =============================================================

  // Full-screen "hero" screen: small caps status label on top, big brand
  // name, thin accent bar, tagline underneath.
  'starting-soon': [
    {
      id: 'ss-label', type: 'text', x: 0.5, y: 0.18, w: 0.6, h: 0.05,
      rot: 0, opacity: 1, z: 1,
      text: 'STARTING SOON', size: 0.032, fill: '#cccccc', accent: false,
      align: 'center', weight: 700,
    },
    {
      id: 'ss-name', type: 'text', x: 0.5, y: 0.47, w: 0.9, h: 0.2,
      rot: 0, opacity: 1, z: 2,
      text: '{brand.name}', size: 0.14, fill: '#ffffff', accent: false,
      align: 'center', weight: 900,
    },
    {
      id: 'ss-bar', type: 'bars', x: 0.5, y: 0.585, w: 0.5, h: 0.012,
      rot: 0, opacity: 1, z: 3,
      fill: '#ffffff', accent: true, radius: 0,
    },
    {
      id: 'ss-tag', type: 'text', x: 0.5, y: 0.66, w: 0.8, h: 0.08,
      rot: 0, opacity: 1, z: 4,
      text: '{brand.tagline}', size: 0.05, fill: '#cccccc', accent: false,
      align: 'center', weight: 400,
    },
  ],

  // Same family as starting-soon, but the label says BE RIGHT BACK and the
  // whole screen sits slightly dimmer (opacity 0.9 on every layer).
  'brb': [
    {
      id: 'brb-label', type: 'text', x: 0.5, y: 0.18, w: 0.6, h: 0.05,
      rot: 0, opacity: 0.9, z: 1,
      text: 'BE RIGHT BACK', size: 0.032, fill: '#cccccc', accent: false,
      align: 'center', weight: 700,
    },
    {
      id: 'brb-name', type: 'text', x: 0.5, y: 0.47, w: 0.9, h: 0.2,
      rot: 0, opacity: 0.9, z: 2,
      text: '{brand.name}', size: 0.14, fill: '#ffffff', accent: false,
      align: 'center', weight: 900,
    },
    {
      id: 'brb-bar', type: 'bars', x: 0.5, y: 0.585, w: 0.5, h: 0.012,
      rot: 0, opacity: 0.9, z: 3,
      fill: '#ffffff', accent: true, radius: 0,
    },
    {
      id: 'brb-tag', type: 'text', x: 0.5, y: 0.66, w: 0.8, h: 0.08,
      rot: 0, opacity: 0.9, z: 4,
      text: '{brand.tagline}', size: 0.05, fill: '#cccccc', accent: false,
      align: 'center', weight: 400,
    },
  ],

  // Big countdown readout: small caps label, oversized timer, accent bar.
  'countdown': [
    {
      id: 'cd-label', type: 'text', x: 0.5, y: 0.33, w: 0.5, h: 0.045,
      rot: 0, opacity: 1, z: 1,
      text: 'STARTING IN', size: 0.03, fill: '#cccccc', accent: false,
      align: 'center', weight: 700,
    },
    {
      id: 'cd-timer', type: 'text', x: 0.5, y: 0.48, w: 0.6, h: 0.2,
      rot: 0, opacity: 1, z: 2,
      text: '00:05:00', size: 0.16, fill: '#ffffff', accent: false,
      align: 'center', weight: 900,
    },
    {
      id: 'cd-bar', type: 'bars', x: 0.5, y: 0.615, w: 0.24, h: 0.012,
      rot: 0, opacity: 1, z: 3,
      fill: '#ffffff', accent: true, radius: 0,
    },
  ],

  // Sign-off screen: the whole frame dims to 35% black, big title, tagline.
  'stream-end': [
    {
      id: 'se-dim', type: 'rect', x: 0.5, y: 0.5, w: 1, h: 1,
      rot: 0, opacity: 0.35, z: 0,
      fill: '#000000', accent: false, radius: 0,
    },
    {
      id: 'se-title', type: 'text', x: 0.5, y: 0.44, w: 0.9, h: 0.16,
      rot: 0, opacity: 1, z: 1,
      text: "THAT'S A WRAP", size: 0.11, fill: '#ffffff', accent: false,
      align: 'center', weight: 900,
    },
    {
      id: 'se-tag', type: 'text', x: 0.5, y: 0.565, w: 0.8, h: 0.06,
      rot: 0, opacity: 1, z: 2,
      text: '{brand.tagline}', size: 0.04, fill: '#cccccc', accent: false,
      align: 'center', weight: 400,
    },
  ],

  // == lower-thirds ========================================================

  // Lower third: dark plate with an accent strip on its left edge and the
  // brand name in bold, sitting in the bottom band of the frame.
  'just-chatting': [
    {
      id: 'jc-plate', type: 'rect', x: 0.27, y: 0.86, w: 0.46, h: 0.16,
      rot: 0, opacity: 1, z: 1,
      fill: '#111213ee', accent: false, radius: 0.004,
    },
    {
      id: 'jc-accent', type: 'bars', x: 0.055, y: 0.86, w: 0.008, h: 0.16,
      rot: 0, opacity: 1, z: 2,
      fill: '#ffffff', accent: true, radius: 0,
    },
    {
      id: 'jc-name', type: 'text', x: 0.28, y: 0.86, w: 0.4, h: 0.07,
      rot: 0, opacity: 1, z: 3,
      text: '{brand.name}', size: 0.06, fill: '#ffffff', accent: false,
      align: 'left', weight: 900,
    },
  ],

  // Lower third, news-desk style: dark base plate with an accent strip
  // along its bottom edge, name + tagline stacked on the plate, and a
  // full-width ticker bar across the very bottom of the frame.
  'news-desk': [
    {
      id: 'nd-base', type: 'rect', x: 0.28, y: 0.84, w: 0.48, h: 0.12,
      rot: 0, opacity: 1, z: 1,
      fill: '#111213ee', accent: false, radius: 0.003,
    },
    {
      id: 'nd-strip', type: 'bars', x: 0.28, y: 0.906, w: 0.48, h: 0.012,
      rot: 0, opacity: 1, z: 2,
      fill: '#ffffff', accent: true, radius: 0,
    },
    {
      id: 'nd-name', type: 'text', x: 0.3, y: 0.812, w: 0.44, h: 0.055,
      rot: 0, opacity: 1, z: 3,
      text: '{brand.name}', size: 0.045, fill: '#ffffff', accent: false,
      align: 'left', weight: 900,
    },
    {
      id: 'nd-tag', type: 'text', x: 0.3, y: 0.872, w: 0.44, h: 0.035,
      rot: 0, opacity: 1, z: 4,
      text: '{brand.tagline}', size: 0.03, fill: '#cccccc', accent: false,
      align: 'left', weight: 400,
    },
    {
      id: 'nd-ticker', type: 'bars', x: 0.5, y: 0.965, w: 0.9, h: 0.045,
      rot: 0, opacity: 1, z: 5,
      fill: '#111213ee', accent: false, radius: 0,
    },
    {
      id: 'nd-ticker-text', type: 'text', x: 0.5, y: 0.965, w: 0.86, h: 0.045,
      rot: 0, opacity: 1, z: 6,
      text: 'BREAKING: {brand.tagline}', size: 0.025, fill: '#ffffff',
      accent: false, align: 'left', weight: 700,
    },
  ],

  // Interview lower third: a wider plate, accent edge on the left, name and
  // role stacked — swap the role text per guest.
  'interview-third': [
    {
      id: 'it-plate', type: 'rect', x: 0.3, y: 0.88, w: 0.52, h: 0.14,
      rot: 0, opacity: 1, z: 1,
      fill: '#111213ee', accent: false, radius: 0.004,
    },
    {
      id: 'it-edge', type: 'bars', x: 0.048, y: 0.88, w: 0.008, h: 0.14,
      rot: 0, opacity: 1, z: 2,
      fill: '#ffffff', accent: true, radius: 0,
    },
    {
      id: 'it-name', type: 'text', x: 0.31, y: 0.848, w: 0.46, h: 0.06,
      rot: 0, opacity: 1, z: 3,
      text: '{brand.name}', size: 0.048, fill: '#ffffff', accent: false,
      align: 'left', weight: 900,
    },
    {
      id: 'it-role', type: 'text', x: 0.31, y: 0.918, w: 0.46, h: 0.04,
      rot: 0, opacity: 1, z: 4,
      text: "TODAY'S GUEST", size: 0.026, fill: '#cccccc', accent: false,
      align: 'left', weight: 400,
    },
  ],

  // Just the ticker: one full-width bar across the very bottom with a
  // single headline line on it.
  'ticker-only': [
    {
      id: 'to-bar', type: 'bars', x: 0.5, y: 0.965, w: 1, h: 0.05,
      rot: 0, opacity: 1, z: 1,
      fill: '#111213ee', accent: false, radius: 0,
    },
    {
      id: 'to-text', type: 'text', x: 0.5, y: 0.965, w: 0.96, h: 0.05,
      rot: 0, opacity: 1, z: 2,
      text: 'BREAKING: {brand.tagline}', size: 0.026, fill: '#ffffff',
      accent: false, align: 'left', weight: 700,
    },
  ],

  // == alerts ==============================================================

  // Follower thank-you: small caps label, big message, accent underline.
  'follow-alert': [
    {
      id: 'fa-label', type: 'text', x: 0.5, y: 0.415, w: 0.5, h: 0.045,
      rot: 0, opacity: 1, z: 1,
      text: 'NEW FOLLOWER', size: 0.03, fill: '#cccccc', accent: false,
      align: 'center', weight: 700,
    },
    {
      id: 'fa-text', type: 'text', x: 0.5, y: 0.5, w: 0.8, h: 0.12,
      rot: 0, opacity: 1, z: 2,
      text: 'Thanks for the follow!', size: 0.075, fill: '#ffffff',
      accent: false, align: 'center', weight: 900,
    },
    {
      id: 'fa-bar', type: 'bars', x: 0.5, y: 0.565, w: 0.36, h: 0.012,
      rot: 0, opacity: 1, z: 3,
      fill: '#ffffff', accent: true, radius: 0,
    },
  ],

  // Gift alert: label, message with an edit-me {gift} token, and two small
  // accent bars flanking the message.
  'gift-alert': [
    {
      id: 'ga-label', type: 'text', x: 0.5, y: 0.415, w: 0.5, h: 0.045,
      rot: 0, opacity: 1, z: 1,
      text: 'GIFT INCOMING', size: 0.03, fill: '#cccccc', accent: false,
      align: 'center', weight: 700,
    },
    {
      id: 'ga-text', type: 'text', x: 0.5, y: 0.5, w: 0.76, h: 0.12,
      rot: 0, opacity: 1, z: 2,
      text: 'Thanks for the {gift}!', size: 0.075, fill: '#ffffff',
      accent: false, align: 'center', weight: 900,
    },
    {
      id: 'ga-bar-l', type: 'bars', x: 0.08, y: 0.5, w: 0.06, h: 0.012,
      rot: 0, opacity: 1, z: 3,
      fill: '#ffffff', accent: true, radius: 0,
    },
    {
      id: 'ga-bar-r', type: 'bars', x: 0.92, y: 0.5, w: 0.06, h: 0.012,
      rot: 0, opacity: 1, z: 3,
      fill: '#ffffff', accent: true, radius: 0,
    },
  ],

  // Winner announcement: centered plate, accent strip along its top edge,
  // small caps WINNER label and the name (swap the name at draw time).
  'winner-card': [
    {
      id: 'wc-plate', type: 'rect', x: 0.5, y: 0.5, w: 0.44, h: 0.34,
      rot: 0, opacity: 1, z: 1,
      fill: '#111213ee', accent: false, radius: 0.008,
    },
    {
      id: 'wc-strip', type: 'bars', x: 0.5, y: 0.34, w: 0.44, h: 0.014,
      rot: 0, opacity: 1, z: 2,
      fill: '#ffffff', accent: true, radius: 0,
    },
    {
      id: 'wc-label', type: 'text', x: 0.5, y: 0.445, w: 0.3, h: 0.04,
      rot: 0, opacity: 1, z: 3,
      text: 'WINNER', size: 0.028, fill: '#cccccc', accent: false,
      align: 'center', weight: 700,
    },
    {
      id: 'wc-name', type: 'text', x: 0.5, y: 0.535, w: 0.4, h: 0.09,
      rot: 0, opacity: 1, z: 4,
      text: '{brand.name}', size: 0.065, fill: '#ffffff', accent: false,
      align: 'center', weight: 900,
    },
  ],

  // Giveaway / raid call to action: label, chat command line, accent bar.
  'giveaway-raid': [
    {
      id: 'gr-label', type: 'text', x: 0.5, y: 0.415, w: 0.5, h: 0.045,
      rot: 0, opacity: 1, z: 1,
      text: 'GIVEAWAY', size: 0.03, fill: '#cccccc', accent: false,
      align: 'center', weight: 700,
    },
    {
      id: 'gr-text', type: 'text', x: 0.5, y: 0.5, w: 0.8, h: 0.12,
      rot: 0, opacity: 1, z: 2,
      text: 'Type !join in the chat', size: 0.075, fill: '#ffffff',
      accent: false, align: 'center', weight: 900,
    },
    {
      id: 'gr-bar', type: 'bars', x: 0.5, y: 0.565, w: 0.5, h: 0.012,
      rot: 0, opacity: 1, z: 3,
      fill: '#ffffff', accent: true, radius: 0,
    },
  ],

  // == counters ============================================================

  // Like-count headline over a thin full-width track bar.
  'like-goal': [
    {
      id: 'lg-label', type: 'text', x: 0.5, y: 0.48, w: 0.4, h: 0.04,
      rot: 0, opacity: 1, z: 1,
      text: 'LIKE GOAL', size: 0.028, fill: '#cccccc', accent: false,
      align: 'center', weight: 700,
    },
    {
      id: 'lg-num', type: 'text', x: 0.5, y: 0.56, w: 0.8, h: 0.11,
      rot: 0, opacity: 1, z: 2,
      text: '5,000 LIKES', size: 0.09, fill: '#ffffff', accent: false,
      align: 'center', weight: 900,
    },
    {
      id: 'lg-track', type: 'bars', x: 0.5, y: 0.65, w: 1, h: 0.012,
      rot: 0, opacity: 1, z: 3,
      fill: '#ffffff', accent: false, radius: 0,
    },
  ],

  // Same family as like-goal: follower count over the full-width track.
  'follower-goal': [
    {
      id: 'fg-label', type: 'text', x: 0.5, y: 0.48, w: 0.5, h: 0.04,
      rot: 0, opacity: 1, z: 1,
      text: 'FOLLOWER GOAL', size: 0.028, fill: '#cccccc', accent: false,
      align: 'center', weight: 700,
    },
    {
      id: 'fg-num', type: 'text', x: 0.5, y: 0.56, w: 0.8, h: 0.11,
      rot: 0, opacity: 1, z: 2,
      text: '200 / 500', size: 0.09, fill: '#ffffff', accent: false,
      align: 'center', weight: 900,
    },
    {
      id: 'fg-track', type: 'bars', x: 0.5, y: 0.65, w: 1, h: 0.012,
      rot: 0, opacity: 1, z: 3,
      fill: '#ffffff', accent: false, radius: 0,
    },
  ],

  // Bottom-left corner card: plate with an accent edge, TIP JAR label and
  // a small tagline under it.
  'tip-jar': [
    {
      id: 'tj-plate', type: 'rect', x: 0.14, y: 0.9, w: 0.26, h: 0.14,
      rot: 0, opacity: 1, z: 1,
      fill: '#111213ee', accent: false, radius: 0.004,
    },
    {
      id: 'tj-edge', type: 'bars', x: 0.022, y: 0.9, w: 0.008, h: 0.14,
      rot: 0, opacity: 1, z: 2,
      fill: '#ffffff', accent: true, radius: 0,
    },
    {
      id: 'tj-label', type: 'text', x: 0.15, y: 0.865, w: 0.22, h: 0.05,
      rot: 0, opacity: 1, z: 3,
      text: 'TIP JAR', size: 0.032, fill: '#ffffff', accent: false,
      align: 'left', weight: 900,
    },
    {
      id: 'tj-sub', type: 'text', x: 0.15, y: 0.928, w: 0.22, h: 0.038,
      rot: 0, opacity: 1, z: 4,
      text: 'Every coin counts', size: 0.022, fill: '#cccccc', accent: false,
      align: 'left', weight: 400,
    },
  ],

  // == frames ==============================================================

  // Two-person scene: symmetric name plates with accent strips along their
  // bottom edges, left and right of center.
  'podcast-2up': [
    {
      id: 'p2-l-plate', type: 'rect', x: 0.25, y: 0.9, w: 0.3, h: 0.1,
      rot: 0, opacity: 1, z: 1,
      fill: '#111213ee', accent: false, radius: 0.004,
    },
    {
      id: 'p2-l-edge', type: 'bars', x: 0.25, y: 0.955, w: 0.3, h: 0.012,
      rot: 0, opacity: 1, z: 2,
      fill: '#ffffff', accent: true, radius: 0,
    },
    {
      id: 'p2-l-name', type: 'text', x: 0.25, y: 0.9, w: 0.26, h: 0.06,
      rot: 0, opacity: 1, z: 3,
      text: '{brand.name}', size: 0.038, fill: '#ffffff', accent: false,
      align: 'center', weight: 900,
    },
    {
      id: 'p2-r-plate', type: 'rect', x: 0.75, y: 0.9, w: 0.3, h: 0.1,
      rot: 0, opacity: 1, z: 1,
      fill: '#111213ee', accent: false, radius: 0.004,
    },
    {
      id: 'p2-r-edge', type: 'bars', x: 0.75, y: 0.955, w: 0.3, h: 0.012,
      rot: 0, opacity: 1, z: 2,
      fill: '#ffffff', accent: true, radius: 0,
    },
    {
      id: 'p2-r-name', type: 'text', x: 0.75, y: 0.9, w: 0.26, h: 0.06,
      rot: 0, opacity: 1, z: 3,
      text: 'GUEST', size: 0.038, fill: '#ffffff', accent: false,
      align: 'center', weight: 900,
    },
  ],

  // The most minimal frame there is: one small LIVE bug in the bottom
  // right corner, no plate. Literal text (not {brand.name}) so the card
  // preview and a fresh stage always show something.
  'minimal-corner': [
    {
      id: 'mc-name', type: 'text', x: 0.85, y: 0.94, w: 0.3, h: 0.05,
      rot: 0, opacity: 1, z: 1,
      text: 'LIVE', size: 0.03, fill: '#ffffff', accent: false,
      align: 'right', weight: 900,
    },
  ],

  // Center-band hero for vertical export: every layer box stays inside
  // x 0.2..0.8 / y 0.25..0.75 so it is safe at 1080x1920.
  'vertical-hero': [
    {
      id: 'vh-label', type: 'text', x: 0.5, y: 0.33, w: 0.5, h: 0.05,
      rot: 0, opacity: 1, z: 1,
      text: 'NOW LIVE', size: 0.034, fill: '#cccccc', accent: false,
      align: 'center', weight: 700,
    },
    {
      id: 'vh-name', type: 'text', x: 0.5, y: 0.46, w: 0.6, h: 0.14,
      rot: 0, opacity: 1, z: 2,
      text: '{brand.name}', size: 0.1, fill: '#ffffff', accent: false,
      align: 'center', weight: 900,
    },
    {
      id: 'vh-bar', type: 'bars', x: 0.5, y: 0.565, w: 0.4, h: 0.012,
      rot: 0, opacity: 1, z: 3,
      fill: '#ffffff', accent: true, radius: 0,
    },
    {
      id: 'vh-tag', type: 'text', x: 0.5, y: 0.635, w: 0.6, h: 0.06,
      rot: 0, opacity: 1, z: 4,
      text: '{brand.tagline}', size: 0.038, fill: '#cccccc', accent: false,
      align: 'center', weight: 400,
    },
  ],

  // Full-width strip across the top of the frame with an accent underline
  // and one status line.
  'banner-top': [
    {
      id: 'bt-plate', type: 'rect', x: 0.5, y: 0.05, w: 1, h: 0.1,
      rot: 0, opacity: 1, z: 1,
      fill: '#111213ee', accent: false, radius: 0,
    },
    {
      id: 'bt-edge', type: 'bars', x: 0.5, y: 0.106, w: 1, h: 0.012,
      rot: 0, opacity: 1, z: 2,
      fill: '#ffffff', accent: true, radius: 0,
    },
    {
      id: 'bt-text', type: 'text', x: 0.5, y: 0.05, w: 0.9, h: 0.06,
      rot: 0, opacity: 1, z: 3,
      text: 'NOW LIVE \u2014 {brand.name}', size: 0.045, fill: '#ffffff',
      accent: false, align: 'center', weight: 900,
    },
  ],

  // A tall plate hugging the left edge, sized for a chat column, with an
  // accent edge and no text.
  'chat-plate': [
    {
      id: 'cp-plate', type: 'rect', x: 0.115, y: 0.5, w: 0.23, h: 0.9,
      rot: 0, opacity: 1, z: 1,
      fill: '#111213b3', accent: false, radius: 0,
    },
    {
      id: 'cp-edge', type: 'bars', x: 0.234, y: 0.5, w: 0.008, h: 0.9,
      rot: 0, opacity: 1, z: 2,
      fill: '#ffffff', accent: true, radius: 0,
    },
  ],
};

// Gallery metadata, one entry per PRESETS key. group must be one of
// ['screens','lower-thirds','alerts','counters','frames'] — the gallery
// groups and orders its cards by these, in that order.
export const PRESET_META = {
  'starting-soon': {
    label: 'Starting Soon',
    group: 'screens',
    blurb: 'Full-screen hero: status label, brand name, accent bar, tagline.',
  },
  'brb': {
    label: 'Be Right Back',
    group: 'screens',
    blurb: 'The same hero, gently dimmed, with a BE RIGHT BACK label.',
  },
  'countdown': {
    label: 'Countdown',
    group: 'screens',
    blurb: 'Small caps label and an oversized timer readout on an accent bar.',
  },
  'stream-end': {
    label: 'Stream End',
    group: 'screens',
    blurb: 'Dimmed sign-off screen: THAT\u2019S A WRAP over the tagline.',
  },
  'just-chatting': {
    label: 'Just Chatting',
    group: 'lower-thirds',
    blurb: 'Dark bottom plate with a left accent edge and the brand name.',
  },
  'news-desk': {
    label: 'News Desk',
    group: 'lower-thirds',
    blurb: 'Stacked name + tagline plate with a full-width breaking ticker.',
  },
  'interview-third': {
    label: 'Interview Third',
    group: 'lower-thirds',
    blurb: 'Wider plate with name and role stacked on a left accent edge.',
  },
  'ticker-only': {
    label: 'Ticker Only',
    group: 'lower-thirds',
    blurb: 'One full-width headline bar across the very bottom of the frame.',
  },
  'follow-alert': {
    label: 'Follow Alert',
    group: 'alerts',
    blurb: 'Centered NEW FOLLOWER thank-you with an accent underline.',
  },
  'gift-alert': {
    label: 'Gift Alert',
    group: 'alerts',
    blurb: 'Gift banner flanked by accent bars; swap the {gift} token in.',
  },
  'winner-card': {
    label: 'Winner Card',
    group: 'alerts',
    blurb: 'Centered winner plate with an accent top strip; edit the name.',
  },
  'giveaway-raid': {
    label: 'Giveaway Raid',
    group: 'alerts',
    blurb: 'Raid-time giveaway card telling chat how to enter.',
  },
  'like-goal': {
    label: 'Like Goal',
    group: 'counters',
    blurb: 'Like-count headline over a thin full-width track bar.',
  },
  'follower-goal': {
    label: 'Follower Goal',
    group: 'counters',
    blurb: 'Follower-count headline over the same full-width track bar.',
  },
  'tip-jar': {
    label: 'Tip Jar',
    group: 'counters',
    blurb: 'Bottom-left corner plate with an accent edge for tip tracking.',
  },
  'podcast-2up': {
    label: 'Podcast 2-Up',
    group: 'frames',
    blurb: 'Twin name plates with accent underlines for two-person scenes.',
  },
  'minimal-corner': {
    label: 'Minimal Corner',
    group: 'frames',
    blurb: 'One small LIVE bug in the bottom-right corner, no plate.',
  },
  'vertical-hero': {
    label: 'Vertical Hero',
    group: 'frames',
    blurb: 'Center-band hero kept inside the safe zone for 1080x1920.',
  },
  'banner-top': {
    label: 'Banner Top',
    group: 'frames',
    blurb: 'Full-width top strip with an accent underline and status line.',
  },
  'chat-plate': {
    label: 'Chat Plate',
    group: 'frames',
    blurb: 'Tall left-edge plate with an accent edge, sized for a chat area.',
  },
};
