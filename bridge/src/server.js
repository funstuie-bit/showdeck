// BACKSTAGE bridge — static UI + /events WebSocket (Phase 1, task 1.1).
// Featured-comment relay (Phase C, task C3): POST/GET /featured, in memory.
// Loopback only: this module hard-refuses to bind anything but 127.0.0.1.

import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { WebSocketServer } from 'ws';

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

/** Hard gate: anything but 127.0.0.1 is a programming error. Refuse it. */
export function assertLoopback(host) {
  if (host !== LOOPBACK_HOST) {
    throw new Error(`refusing non-loopback bind: ${host}`);
  }
}

// ---------------------------------------------------------------------------
// Featured-comment relay (Phase C, task C3).
//
// The app page picks a chat comment to spotlight; the OBS widget route
// shows it. OBS's embedded browser cannot share localStorage with the app
// page, so the bridge relays the comment in memory instead: loopback only
// by construction, no persistence, no sockets of its own.

const FEATURED_USER_CAP = 80;
const FEATURED_TEXT_CAP = 300;
/** POST bodies are ~400 bytes legit; anything past 64 KiB is a runaway. */
const FEATURED_BODY_CAP = 64 * 1024;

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

/**
 * One featured comment in memory. Pure — no sockets, no HTTP — so node
 * tests drive it directly; start() makes one instance per server. set()
 * clamps user to 80 chars and text to 300, stamps ts (ms epoch) and keeps
 * only the latest object; get() returns a copy of it or null; reset()
 * clears back to null.
 *
 * @returns {{ set: (user: unknown, text: unknown) => void,
 *             get: () => ({user: string, text: string, ts: number} | null),
 *             reset: () => void }}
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

/** Collect a request body as a utf8 string, rejecting over capBytes. */
function readBody(req, capBytes) {
  return new Promise((resolveBody, rejectBody) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > capBytes) {
        rejectBody(new Error(`body exceeds ${capBytes} bytes`));
        return; // rejected: keep draining, do not buffer more
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolveBody(Buffer.concat(chunks).toString('utf8')));
    req.on('error', rejectBody);
  });
}

/**
 * Start the bridge server (loopback only).
 *
 * @param {object} opts
 * @param {string} opts.uiDir   directory holding the static UI files
 * @param {number} opts.port   port to listen on, on 127.0.0.1
 * @param {string} [opts.host] must be LOOPBACK_HOST (the default); anything
 *                             else throws 'refusing non-loopback bind'
 * @param {(ws: import('ws').WebSocket) => void} [opts.onClient]  called with each /events connection
 * @param {(action: object, ws: import('ws').WebSocket) => void} [opts.onAction]  called with each
 *                             JSON message a client sends, e.g. {do:'obs'|'keys', ...}
 * @returns {Promise<{server: import('node:http').Server, wss: WebSocketServer,
 *                    broadcast: (obj: object) => number, close: () => void}>}
 *          resolved once listening. `broadcast(obj)` JSON.stringifies obj and
 *          sends the string to every connected /events client (returns how
 *          many clients received it). `close()` drops all sockets and the
 *          HTTP listener.
 */
export async function start({ uiDir, port, host = LOOPBACK_HOST, onClient, onAction, onShutdown } = {}) {
  assertLoopback(host);
  if (typeof uiDir !== 'string' || uiDir === '') throw new Error('start(): uiDir is required');
  const uiRoot = resolve(uiDir);
  if (!existsSync(uiRoot)) {
    console.warn(`[server] ui dir does not exist yet: ${uiRoot} — serving 404s until the UI lands`);
  }

  async function serveStatic(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('method not allowed');
      return;
    }
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, `http://${host}:${port}`).pathname);
    } catch {
      res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('bad request');
      return;
    }
    const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    // Path-traversal safe: resolve lexically, then require the result to stay
    // inside uiRoot (rejects ../ escapes and absolute-form paths).
    const filePath = resolve(join(uiRoot, rel));
    if (filePath !== uiRoot && !filePath.startsWith(uiRoot + sep)) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('not found');
      return;
    }
    const type = CONTENT_TYPES[extname(filePath).toLowerCase()];
    if (!type) {
      // Unknown extension: refuse rather than guess.
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('not found');
      return;
    }
    let body;
    try {
      body = await readFile(filePath);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'content-type': type, 'content-length': body.length });
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  // Per-server featured store; makeFeaturedStore itself stays exported
  // for pure node tests.
  const featured = makeFeaturedStore();

  /**
   * /featured: POST {user, text} stores one comment (204, no body); GET
   * returns it as JSON, or 204 when nothing is stored. Routed before the
   * static fallback; other methods get the usual 405.
   */
  async function serveFeatured(req, res) {
    if (req.method === 'GET') {
      const item = featured.get();
      if (!item) {
        res.writeHead(204);
        res.end();
        return;
      }
      const body = JSON.stringify(item);
      res.writeHead(200, {
        'content-type': 'application/json; charset=utf-8',
        'content-length': Buffer.byteLength(body),
      });
      res.end(body);
      return;
    }
    if (req.method === 'POST') {
      if (!originAllowed(req)) {
        res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('forbidden origin');
        return;
      }
      let raw;
      try {
        raw = await readBody(req, FEATURED_BODY_CAP);
      } catch {
        res.writeHead(413, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('payload too large');
        return;
      }
      let body;
      try {
        body = JSON.parse(raw);
      } catch {
        res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('bad request');
        return;
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('bad request');
        return;
      }
      featured.set(body.user, body.text);
      res.writeHead(204);
      res.end();
      return;
    }
    res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('method not allowed');
  }

  /**
   * Route dispatch: /featured first, then the static file fallback. A URL
   * too malformed to parse falls through to serveStatic, which answers
   * with its own 400.
   */
  async function dispatch(req, res) {
    let pathname = null;
    try {
      pathname = decodeURIComponent(new URL(req.url, `http://${host}:${port}`).pathname);
    } catch {
      // serveStatic re-parses and answers 400 itself.
    }
    // POST /shutdown: the UI's stop button. Two gates: a loopback origin
    // (originAllowed) AND the X-Requested-With header — a custom header
    // forces a CORS preflight on any foreign page, and this server never
    // answers preflights, so a website in another tab cannot fire this.
    // The 204 is sent before onShutdown() so the UI sees it land.
    if (pathname === '/shutdown') {
      if (req.method !== 'POST') {
        res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('method not allowed');
        return;
      }
      if (!originAllowed(req) ||
          String(req.headers['x-requested-with'] || '').toLowerCase() !== 'backstage') {
        res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('forbidden');
        return;
      }
      res.writeHead(204);
      res.end();
      if (typeof onShutdown === 'function') onShutdown();
      return;
    }
    if (pathname === '/featured') await serveFeatured(req, res);
    else await serveStatic(req, res);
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

  // /events WebSocket on the same HTTP server. verifyClient runs the same
  // loopback origin rule as the HTTP routes: a page on another site must
  // not be able to open a socket into your stream events.
  const wss = new WebSocketServer({
    server: httpServer,
    path: '/events',
    verifyClient(info, cb) { cb(originAllowed(info.req), 403, 'forbidden origin'); },
  });
  const clients = new Set();

  wss.on('connection', (ws) => {
    clients.add(ws);
    ws.on('message', (data) => {
      let action;
      try {
        action = JSON.parse(typeof data === 'string' ? data : data.toString('utf8'));
      } catch {
        return; // frames that are not valid JSON are ignored
      }
      if (action && typeof action === 'object' && typeof onAction === 'function') {
        onAction(action, ws);
      }
    });
    ws.on('close', () => { clients.delete(ws); });
    ws.on('error', () => { clients.delete(ws); });
    if (typeof onClient === 'function') onClient(ws);
  });

  /** broadcast(obj): one-line JSON string to every connected /events client. */
  function broadcast(obj) {
    const line = typeof obj === 'string' ? obj : JSON.stringify(obj);
    let sent = 0;
    for (const ws of clients) {
      if (ws.readyState === ws.OPEN) {
        ws.send(line);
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

  return { server: httpServer, wss, broadcast, close };
}
