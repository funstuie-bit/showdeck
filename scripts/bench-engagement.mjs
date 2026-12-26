// Run from the checkout under test. Uses only the poll and giveaway engines.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const { makePoll, makeGiveaway } = await import(pathToFileURL(resolve('ui/js/core/engage-core.js')));

for (const size of [100, 5000, 10000, 100000]) {
  for (const kind of ['vote', 'enter']) {
    const times = [];
    let bytes;
    for (let run = 0; run < 6; run++) {
      const voting = kind === 'vote';
      const engine = voting ? makePoll({ question: 'Next?', options: ['A', 'B', 'C'] }) : makeGiveaway();
      const submit = voting ? engine.onComment : engine.onEvent;
      for (let i = 0; i < size; i++) {
        submit({ type: 'comment', user: 'user' + i, text: voting ? '!vote ' + (1 + i % 3) : '!enter' });
      }
      const start = performance.now();
      bytes = 0;
      for (let i = 0; i < 200; i++) {
        submit({ type: 'comment', user: 'new' + i, text: voting ? '!vote 2' : '!enter' });
        bytes += JSON.stringify(engine.snapshot()).length;
      }
      if (run) times.push(performance.now() - start);
      const snapshot = engine.snapshot();
      assert.equal(voting ? snapshot.total : snapshot.entrantsCount, size + 200);
    }
    const medianMs = times.sort((a, b) => a - b)[2];
    console.log({ size, kind, medianMs, bytes });
    if (size === 100000 && process.env.MAX_MS) assert.ok(medianMs < Number(process.env.MAX_MS));
  }
}
