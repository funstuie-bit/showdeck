// DOM renderer. Same layer model as render-canvas.js, but as live DOM:
// supports optional text FX (outline stroke, drop shadow, backdrop pill).
import { sortLayers, resolveText } from './layers.js';

export function setLayerGeometry(el, l) {
  el.style.left = ((l.x - l.w / 2) * 100) + '%';
  el.style.top = ((l.y - l.h / 2) * 100) + '%';
  el.style.width = (l.w * 100) + '%';
  el.style.height = (l.h * 100) + '%';
}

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
    setLayerGeometry(el, l);
    Object.assign(el.style, {
      position: 'absolute',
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
      const sizePx = Math.max(6, (l.size ?? 0.08) * h);
      el.style.whiteSpace = 'pre';
      el.style.textAlign = l.align ?? 'center';
      el.style.color = (l.accent && brand) ? brand.accent : (l.fill ?? '#ffffff');
      const fam = l.font ? `'${l.font}', 'Montserrat', 'Arial Black', sans-serif` : "'Montserrat', 'Space Grotesk', 'Arial Black', Impact, sans-serif";
      el.style.fontFamily = fam;
      el.style.fontWeight = l.weight ?? 900;
      el.style.fontSize = sizePx + 'px';
      el.style.lineHeight = '1.15';
      if (l.align === 'left') el.style.justifyContent = 'flex-start';
      else if (l.align === 'right') el.style.justifyContent = 'flex-end';

      if (l.strokeWidth && Number(l.strokeWidth) > 0) {
        const sw = Math.max(1, (Number(l.strokeWidth) / 100) * sizePx);
        const sc = l.strokeColor || '#000000';
        el.style.webkitTextStroke = `${sw}px ${sc}`;
        el.style.paintOrder = 'stroke fill';
      }
      if (l.shadow) {
        const blur = Math.max(4, Math.round(sizePx * 0.22));
        const off = Math.max(2, Math.round(sizePx * 0.07));
        el.style.textShadow = `0 ${off}px ${blur}px rgba(0, 0, 0, 0.85)`;
      }
      if (l.pillBg) {
        el.style.background = l.pillColor || 'rgba(10, 12, 18, 0.78)';
        el.style.borderRadius = Math.max(8, Math.round(h * 0.02)) + 'px';
        el.style.padding = `0 ${Math.max(10, Math.round(sizePx * 0.35))}px`;
        el.style.boxSizing = 'border-box';
      }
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
