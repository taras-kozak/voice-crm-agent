// Stand-ins for the browser's speech objects, installed before any page script runs. Headless
// Chromium has no voices, and a test has to decide when a sentence starts a word and when it
// ends. The page code under test is the real one; only the browser's edge is replaced.

/**
 * A synthesizer that "speaks" one utterance at a time. A sentence ends at once unless the
 * test called `speechStandIn.hold()`; then it lasts until `finish()` or a cancel.
 * After `loseVoice(how)` no sentence starts: each one "fails" at once, or "hangs" with no event.
 * In the page: `window.speechStandIn`.
 */
export const SPEECH_STAND_IN = `
(() => {
  const state = {
    held: false,
    lostVoice: null,
    started: [],
    cancels: 0,
    voices: [
      { name: "Network voice", lang: "en-US", localService: false },
      { name: "Device voice", lang: "en-US", localService: true },
    ],
  };
  let current;
  let queue = [];
  let voicesRequested = false;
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
      if (state.lostVoice !== null) {
        if (state.lostVoice === "fails") {
          fail();
        }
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
  const fail = () => {
    const failed = current;
    current = undefined;
    failed?.onerror?.({ error: "synthesis-failed" });
    pump();
  };
  const synthesis = {
    // As in Chrome: the first request returns no voice and makes the browser load them.
    getVoices: () => {
      const loaded = voicesRequested;
      voicesRequested = true;
      return loaded ? state.voices : [];
    },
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
      // As in Safari: whatever the page asked for inside that event is forgotten too.
      current = undefined;
      queue = [];
    },
  };
  Object.defineProperty(window, "speechSynthesis", { value: synthesis, configurable: true });
  window.SpeechSynthesisUtterance = Utterance;
  window.speechStandIn = {
    state,
    hold: () => {
      state.held = true;
    },
    /** The voice starts the word (or the sentence) at this position of the text being spoken. */
    boundary: (charIndex, name = "word") => {
      current?.onboundary?.({ name, charIndex });
    },
    /** The engine gives up on the sentence being spoken. */
    fail,
    loseVoice: (how) => {
      state.lostVoice = how;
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

/**
 * A recognizer that hears what the test tells it to. In the page: `window.recognitionStandIn`.
 * `hear(text, isFinal)` delivers a result: as in the browser, a run's results stay in the list
 * and the words that were not final are replaced. `hearAll(parts, changedFrom)` replaces them
 * with several interim results and names the first that changed. `end()` ends the run as the browser does after a
 * silence, `fail(error)` ends it with an error, `block()` makes every start fail as it does
 * when the user refuses the microphone. `state.overlaps` counts the runs that started while
 * another one was still active.
 * Only the prefixed name exists: the bundled Chromium has both, some browsers just that one.
 */
export const RECOGNITION_STAND_IN = `
(() => {
  const state = { starts: 0, overlaps: 0, running: false, blocked: false, settings: null };
  let active;
  let results = [];
  const resultOf = (text, isFinal) =>
    Object.assign([{ transcript: text, confidence: 1 }], { isFinal });
  const stop = (recognition) => {
    if (active === recognition) {
      active = undefined;
      state.running = false;
    }
  };
  class Recognition {
    constructor() {
      this.continuous = false;
      this.interimResults = false;
      this.lang = "";
      this.onresult = null;
      this.onerror = null;
      this.onend = null;
    }
    start(track) {
      window.recognitionStandIn.track = track;
      results = [];
      state.starts += 1;
      if (state.blocked) {
        setTimeout(() => {
          this.onerror?.({ error: "not-allowed" });
          this.onend?.();
        }, 0);
        return;
      }
      if (active !== undefined) {
        state.overlaps += 1;
      }
      active = this;
      state.running = true;
      state.settings = {
        continuous: this.continuous,
        interimResults: this.interimResults,
        lang: this.lang,
      };
    }
    abort() {
      stop(this);
      setTimeout(() => this.onend?.(), 0);
    }
  }
  delete window.SpeechRecognition;
  Object.defineProperty(window, "webkitSpeechRecognition", {
    value: Recognition,
    configurable: true,
  });
  window.recognitionStandIn = {
    state,
    block: () => {
      state.blocked = true;
    },
    hear: (text, isFinal) => {
      results = results.filter((result) => result.isFinal);
      results.push(resultOf(text, isFinal));
      active?.onresult?.({ resultIndex: results.length - 1, results });
    },
    hearAll: (parts, changedFrom) => {
      results = results.filter((result) => result.isFinal);
      const resultIndex = results.length + changedFrom;
      results.push(...parts.map((text) => resultOf(text, false)));
      active?.onresult?.({ resultIndex, results });
    },
    end: () => {
      const ended = active;
      stop(ended);
      ended?.onend?.();
    },
    fail: (error) => {
      const failed = active;
      failed?.onerror?.({ error });
      stop(failed);
      failed?.onend?.();
    },
  };
})();
`;

/** A browser that has no speech recognition at all. */
export const NO_SPEECH_RECOGNITION = `
  delete window.SpeechRecognition;
  delete window.webkitSpeechRecognition;
`;
