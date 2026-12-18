// BACKSTAGE — speech queue (Phase 3). Browser-only module.
//
// makeTts() wraps speechSynthesis with a bounded queue: at most 5 pending
// utterances — when a sixth arrives the OLDEST pending one is dropped and
// the drop is reported (console + the queue's own accounting). speak()
// quietly returns the string 'no-voices' when the browser has no voices
// at all (headless/locked-down environments) instead of throwing.

const MAX_PENDING = 5;

export function makeTts() {
  const synth = typeof window !== 'undefined' && window.speechSynthesis ? window.speechSynthesis : null;
  const queue = []; // pending { text, rate, voiceName }
  let speaking = false;

  /**
   * Current voices as plain {name, lang} objects (never the live objects).
   * @returns {Array<{name: string, lang: string}>}
   */
  function voices() {
    if (!synth) return [];
    return synth.getVoices().map((v) => ({ name: v.name, lang: v.lang }));
  }

  function pump() {
    if (speaking || queue.length === 0) return;
    const item = queue.shift();
    const utterance = new SpeechSynthesisUtterance(item.text);
    utterance.rate = item.rate;
    const voice = synth.getVoices().find((v) => v.name === item.voiceName);
    if (voice) utterance.voice = voice;
    speaking = true;
    utterance.onend = () => {
      speaking = false;
      pump();
    };
    utterance.onerror = () => {
      speaking = false;
      pump();
    };
    synth.speak(utterance);
  }

  /**
   * Queue an utterance. rate defaults to 1.1; voiceName picks a voice.
   * Returns 'no-voices' (quietly, nothing queued) when no voices exist.
   * @param {string} text
   * @param {{rate?: number, voiceName?: string}} [opts]
   * @returns {string} 'no-voices' | 'queued'
   */
  function speak(text, opts = {}) {
    if (!synth || voices().length === 0) return 'no-voices';
    queue.push({
      text: String(text ?? ''),
      rate: typeof opts.rate === 'number' && opts.rate > 0 ? opts.rate : 1.1,
      voiceName: typeof opts.voiceName === 'string' ? opts.voiceName : null,
    });
    while (queue.length > MAX_PENDING) {
      const dropped = queue.shift(); // drop the OLDEST pending utterance
      console.warn('[tts] queue full (max ' + MAX_PENDING + ') — dropped: "' + dropped.text + '"');
    }
    pump();
    return 'queued';
  }

  /** Drop everything: the pending queue and any utterance in flight. */
  function clear() {
    queue.length = 0;
    speaking = false;
    if (synth) synth.cancel();
  }

  return { voices, speak, clear };
}
