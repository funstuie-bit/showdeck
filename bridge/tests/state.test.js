// Bridge state store + live HTTP/WS sync + custom sounds & sessions API tests.
import { test } from 'node:test';
import { once } from 'node:events';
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
  assert.equal(defaultPackagedDataDir('darwin', {}, '/Users/alice'), join('/Users/alice', 'Library', 'Application Support', 'SHOWDECK'));
  assert.equal(defaultPackagedDataDir('win32', { APPDATA: 'C:\\Users\\alice\\AppData\\Roaming' }, 'C:\\Users\\alice'), join('C:\\Users\\alice\\AppData\\Roaming', 'SHOWDECK'));
  assert.equal(defaultPackagedDataDir('linux', {}, '/home/alice'), join('/home/alice', '.local', 'share', 'showdeck'));
});

test('makeStateStore: defaults, patch, clamping, featured & disk persistence', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bs-state-'));
  const filePath = join(dir, 'state.json');
  try {
    const s1 = makeStateStore({ filePath });
    assert.equal(s1.get().goal.target, 5000);
    assert.equal(s1.get().games.board, 10);

    s1.patch({
      brand: { name: 'Signal Studio', accent: '#06b6d4', handles: { tiktok: '@signalstudio' } },
      goal: { target: 2500 },
      games: { game: 'giftdrop', likeGoal: 750, board: 999 },
    });
    assert.equal(s1.get().brand.name, 'Signal Studio');
    assert.equal(s1.get().brand.handles.tiktok, '@signalstudio');
    assert.equal(s1.get().goal.target, 2500);
    assert.equal(s1.get().games.board, 60); // clamped at 60

    s1.setFeatured('alice', 'best stream!');
    assert.equal(s1.getFeatured().user, 'alice');
    s1.clearFeatured();
    assert.equal(s1.getFeatured(), null);

    // Reload from disk: brand, goal, games persist
    const s2 = makeStateStore({ filePath });
    assert.equal(s2.get().brand.name, 'Signal Studio');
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
  // Valid audio extension with traversal segments is flattened to a safe single-segment filename
  assert.deepEqual(sanitizeSoundFilename('../../outside.mp3'), {
    filename: 'outside.mp3',
    id: 'outside',
    ext: '.mp3',
  });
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
  writeFileSync(join(sessionsDir, '2026-12-18-mock.jsonl'), '{"type":"gift","diamonds":50,"ts":1000}\n');

  const srv = await start({
    uiDir,
    sessionsDir,
    soundsDir,
    port: 0,
    onConnect: (b) => ({ ok: true, mode: b.mode }),
  });

  const port = srv.server.address().port;
  const base = `http://127.0.0.1:${port}`;

  try {
    // Open WS with bounded wait & event-driven frame helper (no fixed sleeps)
    const ws = new WebSocket(`ws://127.0.0.1:${port}/events`);
    const msgs = [];
    const waiters = [];
    ws.on('message', (d) => {
      const parsed = JSON.parse(d.toString('utf8'));
      msgs.push(parsed);
      for (let i = waiters.length - 1; i >= 0; i--) {
        if (waiters[i].pred(parsed)) {
          const w = waiters.splice(i, 1)[0];
          clearTimeout(w.timer);
          w.resolve(parsed);
        }
      }
    });
    const waitForFrame = (pred, label, timeoutMs = 2000) => {
      const existing = msgs.find(pred);
      if (existing) return Promise.resolve(existing);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`timed out waiting for WS frame: ${label}`)), timeoutMs);
        const onErr = (err) => { clearTimeout(timer); reject(err); };
        ws.once('error', onErr);
        waiters.push({ pred, timer, resolve: (m) => { ws.off('error', onErr); resolve(m); } });
      });
    };
    const first = await waitForFrame((m) => m.type === 'state', 'initial state');
    assert.equal(first.type, 'state');

    const waitGoalFrame = waitForFrame((m) => m.type === 'state' && m.state?.goal?.target === 9000, 'goal=9000');
    const postState = await fetch(base + '/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ goal: { target: 9000 } }),
    });
    assert.equal(postState.status, 200);
    const stJson = await postState.json();
    assert.equal(stJson.goal.target, 9000);
    await waitGoalFrame;

    // Featured POST + DELETE
    const fPost = await fetch(base + '/featured', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user: 'bob', text: 'hello!' }),
    });
    assert.equal(fPost.status, 204);
    const fGet = await fetch(base + '/featured');
    assert.equal((await fGet.json()).user, 'bob');
    const waitClearFrame = waitForFrame((m) => m.type === 'featured' && m.item === null, 'featured clear');
    const fDel = await fetch(base + '/featured', { method: 'DELETE' });
    assert.equal(fDel.status, 204);
    assert.equal((await fetch(base + '/featured')).status, 204);
    await waitClearFrame;

    // CSRF header required on /api/connect
    const noHdr = await fetch(base + '/api/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'mock' }),
    });
    assert.equal(noHdr.status, 403);
    const withHdr = await fetch(base + '/api/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'showdeck' },
      body: JSON.stringify({ mode: 'mock' }),
    });
    assert.equal(withHdr.status, 200);

    // Sessions list + fetch + traversal rejection against a real outside .jsonl file
    writeFileSync(join(dir, 'outside.jsonl'), '{"type":"comment","text":"secret"}\n');
    const sessList = await (await fetch(base + '/api/sessions')).json();
    assert.equal(sessList.sessions.length, 1);
    assert.equal(sessList.sessions[0].name, '2026-12-18-mock.jsonl');
    const sessFile = await fetch(base + '/api/sessions/2026-12-18-mock.jsonl');
    assert.equal(sessFile.status, 200);
    assert.match(await sessFile.text(), /diamonds/);
    const badSess = await fetch(base + '/api/sessions/..%2Foutside.jsonl');
    assert.equal(badSess.status, 404);

    // Real outside .wav file cannot be read through /sounds/ traversal
    writeFileSync(join(dir, 'outside.wav'), 'RIFF0000WAVE');
    const badSound = await fetch(base + '/sounds/..%2Foutside.wav');
    assert.equal(badSound.status, 404);

    // Custom sounds upload, serve, delete
    const up = await fetch(base + '/api/sounds', {
      method: 'POST',
      headers: { 'X-Requested-With': 'showdeck', 'X-Sound-Name': 'Boom!.wav' },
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
      headers: { 'X-Requested-With': 'showdeck' },
    });
    assert.equal(delSound.status, 200);
    assert.equal((await fetch(base + '/sounds/boom.wav')).status, 404);
    ws.close();
  } finally {
    srv.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('compact sync omits unchanged branding and rehydrates after a dropped socket', { timeout: 5000 }, async (t) => {
  const srv = await start({ uiDir: '.', port: 0 });
  t.after(() => srv.close());
  const base = 'http://127.0.0.1:' + srv.server.address().port;
  const connect = (query) => new WebSocket(base.replace('http:', 'ws:') + '/events' + query);
  const receive = async (ws) => {
    const [data] = await once(ws, 'message');
    return JSON.parse(data);
  };
  const post = (patch, headers = {}) => fetch(base + '/state', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(patch),
  });
  const logo = 'data:image/png;base64,' + 'A'.repeat(240000);
  await (await post({ brand: { name: 'Studio', logo } })).json();
  const compact = connect('?brand=on-change');
  assert.equal((await receive(compact)).state.brand.logo, logo);
  const legacy = connect('');
  assert.equal((await receive(legacy)).state.brand.logo, logo);

  const [small, full, response] = await Promise.all([
    receive(compact), receive(legacy),
    post({ goal: { target: 4321 }, producerCue: { text: 'Stand by' } }, { Prefer: 'return=minimal' }),
  ]);
  assert.equal(response.status, 204);
  assert.equal(await response.text(), '');
  assert.equal(full.state.brand.logo, logo);
  const { brand, ...rest } = full.state;
  assert.deepEqual(small.state, rest);
  assert.equal(small.state.goals.diamonds, 4321);
  assert.equal(small.state.producerCue.text, 'Stand by');
  const fullBytes = Buffer.byteLength(JSON.stringify(full));
  const compactBytes = Buffer.byteLength(JSON.stringify(small));
  t.diagnostic(`Goal and cue with a 240 kB logo: ${fullBytes} B legacy, ${compactBytes} B compact`);
  assert.ok(compactBytes < fullBytes / 10);

  const [change, res] = await Promise.all([
    receive(compact), post({ brand: { name: 'Other' }, producerCue: null }),
  ]);
  assert.equal(res.status, 200);
  assert.deepEqual(change.state, await res.json());
  assert.equal(change.state.brand.logo, null);
  assert.equal(change.state.producerCue, null);

  compact.terminate();
  await (await post({ brand: { name: 'Back', logo }, goals: { diamonds: 8123 } })).json();
  const restored = await receive(connect('?brand=on-change'));
  assert.equal(restored.state.brand.logo, logo);
  assert.equal(restored.state.goal.target, 8123);
});
