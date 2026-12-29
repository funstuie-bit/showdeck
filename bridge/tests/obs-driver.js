#!/usr/bin/env node
// SHOWDECK — obs-websocket v5 end-to-end driver (Phase 3 verification).
//
// Talks to the Bun mock (obs-mock.js, port 4499) through the REAL client
// (bridge/src/obs.js): full handshake with verified authentication, one
// SetCurrentProgramScene to 'Wheel Spin', then asserts the mock's
// evidence file recorded it.
//
// Run: bun bridge/tests/obs-mock.js &  node bridge/tests/obs-driver.js

import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connectObs } from '../src/obs.js';

const PORT = 4499;
const PASSWORD = 'hunter2';
const SCENE = 'Wheel Spin';
const SEEN_FILE = join(tmpdir(), 'showdeck-obs-mock-seen.txt');

const obs = await connectObs({ host: '127.0.0.1', port: PORT, password: PASSWORD });
console.log('handshake complete (Hello -> Identify(auth) -> Identified)');

const response = await obs.setScene(SCENE);
console.log(`setScene("${SCENE}") -> op 7 requestStatus.code ${response.requestStatus.code}`);

const seen = readFileSync(SEEN_FILE, 'utf8');
console.log('seen:', JSON.stringify(seen));

obs.close();

if (seen.trim() !== SCENE) {
  console.error(`FAIL: expected the mock to record "${SCENE}", got: ${JSON.stringify(seen)}`);
  process.exit(1);
}
console.log(`obs end-to-end OK: mock recorded scene "${SCENE}"`);
