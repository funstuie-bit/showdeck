// SHOWDECK — speech queue (Browser-only module).
//
// makeTts() wraps Web Speech API with a bounded sequential queue (max 8 pending),
// supports voiceName, rate, pitch, maxChars, AND an optional loopback customUrl
// (e.g. local Piper / Kokoro / OpenAI-compatible /v1/audio/speech TTS server).

const MAX_PENDING = 8;

export function isLoopbackTtsUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return false;
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const h = u.hostname.toLowerCase();
    return h === '127.0.0.1' || h === 'localhost' || h === '::1' || h === '[::1]';
  } catch {
    return false;
  }
}

export function makeTts() {
  const synth = typeof window !== 'undefined' && window.speechSynthesis ? window.speechSynthesis : null;
  const queue = [];
  let speaking = false;
  let activeAudio = null;
  let activeObjectUrl = null;
  let activeAbort = null;
  let generation = 0;

  function voices() {
    if (!synth) return [];
    try {
      return synth.getVoices().map((v) => ({ name: v.name, lang: v.lang }));
    } catch {
      return [];
    }
  }

  function revokeActiveUrl() {
    if (activeObjectUrl) {
      try { URL.revokeObjectURL(activeObjectUrl); } catch { /* ignore */ }
      activeObjectUrl = null;
    }
  }

  function finish(myGen) {
    if (myGen !== generation) return;
    speaking = false;
    activeAudio = null;
    activeAbort = null;
    revokeActiveUrl();
    pump();
  }

  async function speakCustom(item, myGen) {
    if (!isLoopbackTtsUrl(item.customUrl)) {
      speakWebSpeech(item, myGen);
      return;
    }
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    activeAbort = ctrl;
    let url = null;
    try {
      const res = await fetch(item.customUrl, {
        method: 'POST',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json' },
        ...(ctrl ? { signal: ctrl.signal } : {}),
        body: JSON.stringify({
          input: item.text,
          text: item.text,
          voice: item.voiceName || 'default',
          speed: item.rate,
        }),
      });
      if (myGen !== generation) return;
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const blob = await res.blob();
      if (myGen !== generation) return;
      url = URL.createObjectURL(blob);
      activeObjectUrl = url;
      const audio = new Audio(url);
      activeAudio = audio;
      audio.onended = () => {
        if (myGen !== generation) return;
        finish(myGen);
      };
      audio.onerror = () => {
        if (myGen !== generation) return;
        revokeActiveUrl();
        activeAudio = null;
        speakWebSpeech(item, myGen);
      };
      await audio.play();
    } catch {
      if (url && activeObjectUrl === url) revokeActiveUrl();
      if (myGen !== generation) return;
      speakWebSpeech(item, myGen);
    }
  }

  function speakWebSpeech(item, myGen) {
    if (myGen !== generation) return;
    if (!synth || voices().length === 0) {
      finish(myGen);
      return;
    }
    const utterance = new SpeechSynthesisUtterance(item.text);
    utterance.rate = item.rate;
    utterance.pitch = item.pitch;
    const voice = synth.getVoices().find((v) => v.name === item.voiceName);
    if (voice) utterance.voice = voice;
    utterance.onend = () => finish(myGen);
    utterance.onerror = () => finish(myGen);
    synth.speak(utterance);
  }

  function pump() {
    if (speaking || queue.length === 0) return;
    const item = queue.shift();
    speaking = true;
    const myGen = generation;
    if (item.customUrl && isLoopbackTtsUrl(item.customUrl)) {
      speakCustom(item, myGen);
    } else {
      speakWebSpeech(item, myGen);
    }
  }

  function speak(text, opts = {}) {
    const customUrl = typeof opts.customUrl === 'string' ? opts.customUrl.trim() : '';
    const hasCustom = isLoopbackTtsUrl(customUrl);
    if (!hasCustom && (!synth || voices().length === 0)) return 'no-voices';
    const maxChars = Number.isFinite(Number(opts.maxChars)) ? Math.max(20, Math.min(500, Math.floor(Number(opts.maxChars)))) : 200;
    const cleanText = String(text ?? '').trim().slice(0, maxChars);
    if (!cleanText) return 'empty';
    queue.push({
      text: cleanText,
      rate: typeof opts.rate === 'number' && opts.rate >= 0.5 && opts.rate <= 2.0 ? opts.rate : 1.05,
      pitch: typeof opts.pitch === 'number' && opts.pitch >= 0.5 && opts.pitch <= 2.0 ? opts.pitch : 1.0,
      voiceName: typeof opts.voiceName === 'string' ? opts.voiceName : null,
      customUrl: hasCustom ? customUrl : '',
    });
    while (queue.length > MAX_PENDING) {
      const dropped = queue.shift();
      console.warn('[tts] queue full (max ' + MAX_PENDING + ') — dropped: "' + dropped.text + '"');
    }
    pump();
    return 'queued';
  }

  function clear() {
    generation += 1;
    queue.length = 0;
    speaking = false;
    if (activeAbort) {
      try { activeAbort.abort(); } catch { /* ignore */ }
      activeAbort = null;
    }
    if (activeAudio) {
      activeAudio.onended = null;
      activeAudio.onerror = null;
      try { activeAudio.pause(); } catch { /* ignore */ }
      activeAudio = null;
    }
    revokeActiveUrl();
    if (synth) {
      try { synth.cancel(); } catch { /* ignore */ }
    }
  }

  return { voices, speak, clear };
}
