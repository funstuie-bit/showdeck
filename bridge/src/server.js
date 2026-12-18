// BACKSTAGE bridge — static UI + /events WebSocket (Phase 1, task 1.1).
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
export async function start({ uiDir, port, host = LOOPBACK_HOST, onClient, onAction } = {}) {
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

  const httpServer = createServer((req, res) => {
    serveStatic(req, res).catch((err) => {
      console.error(`[server] ${err && err.message ? err.message : err}`);
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
      }
      res.end('internal error');
    });
  });

  // /events WebSocket on the same HTTP server.
  const wss = new WebSocketServer({ server: httpServer, path: '/events' });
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
