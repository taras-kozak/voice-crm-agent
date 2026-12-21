// Stand-ins for the browser's speech objects, installed before any page script runs. Headless
// Chromium has no voices, and a test has to decide when a sentence starts a word and when it
// ends. The page code under test is the real one; only the browser's edge is replaced.

/**
 * A synthesizer that "speaks" one utterance at a time. A sentence ends at once unless the
 * test called `speechStandIn.hold()`; then it lasts until `finish()` or a cancel.
 * In the page: `window.speechStandIn`.
 */
export const SPEECH_STAND_IN = `
(() => {
  const state = {
    held: false,
    started: [],
    cancels: 0,
    voices: [
      { name: "Network voice", lang: "en-US", localService: false },
      { name: "Device voice", lang: "en-US", localService: true },
    ],
  };
  let current;
  let queue = [];
  class Utterance {
    constructor(text) {
      this.text = text;
      this.lang = "";
      this.voice = null;
      this.onstart = null;
      this.onend = null;
      this.onerror = null;
      this.onboundary = null;
    }
  }
  const pump = () => {
    if (current !== undefined || queue.length === 0) {
      return;
    }
    const utterance = queue.shift();
    current = utterance;
    setTimeout(() => {
      if (current !== utterance) {
        return;
      }
      state.started.push({ text: utterance.text, voice: utterance.voice?.name ?? null });
      utterance.onstart?.({});
      if (!state.held) {
        finish();
      }
    }, 0);
  };
  const finish = () => {
    const utterance = current;
    if (utterance === undefined) {
      return;
    }
    current = undefined;
    utterance.onend?.({});
    pump();
  };
  const synthesis = {
    getVoices: () => state.voices,
    speak: (utterance) => {
      queue.push(utterance);
      pump();
    },
    cancel: () => {
      state.cancels += 1;
      const cut = current;
      current = undefined;
      queue = [];
      cut?.onerror?.({ error: "interrupted" });
    },
  };
  Object.defineProperty(window, "speechSynthesis", { value: synthesis, configurable: true });
  window.SpeechSynthesisUtterance = Utterance;
  window.speechStandIn = {
    state,
    hold: () => {
      state.held = true;
    },
    /** The voice starts the word at this position of the sentence being spoken. */
    boundary: (charIndex) => {
      current?.onboundary?.({ name: "word", charIndex });
    },
    finish,
    speaking: () => current?.text ?? null,
  };
})();
`;

/** A browser that has no speech synthesis at all. */
export const NO_SPEECH_SYNTHESIS = `
  delete window.speechSynthesis;
  delete window.SpeechSynthesisUtterance;
`;
