#!/usr/bin/env node
// BACKSTAGE — obs-websocket v5 end-to-end driver (Phase 3 verification).
//
// Talks to the Bun mock (obs-mock.js, port 4499) through the REAL client
// (bridge/src/obs.js): full handshake with the fixed salt/challenge, one
// SetCurrentProgramScene to 'Wheel Spin', then asserts the mock's
// evidence file recorded it. Exit code 0 = pass.
//
// Run: bun bridge/tests/obs-mock.js &  node bridge/tests/obs-driver.js

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectObs } from '../src/obs.js';

const PORT = 4499;
const PASSWORD = 'hunter2';
const SCENE = 'Wheel Spin';
const SEEN_FILE = join(dirname(fileURLToPath(import.meta.url)), 'obs-mock-seen.txt');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const obs = await connectObs({ host: '127.0.0.1', port: PORT, password: PASSWORD });
console.log('handshake complete (Hello -> Identify(auth) -> Identified)');

const response = await obs.setScene(SCENE);
console.log(`setScene("${SCENE}") -> op 7 requestStatus.code ${response.requestStatus.code}`);

await sleep(250); // let the mock's appendFileSync land
const seen = readFileSync(SEEN_FILE, 'utf8');
console.log('obs-mock-seen.txt:', JSON.stringify(seen));

obs.close();
await sleep(150);

if (seen.trim() !== SCENE) {
  console.error(`FAIL: expected the mock to record "${SCENE}", got: ${JSON.stringify(seen)}`);
  process.exit(1);
}
console.log(`obs end-to-end OK: mock recorded scene "${SCENE}"`);
process.exit(0);
