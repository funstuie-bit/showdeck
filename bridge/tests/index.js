// SHOWDECK test directory entry.
//
// Node v22's test runner does not scan directory arguments: `node --test
// bridge/tests/` spawns the directory itself as the test entry, which fails
// with MODULE_NOT_FOUND. Resolving that entry lands here, so this file
// makes the mandated command work by running every *.test.js in this
// directory, in name order. `node --test bridge/tests/*.test.js` and
// per-file invocations keep working unchanged.

import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const dir = dirname(fileURLToPath(import.meta.url));
for (const name of readdirSync(dir).sort()) {
  if (name.endsWith('.test.js')) {
    await import(pathToFileURL(join(dir, name)).href);
  }
}
