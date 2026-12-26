// From each checkout with the same Node version, run this script by path.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const { makeGiftDrop } = await import(pathToFileURL(resolve('ui/js/core/games-core.js')));

for (const size of [10, 1000, 10000, 50000]) {
  const times = [];
  const setups = [];
  for (let run = 0; run < 6; run++) {
    const game = makeGiftDrop();
    const totals = new Map();
    const give = (user, diamonds) => {
      game.onGift({ user, diamonds });
      totals.set(user, (totals.get(user) || 0) + diamonds);
    };
    const start = performance.now();
    for (let i = 0; i < size; i++) give('viewer' + i, i * 7919 % 5000);
    game.top(10);
    const ready = performance.now();
    if (run) setups.push(ready - start);
    let rows;
    for (let i = 0; i < 100; i++) {
      give('viewer' + (i * 307 % size), i % 5 ? i : 5000);
      game.drops();
      rows = game.top(10);
    }
    if (run) times.push(performance.now() - ready);
    const expected = [...totals].sort((a, b) => b[1] - a[1]).slice(0, 10);
    assert.deepEqual(rows.map(row => [row.user, row.coins]), expected);
  }
  const medianMs = times.sort((a, b) => a - b)[2];
  console.log({ size, medianMs, medianSetupMs: setups.sort((a, b) => a - b)[2] });
  if (size === 50000 && process.env.MAX_MS) assert.ok(medianMs < Number(process.env.MAX_MS));
}
