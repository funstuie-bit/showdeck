// Shared layer model. Every geometric field is a 0..1 fraction of the canvas,
// so one layout renders identically at 1920x1080, 1080x1920 and 1280x720.
// Pure module: no DOM, no storage, node-testable.

export const LAYER_TYPES = ['text', 'image', 'bars', 'rect'];

export function newLayer(type) {
  const id = (globalThis.crypto && globalThis.crypto.randomUUID)
    ? globalThis.crypto.randomUUID()
    : 'L' + Math.random().toString(36).slice(2, 10);
  const base = { id, type, x: 0.5, y: 0.5, w: 0.3, h: 0.2, rot: 0, opacity: 1, z: 0 };
  if (type === 'text') {
    return { ...base, text: 'Double-click to edit', size: 0.08, fill: '#ffffff',
             accent: false, align: 'center', weight: 900 };
  }
  if (type === 'image') return { ...base, src: null, fit: 'cover' };
  if (type === 'bars') return { ...base, fill: '#ffffff', accent: false, radius: 0.02 };
  return { ...base, fill: '#ffffff', accent: false, radius: 0.01 };
}

// Brand placeholders, resolved at render time by both renderers.
// {brand.name} {brand.tagline} {brand.accent} {handle.kick} {handle.twitch} ...
export function resolveText(text, brand) {
  if (!text) return '';
  return String(text)
    .replace(/\{brand\.name\}/g, () => (brand?.name ?? ''))
    .replace(/\{brand\.tagline\}/g, () => (brand?.tagline ?? ''))
    .replace(/\{brand\.accent\}/g, () => (brand?.accent ?? '#e63946'))
    .replace(/\{handle\.(\w+)\}/g, (m, k) => (brand?.handles?.[k] ?? ''));
}

export function sortLayers(layers) {
  return [...layers].sort((a, b) => (a.z ?? 0) - (b.z ?? 0));
}

export function cloneLayers(layers) {
  return JSON.parse(JSON.stringify(layers));
}

// Bounding box in fractions, useful for hit-testing in editors.
export function layerBox(l) {
  return { x0: l.x - l.w / 2, y0: l.y - l.h / 2, x1: l.x + l.w / 2, y1: l.y + l.h / 2 };
}
