// Speaks the agent's sentences with the browser's speech synthesis, one after another, and
// keeps track of how far each one got.
import type { Speaker, SpeechDone, SpeechResult } from "./speaker.ts";
import { estimateSpoken, pickVoice, spokenBefore } from "./speech-progress.ts";

interface Sentence {
  text: string;
  done: SpeechDone;
  askedAt: number;
  /** When the voice was first heard of: its start event, or a boundary from one that sends none. */
  startedAt: number | undefined;
  /** The position of the last boundary event, when the voice sends them. */
  boundary: number | undefined;
  watchdog: ReturnType<typeof setTimeout> | undefined;
}

/**
 * Some voices never send the end event. A sentence that has been "speaking" for far longer
 * than it can take counts as spoken, so the call does not wait for it forever.
 */
function longestSpeechMs(text: string): number {
  return 4000 + text.length * 200;
}

/** A voice that has not started after this long is taken for a failed one. A network voice is slow. */
const LATEST_START_MS = 3000;

export class BrowserSpeaker implements Speaker {
  private readonly synthesis: SpeechSynthesis;
  private readonly queue: { text: string; done: SpeechDone }[] = [];
  private sentence: Sentence | undefined;

  constructor(synthesis: SpeechSynthesis) {
    this.synthesis = synthesis;
    // Chrome loads its voices after the first request for them, which returns none.
    synthesis.getVoices();
  }

  get current(): string | undefined {
    return this.sentence?.text;
  }

  get speaking(): boolean {
    return this.sentence !== undefined || this.queue.length > 0;
  }

  say(text: string, done: SpeechDone): void {
    this.queue.push({ text, done });
    this.speakNext();
  }

  cancel(stopped?: (heard: SpeechResult | undefined) => void): void {
    const current = this.sentence;
    const waiting = this.queue.splice(0);
    if (current === undefined) {
      stopped?.(undefined);
      return;
    }
    // Cleared first: the browser's own events for the cancelled sentence find nothing to end.
    this.sentence = undefined;
    clearTimeout(current.watchdog);
    this.synthesis.cancel();
    const heard = heardOf(current);
    stopped?.(heard);
    const aloud = voiceStarted(current);
    const failed = !aloud && performance.now() - current.askedAt > LATEST_START_MS;
    current.done(heard, aloud, failed);
    for (const sentence of waiting) {
      sentence.done({ complete: false, spoken: "", approximate: false }, false, false);
    }
  }

  private speakNext(): void {
    if (this.sentence !== undefined) {
      return;
    }
    const next = this.queue.shift();
    if (next === undefined) {
      return;
    }
    const sentence: Sentence = {
      ...next,
      askedAt: performance.now(),
      startedAt: undefined,
      boundary: undefined,
      watchdog: undefined,
    };
    this.sentence = sentence;
    const utterance = new SpeechSynthesisUtterance(next.text);
    utterance.lang = "en-US";
    const voice = pickVoice(this.synthesis.getVoices());
    if (voice !== undefined) {
      utterance.voice = voice;
    }
    utterance.onstart = () => {
      sentence.startedAt = performance.now();
    };
    utterance.onboundary = (event) => {
      sentence.startedAt ??= performance.now();
      // A voice may also mark where a sentence starts, which says nothing about the words.
      if (event.name === "word") {
        sentence.boundary = Math.max(sentence.boundary ?? 0, event.charIndex);
      }
    };
    utterance.onend = () => {
      this.finish(sentence, true, false);
    };
    // A sentence the browser could not speak still stands in the transcript: the call goes on.
    utterance.onerror = () => {
      this.finish(sentence, voiceStarted(sentence), true);
    };
    sentence.watchdog = setTimeout(() => {
      // The browser may still hold this sentence: the next one would wait behind it, and with
      // none left the user could not stop it any more.
      const aloud = voiceStarted(sentence);
      this.finish(sentence, aloud, !aloud, () => {
        this.synthesis.cancel();
      });
    }, longestSpeechMs(next.text));
    this.synthesis.speak(utterance);
  }

  /** Reports a sentence as spoken and starts the next one, after `release` freed the browser. */
  private finish(sentence: Sentence, aloud: boolean, failed: boolean, release?: () => void): void {
    if (this.sentence !== sentence) {
      return;
    }
    clearTimeout(sentence.watchdog);
    // Cleared before the release: Safari sends the error event inside its `cancel()` and then
    // forgets the utterance it holds, which must not be the next one yet.
    this.sentence = undefined;
    release?.();
    sentence.done({ complete: true, spoken: sentence.text, approximate: false }, aloud, failed);
    this.speakNext();
  }
}

/** Whether the browser has spoken any of this sentence yet. */
function voiceStarted(sentence: Sentence): boolean {
  return sentence.startedAt !== undefined;
}

/** What the user heard of a sentence that is cut off now. */
function heardOf(sentence: Sentence): SpeechResult {
  if (sentence.boundary !== undefined) {
    return {
      complete: false,
      spoken: spokenBefore(sentence.text, sentence.boundary),
      approximate: false,
    };
  }
  if (sentence.startedAt === undefined) {
    return { complete: false, spoken: "", approximate: false };
  }
  return {
    complete: false,
    spoken: estimateSpoken(sentence.text, performance.now() - sentence.startedAt),
    approximate: true,
  };
}
