#!/usr/bin/env bun
// SHOWDECK — offline obs-websocket v5 mock (Phase 3 end-to-end target).
//
// Speaks obs-websocket v5 protocol (Hello with d.authentication, verified
// Identify auth, and RequestResponse with result: true, code: 100).
// Run: bun bridge/tests/obs-mock.js   (listens on 127.0.0.1:4499)

import { appendFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { v5AuthHash } from '../src/obs.js';

const PORT = 4499;
const PASSWORD = 'hunter2';
const SALT = 'c2FsdDEyMw=='; // 'salt123' in base64 — fixed, not secret
const CHALLENGE = 'Y2hhbGxlbmdlNDI2OTA=';
const EXPECTED_AUTH = v5AuthHash(PASSWORD, SALT, CHALLENGE);
const SEEN_FILE = join(tmpdir(), 'showdeck-obs-mock-seen.txt');
writeFileSync(SEEN_FILE, ''); // fresh evidence file per run outside the repo

Bun.serve({
  hostname: '127.0.0.1',
  port: PORT,
  fetch(req, server) {
    if (server.upgrade(req)) return; // hijack to ws
    return new Response('ws only', { status: 400 });
  },
  websocket: {
    open(ws) {
      ws.send(
        JSON.stringify({ op: 0, d: { rpcVersion: 1, authentication: { salt: SALT, challenge: CHALLENGE } } })
      );
    },
    message(ws, msg) {
      let frame = null;
      try {
        frame = JSON.parse(String(msg));
      } catch {
        return;
      }
      if (!frame || typeof frame.op !== 'number') return;

      if (frame.op === 1) {
        if (!frame.d || frame.d.authentication !== EXPECTED_AUTH) {
          ws.close(4009, 'Authentication failed');
          return;
        }
        ws.send(JSON.stringify({ op: 2, d: { negotiatedRpcVersion: 1 } }));
        return;
      }
      if (frame.op === 6 && frame.d && frame.d.requestType === 'SetCurrentProgramScene') {
        const sceneName = frame.d.requestData ? frame.d.requestData.sceneName : '';
        appendFileSync(SEEN_FILE, sceneName + '\n');
        ws.send(
          JSON.stringify({
            op: 7,
            d: {
              requestType: 'SetCurrentProgramScene',
              requestId: frame.d.requestId,
              requestStatus: { result: true, code: 100 },
            },
          })
        );
      }
    },
  },
});

console.log(`obs-mock: ws://127.0.0.1:${PORT} (Hello authentication verified, seen file: ${SEEN_FILE})`);
