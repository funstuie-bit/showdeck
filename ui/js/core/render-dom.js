// DOM renderer. Same layer model as render-canvas.js, but as live DOM:
// this is what OBS reads as a browser source and what editors preview.
// Sizes are px at the design size (w, h). OBS browser sources are set to
// the same px, so text renders identically on stream.
import { sortLayers, resolveText } from './layers.js';

export function renderDOM(layers, { w, h, brand }, container, { editable = false } = {}) {
  container.innerHTML = '';
  container.style.position = 'relative';
  container.style.overflow = 'hidden';
  if (w) container.style.width = w + 'px';
  if (h) container.style.height = h + 'px';
  const nodes = [];
  for (const l of sortLayers(layers)) {
    const el = document.createElement('div');
    el.dataset.layerId = l.id;
    Object.assign(el.style, {
      position: 'absolute',
      left: ((l.x - l.w / 2) * 100) + '%',
      top: ((l.y - l.h / 2) * 100) + '%',
      width: (l.w * 100) + '%',
      height: (l.h * 100) + '%',
      transform: l.rot ? `rotate(${l.rot}deg)` : 'none',
      opacity: Math.max(0, Math.min(1, l.opacity ?? 1)),
      zIndex: (l.z ?? 0) + 1,
      pointerEvents: editable ? 'auto' : 'none',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
    });
    if (l.type === 'text') {
      el.style.whiteSpace = 'pre';
      el.style.textAlign = l.align ?? 'center';
      el.style.color = (l.accent && brand) ? brand.accent : (l.fill ?? '#ffffff');
      el.style.fontFamily = "'Arial Black', Impact, system-ui, sans-serif";
      el.style.fontWeight = l.weight ?? 900;
      el.style.fontSize = Math.max(6, (l.size ?? 0.08) * h) + 'px';
      el.style.lineHeight = '1.15';
      el.textContent = resolveText(l.text, brand);
    } else if (l.type === 'image') {
      if (l.src) {
        const img = document.createElement('img');
        img.src = l.src;
        img.draggable = false;
        img.style.width = '100%';
        img.style.height = '100%';
        img.style.objectFit = l.fit ?? 'cover';
        el.appendChild(img);
      }
    } else { // bars and rect
      el.style.background = (l.accent && brand) ? brand.accent : (l.fill ?? '#ffffff');
      el.style.borderRadius = ((l.radius ?? 0.01) * h) + 'px';
    }
    container.appendChild(el);
    nodes.push({ id: l.id, el });
  }
  return nodes;
}
