// BACKSTAGE session log (Phase 1, task 1.3).
// One JSON object per line, appended to <rootDir>/sessions/YYYY-MM-DD-<handle>.jsonl.

import { appendFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

function pad2(n) {
  return String(n).padStart(2, '0');
}

function localDateStamp(d = new Date()) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** Filesystem-safe handle: alphanumerics only, 'mock' when empty/missing. */
export function sanitizeHandle(handle) {
  const clean = String(handle ?? '').replace(/[^a-zA-Z0-9]/g, '');
  return clean || 'mock';
}

/**
 * makeLog(rootDir, handle?) -> { file, append(event), close() }
 *
 * append(event) writes one JSONL line to
 *   <rootDir>/sessions/YYYY-MM-DD-<handle>.jsonl
 * (sessions/ is created if missing; the file is chosen once per bridge start,
 * i.e. rotation happens on restart). A `ts` is filled in defensively only if
 * the event doesn't carry one. appendFileSync keeps ordering simple.
 */
export function makeLog(rootDir, handle) {
  const sessionsDir = join(resolve(rootDir), 'sessions');
  mkdirSync(sessionsDir, { recursive: true });
  const file = join(sessionsDir, `${localDateStamp()}-${sanitizeHandle(handle)}.jsonl`);
  let closed = false;
  return {
    file,
    append(event) {
      if (closed) return;
      const line = `${JSON.stringify({ ts: Date.now(), ...event })}\n`;
      appendFileSync(file, line);
    },
    close() {
      closed = true; // appendFileSync needs no flush; just stop accepting writes
    },
  };
}
