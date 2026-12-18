// BACKSTAGE — overlay preset library (Phase 2, task 2.1).
//
// Every preset is a plain array of layers in the EXACT layers.js schema:
// fraction geometry (0..1, center-anchored: x/y are the layer CENTER) plus
// the type-specific fields, so one preset renders identically at 1280x720
// (editor stage), 1920x1080 and 1080x1920 (PNG export).
//
// Pure data module: no DOM, no imports, no side effects — node-testable.
// The editor loads these with cloneLayers(), never mutating the originals.

export const PRESETS = {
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
};
