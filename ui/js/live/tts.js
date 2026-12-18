// SHOWDECK — speech queue (Browser-only module).
//
// makeTts() wraps Web Speech API with a bounded sequential queue (max 8 pending),
// supports voiceName, rate, pitch, maxChars, AND an optional loopback customUrl
// (e.g. local Piper / Kokoro / OpenAI-compatible /v1/audio/speech TTS server).

const MAX_PENDING = 8;

export function makeTts() {
  const synth = typeof window !== 'undefined' && window.speechSynthesis ? window.speechSynthesis : null;
  const queue = [];
  let speaking = false;
  let activeAudio = null;

  function voices() {
    if (!synth) return [];
    try {
      return synth.getVoices().map((v) => ({ name: v.name, lang: v.lang }));
    } catch {
      return [];
    }
  }

  function finish() {
    speaking = false;
    activeAudio = null;
    pump();
  }

  async function speakCustom(item) {
    try {
      const res = await fetch(item.customUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input: item.text,
          text: item.text,
          voice: item.voiceName || 'default',
          speed: item.rate,
        }),
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      activeAudio = audio;
      audio.onended = () => {
        URL.revokeObjectURL(url);
        finish();
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        speakWebSpeech(item);
      };
      await audio.play();
    } catch {
      speakWebSpeech(item);
    }
  }

  function speakWebSpeech(item) {
    if (!synth || voices().length === 0) {
      finish();
      return;
    }
    const utterance = new SpeechSynthesisUtterance(item.text);
    utterance.rate = item.rate;
    utterance.pitch = item.pitch;
    const voice = synth.getVoices().find((v) => v.name === item.voiceName);
    if (voice) utterance.voice = voice;
    utterance.onend = finish;
    utterance.onerror = finish;
    synth.speak(utterance);
  }

  function pump() {
    if (speaking || queue.length === 0) return;
    const item = queue.shift();
    speaking = true;
    if (item.customUrl && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/i.test(item.customUrl)) {
      speakCustom(item);
    } else {
      speakWebSpeech(item);
    }
  }

  function speak(text, opts = {}) {
    const customUrl = typeof opts.customUrl === 'string' ? opts.customUrl.trim() : '';
    const hasCustom = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/i.test(customUrl);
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
    queue.length = 0;
    speaking = false;
    if (activeAudio) {
      try { activeAudio.pause(); } catch { /* ignore */ }
      activeAudio = null;
    }
    if (synth) synth.cancel();
  }

  return { voices, speak, clear };
}
