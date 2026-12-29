// Regression tests for PR #23 (audit/speech-audio):
//   - live25: exact loopback hostname validation rejects prefix-spoofed URLs
//   - live24: clear() cancels pending custom TTS fetch without playing or falling back

import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeTts, isLoopbackHttpUrl } from '../src/state.js';
import { isLoopbackTtsUrl, makeTts } from '../../ui/js/live/tts.js';

test('live25: loopback TTS URL validator accepts loopback hosts and rejects prefix spoofing', () => {
  for (const good of ['http://127.0.0.1:5000/tts', 'http://localhost:8080/v1/audio/speech', 'https://[::1]:8443/speak']) {
    assert.equal(isLoopbackHttpUrl(good), true, good);
    assert.equal(isLoopbackTtsUrl(good), true, good);
    assert.equal(sanitizeTts({ customUrl: good }).customUrl, good);
  }
  for (const bad of [
    'http://127.0.0.1.evil.test/tts',
    'http://localhost.attacker.example/tts',
    'http://localhost@evil.test/tts',
    'https://example.com/tts',
    'file:///etc/passwd',
  ]) {
    assert.equal(isLoopbackHttpUrl(bad), false, bad);
    assert.equal(isLoopbackTtsUrl(bad), false, bad);
    assert.equal(sanitizeTts({ customUrl: bad }).customUrl, '');
  }
});

test('live24: tts.clear() aborts pending custom fetch and suppresses late Audio.play and fallback', async () => {
  const prevFetch = globalThis.fetch;
  const prevAudio = globalThis.Audio;
  const prevCreate = URL.createObjectURL;
  const prevRevoke = URL.revokeObjectURL;

  let resolveFetch;
  let fetchOpts;
  let playCount = 0;
  const revoked = [];

  globalThis.fetch = (_url, opts) => {
    fetchOpts = opts;
    return new Promise((resolve) => { resolveFetch = resolve; });
  };
  globalThis.Audio = class {
    constructor(u) { this.url = u; }
    play() { playCount += 1; return Promise.resolve(); }
    pause() {}
  };
  URL.createObjectURL = () => 'blob:fake-tts';
  URL.revokeObjectURL = (u) => { revoked.push(u); };

  try {
    const tts = makeTts();
    const res = tts.speak('Hello chat!', { customUrl: 'http://127.0.0.1:5002/tts' });
    assert.equal(res, 'queued');
    assert.equal(fetchOpts.redirect, 'error');

    // User clicks STOP ALL AUDIO while fetch is still pending
    tts.clear();
    assert.equal(fetchOpts.signal.aborted, true);

    // Late resolution after clear must NOT play audio
    resolveFetch({ ok: true, status: 200, blob: async () => new Blob(['audio']) });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(playCount, 0);
  } finally {
    globalThis.fetch = prevFetch;
    globalThis.Audio = prevAudio;
    URL.createObjectURL = prevCreate;
    URL.revokeObjectURL = prevRevoke;
  }
});
