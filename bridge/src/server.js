// SHOWDECK bridge — static UI + /events WebSocket + local sync & control APIs.
// Loopback only: this module hard-refuses to bind anything but 127.0.0.1.

import { createServer } from 'node:http';
import { existsSync, mkdirSync } from 'node:fs';
import { readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { WebSocketServer } from 'ws';
import { makeStateStore } from './state.js';
import { makeAnalyticsReader } from './analytics.js';

/** The only host this server will ever listen on. */
export const LOOPBACK_HOST = '127.0.0.1';

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.sh': 'text/plain; charset=utf-8',
  '.ps1': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

const AUDIO_CONTENT_TYPES = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.webm': 'audio/webm',
};

const MEDIA_CONTENT_TYPES = {
  '.gif': 'image/gif',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
};

/** Hard gate: anything but 127.0.0.1 is a programming error. Refuse it. */
export function assertLoopback(host) {
  if (host !== LOOPBACK_HOST) {
    throw new Error(`refusing non-loopback bind: ${host}`);
  }
}

const FEATURED_USER_CAP = 80;
const FEATURED_TEXT_CAP = 300;
const FEATURED_BODY_CAP = 64 * 1024;
const STATE_BODY_CAP = 512 * 1024;
const SOUND_BODY_CAP = 5 * 1024 * 1024; // 5 MiB max per custom sound file
const MEDIA_BODY_CAP = 15 * 1024 * 1024; // 15 MiB max per custom alert image/GIF/video

/** Loopback origin check for browser-initiated requests. Allowed: no Origin
 *  header at all (curl, OBS's embedded browser, other local clients) and
 *  pages served from this bridge itself (http://127.0.0.1:<any>). Anything
 *  else — a random website trying to POST into your bridge from a tab — is
 *  rejected with 403 / refused at the WS handshake. */
export function originAllowed(req) {
  const o = req && req.headers && req.headers.origin;
  if (!o) return true;
  return /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(String(o));
}

function hasShowdeckHeader(req) {
  const v = String((req && req.headers && req.headers['x-requested-with']) || '').toLowerCase();
  return v === 'showdeck' || v === 'backstage';
}

/** Allow loopback origins OR official browser extension with X-Requested-With: showdeck-ext. */
export function ingestOriginAllowed(req) {
  if (originAllowed(req)) return true;
  const o = String((req && req.headers && req.headers.origin) || '');
  const xrw = String((req && req.headers && req.headers['x-requested-with']) || '').toLowerCase();
  if (/^(chrome|moz|safari-web)-extension:\/\/[a-z0-9-]+$/i.test(o) && xrw === 'showdeck-ext') {
    return true;
  }
  return false;
}

/**
 * One featured comment in memory. Pure — no sockets, no HTTP — so node
 * tests drive it directly; start() uses stateStore for the live server.
 */
export function makeFeaturedStore() {
  let featured = null;
  return {
    set(user, text) {
      featured = {
        user: String(user ?? '').slice(0, FEATURED_USER_CAP),
        text: String(text ?? '').slice(0, FEATURED_TEXT_CAP),
        ts: Date.now(),
      };
    },
    get() {
      return featured ? { ...featured } : null;
    },
    reset() {
      featured = null;
    },
  };
}

/** Collect a request body as a Buffer, rejecting over capBytes. */
function readBodyBuf(req, capBytes) {
  return new Promise((resolveBody, rejectBody) => {
    const chunks = [];
    let size = 0;
    let failed = false;
    req.on('data', (chunk) => {
      if (failed) return;
      size += chunk.length;
      if (size > capBytes) {
        failed = true;
        rejectBody(new Error(`body exceeds ${capBytes} bytes`));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!failed) resolveBody(Buffer.concat(chunks));
    });
    req.on('error', (err) => {
      if (!failed) {
        failed = true;
        rejectBody(err);
      }
    });
  });
}

async function readBody(req, capBytes) {
  return (await readBodyBuf(req, capBytes)).toString('utf8');
}

function sendJson(res, statusCode, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  });
  res.end(body);
}

function sendText(res, statusCode, text) {
  res.writeHead(statusCode, { 'content-type': 'text/plain; charset=utf-8' });
  res.end(text);
}

/** Sanitize a custom sound filename: safe lowercase slug + allowed audio extension. */
export function sanitizeSoundFilename(rawName) {
  const s = String(rawName || '').trim();
  const ext = extname(s).toLowerCase();
  if (!AUDIO_CONTENT_TYPES[ext]) return null;
  const stem = s.slice(0, -ext.length)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  if (!stem) return null;
  return { filename: stem + ext, id: stem, ext };
}

/** Sanitize a custom alert media filename (GIF, PNG, WebP, JPG, WebM, MP4). */
export function sanitizeMediaFilename(rawName) {
  const s = String(rawName || '').trim();
  const ext = extname(s).toLowerCase();
  if (!MEDIA_CONTENT_TYPES[ext]) return null;
  const stem = s.slice(0, -ext.length)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  if (!stem) return null;
  const kind = ext === '.webm' || ext === '.mp4' ? 'video' : 'image';
  return { filename: stem + ext, id: stem, ext, kind };
}

/**
 * Start the bridge server (loopback only).
 */
export async function start({
  uiDir,
  port,
  host = LOOPBACK_HOST,
  stateStore,
  loyaltyStore,
  sessionsDir,
  soundsDir,
  mediaDir,
  onClient,
  onAction,
  onShutdown,
  onStatus,
  onConnect,
  onObs,
  onPlatforms,
  onIngest,
  onRedeemAction,
} = {}) {
  assertLoopback(host);
  if (typeof uiDir !== 'string' || uiDir === '') throw new Error('start(): uiDir is required');
  const uiRoot = resolve(uiDir);
  if (!existsSync(uiRoot)) {
    console.warn(`[server] ui dir does not exist yet: ${uiRoot} — serving 404s until the UI lands`);
  }

  const store = stateStore || makeStateStore();
  const sessRoot = sessionsDir ? resolve(sessionsDir) : null;
  const soundRoot = soundsDir ? resolve(soundsDir) : null;
  const mediaRoot = mediaDir ? resolve(mediaDir) : null;

  async function listMedia() {
    if (!mediaRoot || !existsSync(mediaRoot)) return [];
    const entries = await readdir(mediaRoot, { withFileTypes: true });
    const list = [];
    for (const ent of entries) {
      if (!ent.isFile()) continue;
      const safe = sanitizeMediaFilename(ent.name);
      if (!safe) continue;
      list.push({
        id: safe.id,
        filename: ent.name,
        kind: safe.kind,
        url: '/media/' + encodeURIComponent(ent.name),
      });
    }
    list.sort((a, b) => a.id.localeCompare(b.id));
    return list;
  }

  async function listSounds() {
    if (!soundRoot || !existsSync(soundRoot)) return [];
    const entries = await readdir(soundRoot, { withFileTypes: true });
    const list = [];
    for (const ent of entries) {
      if (!ent.isFile()) continue;
      const ext = extname(ent.name).toLowerCase();
      if (!AUDIO_CONTENT_TYPES[ext]) continue;
      const id = ent.name.slice(0, -ext.length);
      list.push({ id, filename: ent.name, url: '/sounds/' + encodeURIComponent(ent.name) });
    }
    list.sort((a, b) => a.id.localeCompare(b.id));
    return list;
  }

  function sessionVersion(st) {
    return [st.dev, st.ino, st.size, st.mtimeMs, st.ctimeMs].join(':');
  }

  async function listSessions(withVersion = false) {
    if (!sessRoot || !existsSync(sessRoot)) return [];
    const entries = await readdir(sessRoot, { withFileTypes: true });
    const list = [];
    for (const ent of entries) {
      if (!ent.isFile() || !ent.name.endsWith('.jsonl')) continue;
      try {
        const st = await stat(join(sessRoot, ent.name));
        const meta = { name: ent.name, size: st.size, mtime: st.mtimeMs };
        if (withVersion) meta.version = sessionVersion(st);
        list.push(meta);
      } catch {
        // skip unreadable file
      }
    }
    list.sort((a, b) => b.mtime - a.mtime);
    return list.slice(0, 30);
  }

  async function serveStatic(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return sendText(res, 405, 'method not allowed');
    }
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, `http://${host}:${port}`).pathname);
    } catch {
      return sendText(res, 400, 'bad request');
    }
    const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const filePath = resolve(join(uiRoot, rel));
    if (filePath !== uiRoot && !filePath.startsWith(uiRoot + sep)) {
      return sendText(res, 404, 'not found');
    }
    const type = CONTENT_TYPES[extname(filePath).toLowerCase()];
    if (!type) return sendText(res, 404, 'not found');
    let body;
    try {
      body = await readFile(filePath);
    } catch {
      return sendText(res, 404, 'not found');
    }
    res.writeHead(200, { 'content-type': type, 'content-length': body.length });
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  async function serveFeatured(req, res) {
    if (req.method === 'GET') {
      const item = store.getFeatured();
      if (!item) {
        res.writeHead(204);
        res.end();
        return;
      }
      return sendJson(res, 200, item);
    }
    if (req.method === 'DELETE') {
      if (!originAllowed(req)) return sendText(res, 403, 'forbidden origin');
      store.clearFeatured();
      broadcast({ type: 'featured', item: null, ts: Date.now() });
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method === 'POST') {
      if (!originAllowed(req)) return sendText(res, 403, 'forbidden origin');
      let raw;
      try {
        raw = await readBody(req, FEATURED_BODY_CAP);
      } catch {
        return sendText(res, 413, 'payload too large');
      }
      let body;
      try {
        body = JSON.parse(raw);
      } catch {
        return sendText(res, 400, 'bad request');
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return sendText(res, 400, 'bad request');
      }
      if (body.clear) {
        store.clearFeatured();
        broadcast({ type: 'featured', item: null, ts: Date.now() });
      } else {
        const item = store.setFeatured(body.user, body.text, body.platform || '');
        broadcast({ type: 'featured', item, ts: Date.now() });
      }
      res.writeHead(204);
      res.end();
      return;
    }
    return sendText(res, 405, 'method not allowed');
  }

  async function serveState(req, res) {
    if (req.method === 'GET') {
      return sendJson(res, 200, store.get());
    }
    if (req.method === 'POST') {
      if (!originAllowed(req)) return sendText(res, 403, 'forbidden origin');
      let raw;
      try {
        raw = await readBody(req, STATE_BODY_CAP);
      } catch {
        return sendText(res, 413, 'payload too large');
      }
      let body;
      try {
        body = JSON.parse(raw);
      } catch {
        return sendText(res, 400, 'bad request');
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return sendText(res, 400, 'bad request');
      }
      const next = store.patch(body);
      const frame = { type: 'state', state: next, ts: Date.now() };
      // All clients receive a full snapshot on connection and on every brand
      // edit. On other writes the studio already has the current logo.
      const compact = 'brand' in body ? null : { ...frame, state: { ...next, brand: undefined } };
      broadcast(frame, compact);
      if (req.headers.prefer === 'return=minimal') {
        res.writeHead(204, { 'Preference-Applied': 'return=minimal' });
        return res.end();
      }
      return sendJson(res, 200, next);
    }
    return sendText(res, 405, 'method not allowed');
  }

  async function serveSoundStatic(req, res, filename) {
    if (!soundRoot) return sendText(res, 404, 'not found');
    if (req.method !== 'GET' && req.method !== 'HEAD') return sendText(res, 405, 'method not allowed');
    const safe = sanitizeSoundFilename(filename);
    if (!safe) return sendText(res, 404, 'not found');
    const filePath = resolve(join(soundRoot, safe.filename));
    if (!filePath.startsWith(soundRoot + sep)) return sendText(res, 404, 'not found');
    let body;
    try {
      body = await readFile(filePath);
    } catch {
      return sendText(res, 404, 'not found');
    }
    res.writeHead(200, {
      'content-type': AUDIO_CONTENT_TYPES[safe.ext],
      'content-length': body.length,
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  async function serveApiSounds(req, res, rest) {
    if (!soundRoot) return sendJson(res, 200, { sounds: [] });
    if (req.method === 'GET' && !rest) {
      return sendJson(res, 200, { sounds: await listSounds() });
    }
    if (req.method === 'POST' && !rest) {
      if (!originAllowed(req) || !hasShowdeckHeader(req)) return sendText(res, 403, 'forbidden');
      const rawName = req.headers['x-sound-name'] || '';
      const safe = sanitizeSoundFilename(rawName);
      if (!safe) return sendText(res, 400, 'invalid sound filename (allowed: .mp3, .wav, .ogg, .m4a, .webm)');
      let buf;
      try {
        buf = await readBodyBuf(req, SOUND_BODY_CAP);
      } catch {
        return sendText(res, 413, 'sound file too large (max 5 MiB)');
      }
      if (!buf.length) return sendText(res, 400, 'empty sound file');
      mkdirSync(soundRoot, { recursive: true });
      const filePath = resolve(join(soundRoot, safe.filename));
      if (!filePath.startsWith(soundRoot + sep)) return sendText(res, 400, 'invalid path');
      await writeFile(filePath, buf);
      const sounds = await listSounds();
      broadcast({ type: 'sounds-changed', sounds, ts: Date.now() });
      return sendJson(res, 200, {
        added: { id: safe.id, filename: safe.filename, url: '/sounds/' + encodeURIComponent(safe.filename) },
        sounds,
      });
    }
    if (req.method === 'DELETE' && rest) {
      if (!originAllowed(req) || !hasShowdeckHeader(req)) return sendText(res, 403, 'forbidden');
      const safe = sanitizeSoundFilename(rest);
      if (!safe) return sendText(res, 404, 'not found');
      const filePath = resolve(join(soundRoot, safe.filename));
      if (!filePath.startsWith(soundRoot + sep)) return sendText(res, 404, 'not found');
      try {
        await unlink(filePath);
      } catch {
        return sendText(res, 404, 'not found');
      }
      const sounds = await listSounds();
      broadcast({ type: 'sounds-changed', sounds, ts: Date.now() });
      return sendJson(res, 200, { sounds });
    }
    return sendText(res, 405, 'method not allowed');
  }

  async function serveApiSessions(req, res, rest) {
    if (req.method !== 'GET') return sendText(res, 405, 'method not allowed');
    if (!sessRoot) return sendJson(res, 200, { sessions: [] });
    if (!rest) {
      return sendJson(res, 200, { sessions: await listSessions() });
    }
    if (!/^[a-z0-9._-]+\.jsonl$/i.test(rest)) return sendText(res, 404, 'not found');
    const filePath = resolve(join(sessRoot, rest));
    if (!filePath.startsWith(sessRoot + sep)) return sendText(res, 404, 'not found');
    try {
      const body = await readFile(filePath);
      res.writeHead(200, {
        'content-type': 'application/x-ndjson; charset=utf-8',
        'content-length': body.length,
        'cache-control': 'no-store',
      });
      res.end(body);
    } catch {
      sendText(res, 404, 'not found');
    }
  }

  async function serveMediaStatic(req, res, filename) {
    if (!mediaRoot) return sendText(res, 404, 'not found');
    if (req.method !== 'GET' && req.method !== 'HEAD') return sendText(res, 405, 'method not allowed');
    const safe = sanitizeMediaFilename(filename);
    if (!safe) return sendText(res, 404, 'not found');
    const filePath = resolve(join(mediaRoot, safe.filename));
    if (!filePath.startsWith(mediaRoot + sep)) return sendText(res, 404, 'not found');
    let body;
    try {
      body = await readFile(filePath);
    } catch {
      return sendText(res, 404, 'not found');
    }
    res.writeHead(200, {
      'content-type': MEDIA_CONTENT_TYPES[safe.ext],
      'content-length': body.length,
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  async function serveApiMedia(req, res, rest) {
    if (!mediaRoot) return sendJson(res, 200, { media: [] });
    if (req.method === 'GET' && !rest) {
      return sendJson(res, 200, { media: await listMedia() });
    }
    if (req.method === 'POST' && !rest) {
      if (!originAllowed(req) || !hasShowdeckHeader(req)) return sendText(res, 403, 'forbidden');
      const rawName = req.headers['x-media-name'] || '';
      const safe = sanitizeMediaFilename(rawName);
      if (!safe) return sendText(res, 400, 'invalid media filename (allowed: .gif, .png, .webp, .jpg, .webm, .mp4)');
      let buf;
      try {
        buf = await readBodyBuf(req, MEDIA_BODY_CAP);
      } catch {
        return sendText(res, 413, 'media file too large (max 15 MiB)');
      }
      if (!buf.length) return sendText(res, 400, 'empty media file');
      mkdirSync(mediaRoot, { recursive: true });
      const filePath = resolve(join(mediaRoot, safe.filename));
      if (!filePath.startsWith(mediaRoot + sep)) return sendText(res, 400, 'invalid path');
      await writeFile(filePath, buf);
      const media = await listMedia();
      broadcast({ type: 'media-changed', media, ts: Date.now() });
      return sendJson(res, 200, {
        added: {
          id: safe.id,
          filename: safe.filename,
          kind: safe.kind,
          url: '/media/' + encodeURIComponent(safe.filename),
        },
        media,
      });
    }
    if (req.method === 'DELETE' && rest) {
      if (!originAllowed(req) || !hasShowdeckHeader(req)) return sendText(res, 403, 'forbidden');
      const safe = sanitizeMediaFilename(rest);
      if (!safe) return sendText(res, 404, 'not found');
      const filePath = resolve(join(mediaRoot, safe.filename));
      if (!filePath.startsWith(mediaRoot + sep)) return sendText(res, 404, 'not found');
      try {
        await unlink(filePath);
      } catch {
        return sendText(res, 404, 'not found');
      }
      const media = await listMedia();
      broadcast({ type: 'media-changed', media, ts: Date.now() });
      return sendJson(res, 200, { media });
    }
    return sendText(res, 405, 'method not allowed');
  }

  async function serveApiIngest(req, res) {
    const reqOrigin = req.headers && req.headers.origin;
    if (req.method === 'OPTIONS') {
      const extOrigin = typeof reqOrigin === 'string' && /^(chrome|moz|safari-web)-extension:\/\/[a-z0-9-]+$/i.test(reqOrigin);
      if (originAllowed(req) || extOrigin) {
        res.writeHead(204, {
          ...(reqOrigin ? { 'access-control-allow-origin': reqOrigin } : {}),
          'access-control-allow-methods': 'POST, OPTIONS',
          'access-control-allow-headers': 'content-type, x-requested-with',
          'access-control-max-age': '600',
        });
        res.end();
        return;
      }
      return sendText(res, 403, 'forbidden origin');
    }
    if (req.method !== 'POST') return sendText(res, 405, 'method not allowed');
    if (!ingestOriginAllowed(req)) return sendText(res, 403, 'forbidden origin');
    let raw;
    try {
      raw = await readBody(req, FEATURED_BODY_CAP);
    } catch {
      return sendText(res, 413, 'payload too large');
    }
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return sendText(res, 400, 'bad request');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return sendText(res, 400, 'bad request');
    }
    const ev = typeof onIngest === 'function'
      ? await onIngest(body)
      : (() => {
          const fallback = {
            type: String(body.type || 'comment').slice(0, 32),
            platform: String(body.platform || 'custom').toLowerCase().slice(0, 24),
            user: String(body.user || 'viewer').slice(0, 80),
            text: typeof body.text === 'string' ? body.text.slice(0, 400) : undefined,
            gift: typeof body.gift === 'string' ? body.gift.slice(0, 80) : undefined,
            diamonds: Number.isFinite(Number(body.diamonds)) ? Number(body.diamonds) : undefined,
            count: Number.isFinite(Number(body.count)) ? Number(body.count) : undefined,
            ts: Date.now(),
          };
          broadcast(fallback);
          return fallback;
        })();
    const payload = JSON.stringify({ ok: true, event: ev });
    res.writeHead(200, {
      'content-type': 'application/json; charset=utf-8',
      'content-length': Buffer.byteLength(payload),
      'cache-control': 'no-store',
      ...(reqOrigin ? { 'access-control-allow-origin': reqOrigin } : {}),
    });
    res.end(payload);
  }

  const readAnalytics = makeAnalyticsReader(name => readFile(join(sessRoot, name), 'utf8'), {
    isCurrent: async (name, version) => sessionVersion(await stat(join(sessRoot, name))) === version,
  });

  async function serveApiAnalytics(req, res) {
    if (req.method !== 'GET') return sendText(res, 405, 'method not allowed');
    const entries = await listSessions(true);
    return sendJson(res, 200, await readAnalytics(entries));
  }

  async function serveApiLoyalty(req, res, sub) {
    if (!loyaltyStore) return sendJson(res, 200, { enabled: false, topViewers: [], recentRedemptions: [] });
    if (req.method === 'GET' && !sub) {
      return sendJson(res, 200, loyaltyStore.snapshot(100));
    }
    if (req.method !== 'POST') return sendText(res, 405, 'method not allowed');
    if (!originAllowed(req) || !hasShowdeckHeader(req)) return sendText(res, 403, 'forbidden');

    let raw;
    try { raw = await readBody(req, FEATURED_BODY_CAP); } catch { return sendText(res, 413, 'payload too large'); }
    let body = {};
    if (raw.trim()) {
      try { body = JSON.parse(raw); } catch { return sendText(res, 400, 'bad request'); }
    }

    if (sub === 'config') {
      loyaltyStore.setConfig(body);
      const snap = loyaltyStore.snapshot(100);
      broadcast({ type: 'loyalty-updated', loyalty: snap, ts: Date.now() });
      return sendJson(res, 200, snap);
    }
    if (sub === 'adjust') {
      const viewer = loyaltyStore.adjustPoints(body.user, body.delta, body.platform || 'tiktok');
      const snap = loyaltyStore.snapshot(100);
      broadcast({ type: 'loyalty-updated', loyalty: snap, ts: Date.now() });
      return sendJson(res, 200, { ok: Boolean(viewer), viewer, loyalty: snap });
    }
    if (sub === 'redeem') {
      const out = loyaltyStore.redeem(body.user, body.reward);
      const snap = loyaltyStore.snapshot(100);
      if (out.ok) {
        broadcast({ type: 'loyalty-updated', loyalty: snap, ts: Date.now() });
        if (typeof onRedeemAction === 'function') onRedeemAction(out.redemption);
      }
      return sendJson(res, out.ok ? 200 : 400, { ...out, loyalty: snap });
    }
    if (sub === 'reset') {
      loyaltyStore.resetViewers();
      const snap = loyaltyStore.snapshot(100);
      broadcast({ type: 'loyalty-updated', loyalty: snap, ts: Date.now() });
      return sendJson(res, 200, snap);
    }
    return sendText(res, 404, 'not found');
  }

  async function serveControlJson(req, res, handler) {
    if (req.method !== 'POST') return sendText(res, 405, 'method not allowed');
    if (!originAllowed(req) || !hasShowdeckHeader(req)) return sendText(res, 403, 'forbidden');
    if (typeof handler !== 'function') return sendText(res, 501, 'not configured');
    let raw;
    try {
      raw = await readBody(req, FEATURED_BODY_CAP);
    } catch {
      return sendText(res, 413, 'payload too large');
    }
    let body = {};
    if (raw.trim()) {
      try {
        body = JSON.parse(raw);
      } catch {
        return sendText(res, 400, 'bad request');
      }
    }
    const result = await handler(body);
    return sendJson(res, 200, result || { ok: true });
  }

  async function dispatch(req, res) {
    let pathname = null;
    try {
      pathname = decodeURIComponent(new URL(req.url, `http://${host}:${port}`).pathname);
    } catch {
      // serveStatic re-parses and answers 400 itself.
    }

    if (pathname === '/shutdown') {
      if (req.method !== 'POST') return sendText(res, 405, 'method not allowed');
      if (!originAllowed(req) || !hasShowdeckHeader(req)) return sendText(res, 403, 'forbidden');
      res.writeHead(204);
      res.end();
      if (typeof onShutdown === 'function') onShutdown();
      return;
    }
    if (pathname === '/featured') return serveFeatured(req, res);
    if (pathname === '/state') return serveState(req, res);
    if (pathname === '/api/status') {
      if (req.method !== 'GET') return sendText(res, 405, 'method not allowed');
      const [sounds, media, sessions] = await Promise.all([
        listSounds(),
        listMedia(),
        listSessions(),
      ]);
      const info = typeof onStatus === 'function' ? await onStatus() : {};
      const loyalty = loyaltyStore ? loyaltyStore.snapshot(50) : null;
      return sendJson(res, 200, { ...info, sounds, media, sessions, loyalty, state: store.get() });
    }
    if (pathname === '/api/connect') return serveControlJson(req, res, onConnect);
    if (pathname === '/api/obs') return serveControlJson(req, res, onObs);
    if (pathname === '/api/platforms') return serveControlJson(req, res, onPlatforms);
    if (pathname === '/api/ingest') return serveApiIngest(req, res);
    if (pathname === '/api/analytics') return serveApiAnalytics(req, res);
    if (pathname === '/api/loyalty') return serveApiLoyalty(req, res, '');
    if (pathname && pathname.startsWith('/api/loyalty/')) {
      return serveApiLoyalty(req, res, pathname.slice('/api/loyalty/'.length));
    }
    if (pathname === '/api/sounds') return serveApiSounds(req, res, '');
    if (pathname && pathname.startsWith('/api/sounds/')) {
      return serveApiSounds(req, res, pathname.slice('/api/sounds/'.length));
    }
    if (pathname && pathname.startsWith('/sounds/')) {
      return serveSoundStatic(req, res, pathname.slice('/sounds/'.length));
    }
    if (pathname === '/api/media') return serveApiMedia(req, res, '');
    if (pathname && pathname.startsWith('/api/media/')) {
      return serveApiMedia(req, res, pathname.slice('/api/media/'.length));
    }
    if (pathname && pathname.startsWith('/media/')) {
      return serveMediaStatic(req, res, pathname.slice('/media/'.length));
    }
    if (pathname === '/api/sessions') return serveApiSessions(req, res, '');
    if (pathname && pathname.startsWith('/api/sessions/')) {
      return serveApiSessions(req, res, pathname.slice('/api/sessions/'.length));
    }
    return serveStatic(req, res);
  }

  const httpServer = createServer((req, res) => {
    dispatch(req, res).catch((err) => {
      console.error(`[server] ${err && err.message ? err.message : err}`);
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
      }
      res.end('internal error');
    });
  });

  const wss = new WebSocketServer({
    server: httpServer,
    path: '/events',
    verifyClient(info, cb) { cb(originAllowed(info.req), 403, 'forbidden origin'); },
  });
  const clients = new Set();
  const compactClients = new WeakSet();
  const displays = new WeakSet();

  wss.on('connection', (ws, req) => {
    clients.add(ws);
    const query = new URLSearchParams(req.url.split('?')[1]);
    if (query.get('brand') === 'on-change') compactClients.add(ws);
    if (query.get('loyalty') === 'off') displays.add(ws);
    // Immediately hydrate every newly connected client (including OBS browser
    // sources) with the latest synced state.
    ws.send(JSON.stringify({ type: 'state', state: store.get(), ts: Date.now() }));
    ws.on('message', (data) => {
      let action;
      try {
        action = JSON.parse(typeof data === 'string' ? data : data.toString('utf8'));
      } catch {
        return;
      }
      if (action?.do === 'subscribe-loyalty') {
        // Navigation from a display into the studio keeps the event stream live.
        if (displays.delete(ws) && loyaltyStore) {
          ws.send(JSON.stringify({ type: 'loyalty-updated', loyalty: loyaltyStore.snapshot(50), ts: Date.now() }));
        }
        return;
      }
      if (action && typeof action === 'object' && typeof onAction === 'function') {
        onAction(action, ws);
      }
    });
    ws.on('close', () => { clients.delete(ws); });
    ws.on('error', () => { clients.delete(ws); });
    if (typeof onClient === 'function') onClient(ws);
  });

  function broadcast(obj, compact = null) {
    // Serialise each format only if a connected client needs it.
    let line = typeof obj === 'string' ? obj : undefined;
    let compactLine;
    let sent = 0;
    for (const ws of clients) {
      if (ws.readyState === ws.OPEN) {
        if (obj?.type === 'loyalty-updated' && displays.has(ws)) continue;
        if (compact && compactClients.has(ws)) ws.send(compactLine ??= JSON.stringify(compact));
        else ws.send(line ??= JSON.stringify(obj));
        sent++;
      }
    }
    return sent;
  }

  function close() {
    for (const ws of clients) ws.terminate();
    clients.clear();
    wss.close();
    httpServer.close();
  }

  await new Promise((resolveListen, rejectListen) => {
    const onError = (err) => rejectListen(err);
    httpServer.once('error', onError);
    httpServer.listen(port, host, () => {
      httpServer.removeListener('error', onError);
      resolveListen();
    });
  });

  return { server: httpServer, wss, broadcast, close, stateStore: store };
}
