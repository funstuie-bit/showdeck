import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeStateStore } from '../src/state.js';

function tempDirectory(t) {
  const dir = mkdtempSync(join(tmpdir(), 'showdeck-state-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('live updates avoid writing settings, mixed patches still save and snapshots stay isolated', t => {
  const filePath = join(tempDirectory(t), 'state.json');
  const store = makeStateStore({ filePath });
  store.patch({ poll: { total: 1 } });
  assert.equal(existsSync(filePath), false);

  const logo = 'data:image/png;base64,' + 'A'.repeat(240000);
  store.patch({ brand: { logo, handles: { twitch: 'host' } }, poll: { total: 2 } });
  assert.equal(makeStateStore({ filePath }).get().brand.logo, logo);
  utimesSync(filePath, 1, 1);
  const mtime = statSync(filePath).mtimeMs;
  const poll = { total: 3, options: [{ votes: 3 }] };
  const state = store.patch({ poll, giveaway: { entrants: ['one'] },
    producerCue: { text: 'private' }, featured: { text: 'visible' } });
  assert.equal(statSync(filePath).mtimeMs, mtime);
  assert.equal(state.brand.logo, logo);
  state.brand.logo = null;
  state.brand.handles.twitch = 'changed';
  state.giveaway.entrants.length = 0;
  state.poll.options[0].votes = 42;
  poll.options[0].votes = 8;
  const fresh = store.get();
  assert.equal(fresh.brand.logo, logo);
  assert.equal(fresh.brand.handles.twitch, 'host');
  assert.equal(fresh.poll.options[0].votes, 3);
  assert.deepEqual(fresh.giveaway.entrants, ['one']);
  assert.equal(fresh.producerCue.text, 'private');
  assert.equal(fresh.featured.text, 'visible');

  store.patch({ goal: { target: 8123 }, producerCue: null });
  const disk = JSON.parse(readFileSync(filePath, 'utf8'));
  assert.equal(disk.goal.target, 8123);
  for (const key of ['poll', 'giveaway', 'producerCue', 'featured']) assert.ok(!(key in disk));
  store.reset();
  assert.equal(makeStateStore({ filePath }).get().brand.logo, null);
});

test('a live update retries a failed settings write', t => {
  const dir = join(tempDirectory(t), 'missing');
  const filePath = join(dir, 'state.json');
  const store = makeStateStore({ filePath });
  store.patch({ goal: { target: 9876 } });
  mkdirSync(dir);
  store.patch({ poll: { total: 4 } });
  assert.equal(makeStateStore({ filePath }).get().goal.target, 9876);
});
