// Canvas renderer + PNG export. Same layer model as render-dom.js, pixel output.
// Supports text outline stroke, drop shadow, and backdrop pill.
import { sortLayers, resolveText } from './layers.js';

const MAX_IMG_CACHE = 40;
const imgCache = new Map(); // src -> HTMLImageElement after decode (bounded LRU)

function cacheGet(src) {
  if (!imgCache.has(src)) return null;
  const img = imgCache.get(src);
  imgCache.delete(src);
  imgCache.set(src, img);
  return img;
}

function cacheSet(src, img) {
  if (imgCache.has(src)) imgCache.delete(src);
  imgCache.set(src, img);
  while (imgCache.size > MAX_IMG_CACHE) {
    const oldest = imgCache.keys().next().value;
    imgCache.delete(oldest);
  }
}

export function clearImageCache() {
  imgCache.clear();
}

export function imagesReady(layers) {
  const jobs = [];
  const pending = new Set();
  for (const l of layers) {
    if (l.type === 'image' && l.src) {
      if (cacheGet(l.src) || pending.has(l.src)) continue;
      pending.add(l.src);
      jobs.push(new Promise((res, rej) => {
        const img = new Image();
        img.onload = () => { cacheSet(l.src, img); res(); };
        img.onerror = () => rej(new Error('Failed to load image layer'));
        img.src = l.src;
      }));
    }
  }
  return Promise.all(jobs);
}

function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function renderCanvas(layers, { w, h, brand }, canvas) {
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  for (const l of sortLayers(layers)) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, l.opacity ?? 1));
    const cx = l.x * w, cy = l.y * h, lw = l.w * w, lh = l.h * h;
    ctx.translate(cx, cy);
    if (l.rot) ctx.rotate((l.rot * Math.PI) / 180);
    if (l.type === 'text') {
      // Clip to layer bounds to match render-dom.js overflow: hidden
      ctx.beginPath();
      ctx.rect(-lw / 2, -lh / 2, lw, lh);
      ctx.clip();

      const fill = (l.accent && brand) ? brand.accent : (l.fill ?? '#ffffff');
      const size = Math.max(6, (l.size ?? 0.08) * h);

      if (l.pillBg) {
        ctx.fillStyle = l.pillColor || 'rgba(10, 12, 18, 0.78)';
        roundRect(ctx, -lw / 2, -lh / 2, lw, lh, Math.max(8, h * 0.02));
        ctx.fill();
      }

      const fam = l.font ? `'${l.font}', 'Montserrat', 'Arial Black', sans-serif` : "'Montserrat', 'Space Grotesk', 'Arial Black', Impact, sans-serif";
      ctx.font = `${l.weight ?? 900} ${size}px ${fam}`;
      ctx.textAlign = l.align ?? 'center';
      ctx.textBaseline = 'middle';
      const lines = resolveText(l.text, brand).split('\n');
      const lineH = size * 1.15;
      const padX = l.pillBg ? Math.max(10, size * 0.35) : 0;
      const textX = l.align === 'left' ? -lw / 2 + padX : l.align === 'right' ? lw / 2 - padX : 0;

      if (l.shadow) {
        ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
        ctx.shadowBlur = Math.max(4, size * 0.22);
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = Math.max(2, size * 0.07);
      }

      if (l.strokeWidth && Number(l.strokeWidth) > 0) {
        ctx.lineWidth = Math.max(2, (Number(l.strokeWidth) / 100) * size * 2);
        ctx.strokeStyle = l.strokeColor || '#000000';
        ctx.lineJoin = 'round';
        lines.forEach((ln, i) => ctx.strokeText(ln, textX, (i - (lines.length - 1) / 2) * lineH));
      }

      ctx.fillStyle = fill;
      lines.forEach((ln, i) => ctx.fillText(ln, textX, (i - (lines.length - 1) / 2) * lineH));
    } else if (l.type === 'image') {
      const img = l.src ? cacheGet(l.src) : null;
      if (img) {
        const scale = l.fit === 'contain'
          ? Math.min(lw / img.naturalWidth, lh / img.naturalHeight)
          : Math.max(lw / img.naturalWidth, lh / img.naturalHeight);
        const dw = img.naturalWidth * scale, dh = img.naturalHeight * scale;
        ctx.beginPath();
        ctx.rect(-lw / 2, -lh / 2, lw, lh);
        ctx.clip();
        ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
      }
    } else { // bars and rect share the same draw
      const fill = (l.accent && brand) ? brand.accent : (l.fill ?? '#ffffff');
      ctx.fillStyle = fill;
      roundRect(ctx, -lw / 2, -lh / 2, lw, lh, (l.radius ?? 0.01) * h);
      ctx.fill();
    }
    ctx.restore();
  }
}

// Renders at design size, triggers a PNG download, resolves with the Blob.
export async function exportPNG(layers, opts, filename) {
  await imagesReady(layers);
  if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) {
    try { await document.fonts.ready; } catch { /* ignore */ }
  }
  const c = document.createElement('canvas');
  renderCanvas(layers, opts, c);
  const name = filename.endsWith('.png') ? filename : filename + '.png';
  return new Promise((res, rej) => {
    try {
      c.toBlob((blob) => {
        if (!blob) {
          rej(new Error('PNG encoding returned an empty blob'));
          return;
        }
        try {
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = name;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 4000);
          res(blob);
        } catch (err) {
          rej(err);
        }
      }, 'image/png');
    } catch (err) {
      rej(err);
    }
  });
}
