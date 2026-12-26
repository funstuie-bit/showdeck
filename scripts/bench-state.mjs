// Run from the checkout under test with Node 20+. No user settings are read.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { makeStateStore } = await import(pathToFileURL(resolve('bridge/src/state.js')));
const { makePoll } = await import(pathToFileURL(resolve('ui/js/core/engage-core.js')));
const logo = 'data:image/png;base64,' + fs.readFileSync('assets/icon-512.png').toString('base64');
const dir = fs.mkdtempSync(join(tmpdir(), 'showdeck-votes-'));
const filePath = join(dir, 'showdeck-state.json');
const write = fs.writeFileSync;
let bytes, writes;
try {
  fs.writeFileSync = (path, data, ...args) => {
    if (path === filePath) {
      writes++;
      bytes += Buffer.byteLength(data);
    }
    return write(path, data, ...args);
  };
  syncBuiltinESMExports();
  const store = makeStateStore({ filePath });
  for (const image of [null, logo]) {
    bytes = writes = 0;
    store.patch({ brand: { name: 'Shop', logo: image } });
    assert.equal(writes, 1);
    const settings = fs.readFileSync(filePath, 'utf8');
    const times = [];
    for (let run = 0; run < 6; run++) {
      bytes = writes = 0;
      const poll = makePoll({ question: 'Poll', options: ['Yes', 'No'] });
      const start = performance.now();
      for (let i = 0; i < 1000; i++) {
        poll.onComment({ type: 'comment', user: 'user' + i, text: '!vote 2' });
        store.patch({ poll: poll.snapshot() });
      }
      if (run) times.push(performance.now() - start);
      assert.equal(store.get().poll.total, 1000);
      assert.equal(fs.readFileSync(filePath, 'utf8'), settings);
    }
    console.log({ logo: Boolean(image), medianMs: times.sort((a, b) => a - b)[2], writes, bytes });
  }
} finally {
  fs.writeFileSync = write;
  syncBuiltinESMExports();
  fs.rmSync(dir, { recursive: true, force: true });
}
