import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import WebSocket from 'ws';

import { parseTwitchIrcLine } from '../src/twitch.js';
import { parseKickFrame } from '../src/kick.js';
import {
  buildGetSceneItemIdRequest,
  buildSetSceneItemEnabledRequest,
  buildSetSourceFilterEnabledRequest,
} from '../src/obs.js';
import { sanitizeMediaFilename, start, LOOPBACK_HOST } from '../src/server.js';
import { makeStateStore } from '../src/state.js';
import {
  checkModeration,
  makePoll,
  makeGiveaway,
  pickWheelSlice,
  timerBumpForEvent,
} from '../../ui/js/core/engage-core.js';
import { parseOverlayOptions, buildWidgetUrl } from '../../ui/js/core/widget-url.js';

test('parseTwitchIrcLine: parses chat comment with display-name and color', () => {
  const line = '@color=#FF4500;display-name=CoolStreamer :coolstreamer!coolstreamer@coolstreamer.tmi.twitch.tv PRIVMSG #mychan :hello chat!';
  const evs = parseTwitchIrcLine(line, 1000);
  assert.equal(evs.length, 1);
  assert.deepEqual(evs[0], {
    type: 'comment',
    platform: 'twitch',
    user: 'CoolStreamer',
    text: 'hello chat!',
    color: '#FF4500',
    ts: 1000,
  });
});

test('parseTwitchIrcLine: parses Bits cheer into gift + comment events', () => {
  const line = '@bits=250;display-name=BigFan :bigfan!bigfan@bigfan.tmi.twitch.tv PRIVMSG #mychan :Cheer250 lets go!';
  const evs = parseTwitchIrcLine(line, 2000);
  assert.equal(evs.length, 2);
  assert.equal(evs[0].type, 'gift');
  assert.equal(evs[0].platform, 'twitch');
  assert.equal(evs[0].diamonds, 250);
  assert.equal(evs[1].type, 'comment');
});

test('parseKickFrame: parses ChatMessageEvent and SubscriptionEvent', () => {
  const chatFrame = JSON.stringify({
    event: 'App\\Events\\ChatMessageEvent',
    data: JSON.stringify({ sender: { username: 'kick_viewer' }, content: 'yo from kick!' }),
  });
  const evs1 = parseKickFrame(chatFrame, 3000);
  assert.deepEqual(evs1, [{ type: 'comment', platform: 'kick', user: 'kick_viewer', text: 'yo from kick!', ts: 3000 }]);

  const subFrame = JSON.stringify({
    event: 'App\\Events\\GiftedSubscriptionsEvent',
    data: JSON.stringify({ gifter_username: 'generous', gifted_usernames: ['a', 'b', 'c'] }),
  });
  const evs2 = parseKickFrame(subFrame, 4000);
  assert.deepEqual(evs2, [{ type: 'subscribe', platform: 'kick', user: 'generous', count: 3, ts: 4000 }]);

  assert.deepEqual(parseKickFrame('not json'), []);
});

test('checkModeration: blocks users, words, and links cleanly', () => {
  const mod = { blockedUsers: ['Troll99'], blockedWords: ['spamword'], blockLinks: true };
  assert.equal(checkModeration({ user: 'troll99', text: 'hi' }, mod).reason, 'blocked-user');
  assert.equal(checkModeration({ user: 'ok', text: 'check out SPAMWORD now' }, mod).reason, 'blocked-word');
  assert.equal(checkModeration({ user: 'ok', text: 'visit https://evil.com' }, mod).reason, 'blocked-link');
  assert.equal(checkModeration({ user: 'ok', text: 'awesome stream!' }, mod).allowed, true);
});

test('makePoll: tallies !vote by index or label, dedupes per user, computes percentages', () => {
  const poll = makePoll({ question: 'Next game?', options: ['Minecraft', 'Valorant'] });
  assert.equal(poll.onComment({ type: 'comment', user: 'Alice', text: '!vote 1' }), true);
  assert.equal(poll.onComment({ type: 'comment', user: 'Bob', text: '!vote Valorant' }), true);
  // Alice switches vote to 2
  assert.equal(poll.onComment({ type: 'comment', user: 'alice', text: '!vote 2' }), true);
  const snap = poll.snapshot();
  assert.equal(snap.total, 2);
  assert.equal(snap.options[0].votes, 0);
  assert.equal(snap.options[1].votes, 2);
  assert.equal(snap.options[1].pct, 100);
  poll.stop();
  assert.equal(poll.onComment({ type: 'comment', user: 'Charlie', text: '!vote 1' }), false);
});

test('makeGiveaway: dedupes !enter, boosts gifters, picks weighted winner', () => {
  const gw = makeGiveaway({ keyword: '!enter', gifterWeight: 3 });
  gw.onEvent({ type: 'comment', platform: 'tiktok', user: 'Alice', text: '!enter' });
  gw.onEvent({ type: 'comment', platform: 'tiktok', user: 'alice', text: '!enter' });
  gw.onEvent({ type: 'gift', platform: 'twitch', user: 'Bob', diamonds: 100 });
  gw.onEvent({ type: 'comment', platform: 'twitch', user: 'Bob', text: '!enter please' });
  assert.equal(gw.snapshot().entrantsCount, 2);
  // Total weight = Alice(1) + Bob(3) = 4.
  // Alice spans [0, 0.25), Bob spans [0.25, 1.0).
  // 0.375 proves Bob's pre-entry gift bonus (uniform weight 1 would pick Alice at 0.375).
  assert.equal(gw.pickWinner(() => 0.1).user, 'Alice');
  assert.equal(gw.pickWinner(() => 0.375).user, 'Bob');
  assert.equal(gw.pickWinner(() => 0.5).user, 'Bob');
});

test('pickWheelSlice & timerBumpForEvent: weighted wheel and subathon math', () => {
  const slices = [
    { label: 'Common', weight: 9, color: '#111111' },
    { label: 'Rare', weight: 1, color: '#222222' },
  ];
  assert.equal(pickWheelSlice(slices, () => 0.5).slice.label, 'Common');
  assert.equal(pickWheelSlice(slices, () => 0.95).slice.label, 'Rare');

  const cfg = { secPerFollow: 30, secPerSub: 300, secPerDiamond: 2 };
  assert.equal(timerBumpForEvent({ type: 'follow' }, cfg), 30);
  assert.equal(timerBumpForEvent({ type: 'subscribe' }, cfg), 300);
  assert.equal(timerBumpForEvent({ type: 'gift', diamonds: 50 }, cfg), 100);
  assert.equal(timerBumpForEvent({ type: 'comment' }, cfg), 0);
});

test('OBS source & filter request builders match OBS WebSocket v5 schema', () => {
  const getItem = buildGetSceneItemIdRequest('Main', 'Meme', 'id1');
  assert.equal(getItem.d.requestType, 'GetSceneItemId');
  assert.deepEqual(getItem.d.requestData, { sceneName: 'Main', sourceName: 'Meme' });

  const setVis = buildSetSceneItemEnabledRequest('Main', 42, true, 'id2');
  assert.equal(setVis.d.requestType, 'SetSceneItemEnabled');
  assert.deepEqual(setVis.d.requestData, { sceneName: 'Main', sceneItemId: 42, sceneItemEnabled: true });

  const setFlt = buildSetSourceFilterEnabledRequest('Webcam', 'Blur', true, 'id3');
  assert.equal(setFlt.d.requestType, 'SetSourceFilterEnabled');
  assert.deepEqual(setFlt.d.requestData, { sourceName: 'Webcam', filterName: 'Blur', filterEnabled: true });
});

test('sanitizeMediaFilename: allows safe image/video extensions, blocks scripts & traversal', () => {
  const g = sanitizeMediaFilename('Dance Party!.GIF');
  assert.deepEqual(g, { filename: 'dance-party.gif', id: 'dance-party', ext: '.gif', kind: 'image' });
  const v = sanitizeMediaFilename('hype_clip.webm');
  assert.deepEqual(v, { filename: 'hype_clip.webm', id: 'hype_clip', ext: '.webm', kind: 'video' });
  assert.equal(sanitizeMediaFilename('../hack.html'), null);
  assert.equal(sanitizeMediaFilename('payload.js'), null);
  // Valid media extension with traversal segments is flattened safely without path separators
  assert.deepEqual(sanitizeMediaFilename('../secret.gif'), {
    filename: 'secret.gif',
    id: 'secret',
    ext: '.gif',
    kind: 'image',
  });
});

test('widget-url: chat widget, chatTheme, wheel & timer round-trip cleanly', () => {
  const url = buildWidgetUrl('#/overlay-live', {
    widgets: ['likes', 'chat'],
    chatTheme: 'neon',
    game: 'wheel',
  });
  assert.equal(url, '#/overlay-live?widgets=likes,chat&game=wheel&chatTheme=neon');
  const parsed = parseOverlayOptions(url);
  assert.deepEqual(parsed.widgets, ['likes', 'chat']);
  assert.equal(parsed.game, 'wheel');
  assert.equal(parsed.chatTheme, 'neon');
  assert.equal(parseOverlayOptions('?game=timer').game, 'timer');
});

test('server integration: /api/media upload/serve/delete, /api/ingest WS broadcast, extended /state', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'showdeck-v05-'));
  const mediaDir = join(dir, 'media');
  const stateStore = makeStateStore({ filePath: join(dir, 'state.json') });
  const srv = await start({
    uiDir: dir,
    port: 0,
    host: LOOPBACK_HOST,
    stateStore,
    mediaDir,
  });
  const port = srv.server.address().port;
  const base = `http://127.0.0.1:${port}`;

  try {
    // Open WS with bounded timeout & event-driven frame waiter
    const received = [];
    const waiters = [];
    const ws = new WebSocket(`ws://127.0.0.1:${port}/events`);
    ws.on('message', (d) => {
      const parsed = JSON.parse(d.toString('utf8'));
      received.push(parsed);
      for (let i = waiters.length - 1; i >= 0; i--) {
        if (waiters[i].pred(parsed)) {
          const w = waiters.splice(i, 1)[0];
          clearTimeout(w.timer);
          w.resolve(parsed);
        }
      }
    });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timed out waiting for WS open')), 2000);
      ws.once('open', () => { clearTimeout(timer); resolve(); });
      ws.once('error', (err) => { clearTimeout(timer); reject(err); });
    });
    const waitForFrame = (pred, label, timeoutMs = 2000) => {
      const existing = received.find(pred);
      if (existing) return Promise.resolve(existing);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`timed out waiting for WS frame: ${label}`)), timeoutMs);
        const onErr = (err) => { clearTimeout(timer); reject(err); };
        ws.once('error', onErr);
        waiters.push({ pred, timer, resolve: (m) => { ws.off('error', onErr); resolve(m); } });
      });
    };

    // CSRF gate on /api/media POST
    const blocked = await fetch(`${base}/api/media`, {
      method: 'POST',
      headers: { 'X-Media-Name': 'wow.gif' },
      body: Buffer.from('GIF89a'),
    });
    assert.equal(blocked.status, 403);

    // Upload valid GIF
    const up = await fetch(`${base}/api/media`, {
      method: 'POST',
      headers: { 'X-Requested-With': 'showdeck', 'X-Media-Name': 'My Dance.gif' },
      body: Buffer.from('GIF89a-test'),
    });
    assert.equal(up.status, 200);
    const upJson = await up.json();
    assert.equal(upJson.added.filename, 'my-dance.gif');
    assert.equal(upJson.added.kind, 'image');

    // Fetch static /media/my-dance.gif
    const got = await fetch(`${base}/media/my-dance.gif`);
    assert.equal(got.status, 200);
    assert.equal(got.headers.get('content-type'), 'image/gif');
    assert.equal(await got.text(), 'GIF89a-test');

    // Delete media
    const del = await fetch(`${base}/api/media/my-dance.gif`, {
      method: 'DELETE',
      headers: { 'X-Requested-With': 'showdeck' },
    });
    assert.equal(del.status, 200);
    assert.equal((await del.json()).media.length, 0);

    // /api/ingest broadcasts normalized external event
    const waitIngestFrame = waitForFrame((m) => m.platform === 'youtube' && m.user === 'YTViewer', 'youtube ingest');
    const ing = await fetch(`${base}/api/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform: 'youtube', type: 'comment', user: 'YTViewer', text: 'hi from youtube!' }),
    });
    assert.equal(ing.status, 200);
    await waitIngestFrame;

    // Extended /state sync (goals + poll + timer)
    const stRes = await fetch(`${base}/state`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        goals: { diamonds: 9000, followers: 120, likes: 25000 },
        timer: { running: true, remainingSec: 900, secPerFollow: 45 },
      }),
    });
    assert.equal(stRes.status, 200);
    const st = await stRes.json();
    assert.equal(st.goals.followers, 120);
    assert.equal(st.goal.target, 9000);
    assert.equal(st.timer.secPerFollow, 45);

    ws.close();
  } finally {
    srv.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('poll snapshots match a full recount after repeated votes, switches and invalid input', () => {
  const labels = ['One', 'Two', 'Three', 'Four', 'Five', 'Six'];
  const poll = makePoll({ question: ' Vote? ', options: [...labels, 'Seven'] });
  const votes = new Map();
  for (let i = 0; i < 600; i++) {
    const user = 'User' + (i % 83);
    const choice = (i * 7) % 8;
    const arg = i % 3 ? choice + 1 : labels[choice] || 'invalid';
    const valid = choice < labels.length;
    const ev = { type: 'comment', user: i % 2 ? user : user.toUpperCase(), text: '!vote ' + arg };
    assert.equal(poll.onComment(ev), valid);
    assert.equal(poll.onComment(ev), valid);
    if (valid) votes.set(user, choice);
    const counts = labels.map(() => 0);
    for (const index of votes.values()) counts[index]++;
    const actual = poll.snapshot();
    assert.deepEqual(actual, {
      active: true, question: 'Vote?', total: votes.size,
      options: labels.map((label, j) => ({
        label, votes: counts[j], pct: Math.round(100 * (counts[j] / votes.size)),
      })),
    });
    actual.options[0].votes = -1;
  }
  const final = poll.stop();
  assert.equal(poll.onComment({ type: 'comment', user: 'Late', text: '!vote 1' }), false);
  assert.deepEqual(poll.snapshot(), final);
});

test('giveaway previews retain the first 50 distinct names while later gifters can win', () => {
  const giveaway = makeGiveaway({ gifterWeight: 10 });
  const names = [];
  for (let i = 0; i < 51; i++) {
    const user = 'Name' + i;
    const ev = { type: 'comment', user, text: '!enter', platform: 'twitch' };
    assert.equal(giveaway.onEvent(ev), true);
    assert.equal(giveaway.onEvent({ ...ev, user: user.toLowerCase() }), false);
    names.push(user);
    const snapshot = giveaway.snapshot();
    assert.equal(snapshot.entrantsCount, names.length);
    assert.deepEqual(snapshot.entrants, names.slice(0, 50));
    snapshot.entrants.pop();
  }
  giveaway.onEvent({ type: 'gift', user: 'name50' });
  assert.equal(giveaway.pickWinner(() => 0.9).user, 'Name50');
  assert.deepEqual(giveaway.snapshot().entrants, names.slice(0, 50));
  assert.deepEqual(giveaway.clear().entrants, []);
  assert.equal(giveaway.pickWinner(), null);
  giveaway.onEvent({ type: 'comment', user: 'new', text: '!enter' });
  assert.deepEqual(giveaway.stop().entrants, ['new']);
  assert.equal(giveaway.onEvent({ type: 'comment', user: 'later', text: '!enter' }), false);
});
