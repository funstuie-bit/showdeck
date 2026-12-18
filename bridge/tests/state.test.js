// Bridge state store + live HTTP/WS sync + custom sounds & sessions API tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { makeStateStore } from '../src/state.js';
import { start, sanitizeSoundFilename } from '../src/server.js';
import { buildGetSceneListRequest } from '../src/obs.js';
import { defaultPackagedDataDir } from '../src/index.js';
import { parseOverlayOptions, buildWidgetUrl } from '../../ui/js/core/widget-url.js';

test('defaultPackagedDataDir: resolves standard OS app-support paths', () => {
  assert.equal(defaultPackagedDataDir('darwin', {}, '/Users/alice'), '/Users/alice/Library/Application Support/BACKSTAGE');
  assert.equal(defaultPackagedDataDir('win32', { APPDATA: 'C:\\Users\\alice\\AppData\\Roaming' }, 'C:\\Users\\alice'), 'C:\\Users\\alice\\AppData\\Roaming/BACKSTAGE');
  assert.equal(defaultPackagedDataDir('linux', {}, '/home/alice'), '/home/alice/.local/share/backstage');
});

test('makeStateStore: defaults, patch, clamping, featured & disk persistence', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bs-state-'));
  const filePath = join(dir, 'state.json');
  try {
    const s1 = makeStateStore({ filePath });
    assert.equal(s1.get().goal.target, 5000);
    assert.equal(s1.get().games.board, 10);

    s1.patch({
      brand: { name: 'StuieLive', accent: '#06b6d4', handles: { tiktok: '@stuie' } },
      goal: { target: 2500 },
      games: { game: 'giftdrop', likeGoal: 750, board: 999 },
    });
    assert.equal(s1.get().brand.name, 'StuieLive');
    assert.equal(s1.get().brand.handles.tiktok, '@stuie');
    assert.equal(s1.get().goal.target, 2500);
    assert.equal(s1.get().games.board, 60); // clamped at 60

    s1.setFeatured('alice', 'best stream!');
    assert.equal(s1.getFeatured().user, 'alice');
    s1.clearFeatured();
    assert.equal(s1.getFeatured(), null);

    // Reload from disk: brand, goal, games persist
    const s2 = makeStateStore({ filePath });
    assert.equal(s2.get().brand.name, 'StuieLive');
    assert.equal(s2.get().goal.target, 2500);
    assert.equal(s2.get().games.likeGoal, 750);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('sanitizeSoundFilename: accepts safe audio extensions, rejects traversal & non-audio', () => {
  assert.deepEqual(sanitizeSoundFilename('Air Horn!!.MP3'), {
    filename: 'air-horn.mp3',
    id: 'air-horn',
    ext: '.mp3',
  });
  assert.equal(sanitizeSoundFilename('../../etc/passwd'), null);
  assert.equal(sanitizeSoundFilename('evil.js'), null);
  assert.equal(sanitizeSoundFilename('.mp3'), null);
});

test('buildGetSceneListRequest: op 6 GetSceneList shape', () => {
  assert.deepEqual(buildGetSceneListRequest('req-9'), {
    op: 6,
    d: { requestType: 'GetSceneList', requestId: 'req-9', requestData: {} },
  });
});

test('parseOverlayOptions & buildWidgetUrl: vertical layout and safezone round-trip', () => {
  const url = buildWidgetUrl('http://127.0.0.1:7777/#/overlay-live', {
    widgets: ['goal', 'gift'],
    theme: 'light',
    layout: 'vertical',
    safezone: true,
  });
  assert.equal(url, 'http://127.0.0.1:7777/#/overlay-live?widgets=goal,gift&theme=light&layout=vertical&safezone=1');

  const parsed = parseOverlayOptions(url);
  assert.deepEqual(parsed.widgets, ['goal', 'gift']);
  assert.equal(parsed.theme, 'light');
  assert.equal(parsed.layout, 'vertical');
  assert.equal(parsed.safezone, true);

  const def = parseOverlayOptions('');
  assert.equal(def.layout, 'horizontal');
  assert.equal(def.safezone, false);
});

test('server integration: /state WS sync, /featured DELETE, /api/sounds, /api/sessions & CSRF gate', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bs-srv-'));
  const uiDir = join(dir, 'ui');
  const sessionsDir = join(dir, 'sessions');
  const soundsDir = join(dir, 'sounds');
  const { mkdirSync } = await import('node:fs');
  mkdirSync(uiDir, { recursive: true });
  mkdirSync(sessionsDir, { recursive: true });
  writeFileSync(join(uiDir, 'index.html'), '<h1>ok</h1>');
  writeFileSync(join(sessionsDir, '2026-12-18-mock.jsonl'), '{"type":"gift","diamonds":50,"ts":1000}\n');

  const srv = await start({
    uiDir,
    sessionsDir,
    soundsDir,
    port: 0,
    onStatus: () => ({ mode: 'mock', source: 'mock' }),
    onConnect: (b) => ({ ok: true, mode: b.mode }),
  });

  const port = srv.server.address().port;
  const base = `http://127.0.0.1:${port}`;

  try {
    // Open WS and verify initial state hydration + live push on POST /state & DELETE /featured
    const ws = new WebSocket(`ws://127.0.0.1:${port}/events`);
    const msgs = [];
    await new Promise((resolve, reject) => {
      ws.on('message', (d) => {
        msgs.push(JSON.parse(d.toString('utf8')));
        if (msgs.length === 1) resolve();
      });
      ws.on('error', reject);
    });
    assert.equal(msgs[0].type, 'state');

    const postState = await fetch(base + '/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ goal: { target: 9000 } }),
    });
    assert.equal(postState.status, 200);
    const stJson = await postState.json();
    assert.equal(stJson.goal.target, 9000);

    // Featured POST + DELETE
    const fPost = await fetch(base + '/featured', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user: 'bob', text: 'hello!' }),
    });
    assert.equal(fPost.status, 204);
    const fGet = await fetch(base + '/featured');
    assert.equal((await fGet.json()).user, 'bob');
    const fDel = await fetch(base + '/featured', { method: 'DELETE' });
    assert.equal(fDel.status, 204);
    assert.equal((await fetch(base + '/featured')).status, 204);

    // CSRF header required on /api/connect
    const noHdr = await fetch(base + '/api/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'mock' }),
    });
    assert.equal(noHdr.status, 403);
    const withHdr = await fetch(base + '/api/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'backstage' },
      body: JSON.stringify({ mode: 'mock' }),
    });
    assert.equal(withHdr.status, 200);

    // Sessions list + fetch + traversal rejection
    const sessList = await (await fetch(base + '/api/sessions')).json();
    assert.equal(sessList.sessions.length, 1);
    assert.equal(sessList.sessions[0].name, '2026-12-18-mock.jsonl');
    const sessFile = await fetch(base + '/api/sessions/2026-12-18-mock.jsonl');
    assert.equal(sessFile.status, 200);
    assert.match(await sessFile.text(), /diamonds/);
    const badSess = await fetch(base + '/api/sessions/..%2Fstate.json');
    assert.equal(badSess.status, 404);

    // Custom sounds upload, serve, delete
    const up = await fetch(base + '/api/sounds', {
      method: 'POST',
      headers: { 'X-Requested-With': 'backstage', 'X-Sound-Name': 'Boom!.wav' },
      body: Buffer.from('RIFF0000WAVE'),
    });
    assert.equal(up.status, 200);
    const upJson = await up.json();
    assert.equal(upJson.added.id, 'boom');
    const served = await fetch(base + upJson.added.url);
    assert.equal(served.status, 200);
    assert.equal(served.headers.get('content-type'), 'audio/wav');
    const delSound = await fetch(base + '/api/sounds/boom.wav', {
      method: 'DELETE',
      headers: { 'X-Requested-With': 'backstage' },
    });
    assert.equal(delSound.status, 200);
    assert.equal((await fetch(base + '/sounds/boom.wav')).status, 404);

    // Wait briefly to confirm WS received broadcast frames
    await new Promise((r) => setTimeout(r, 40));
    assert.ok(msgs.some((m) => m.type === 'state' && m.state.goal.target === 9000));
    assert.ok(msgs.some((m) => m.type === 'featured' && m.item === null));
    ws.close();
  } finally {
    srv.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
