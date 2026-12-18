#!/usr/bin/env bun
// BACKSTAGE — offline obs-websocket v5 mock (Phase 3 end-to-end target).
//
// A ~60-line Bun WebSocket server that speaks just enough of the v5
// protocol for bridge/src/obs.js to be exercised with no OBS installed:
//   on connect      -> Hello (op 0) with a FIXED salt + challenge
//   on Identify     -> Identified (op 2)
//   on SetCurrentProgramScene (op 6) -> Response (op 7) requestStatus.code 0
//                      and the sceneName appended to obs-mock-seen.txt
// Run: bun bridge/tests/obs-mock.js   (listens on 127.0.0.1:4499)

import { appendFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = 4499;
const SALT = 'c2FsdDEyMw=='; // 'salt123' in base64 — fixed, not secret
const CHALLENGE = 'Y2hhbGxlbmdlNDI2OTA=';
const SEEN_FILE = join(dirname(fileURLToPath(import.meta.url)), 'obs-mock-seen.txt');
writeFileSync(SEEN_FILE, ''); // fresh evidence file per run

Bun.serve({
  port: PORT,
  fetch(req, server) {
    if (server.upgrade(req)) return; // hijack to ws
    return new Response('ws only', { status: 400 });
  },
  websocket: {
    open(ws) {
      ws.send(
        JSON.stringify({ op: 0, d: { rpcVersion: 1, salt: SALT, challenge: CHALLENGE } })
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
              requestStatus: { result: true, code: 0 },
            },
          })
        );
      }
    },
  },
});

console.log(`obs-mock: ws://127.0.0.1:${PORT} (Hello salt/challenge fixed, seen file: ${SEEN_FILE})`);
