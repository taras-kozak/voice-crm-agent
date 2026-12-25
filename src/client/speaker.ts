// How the page speaks the agent's sentences, and what it reports back about each one.

export interface SpeechResult {
  /**
   * True when the sentence was spoken to its end, or when it could not be spoken and stands in
   * the transcript instead. False only when it was cut off.
   */
  complete: boolean;
  /** The part that was spoken. */
  spoken: string;
  /** True when that part is an estimate from the time spoken. */
  approximate: boolean;
}

/**
 * `aloud` tells whether a voice spoke any of the sentence: without one, the microphone had nothing
 * to hear. `failed` tells whether the voice gave up on it, before its first word or after, or kept
 * silent too long. Both stay on the page, since the server treats a sentence that was only shown
 * as spoken.
 */
export type SpeechDone = (result: SpeechResult, aloud: boolean, failed: boolean) => void;

export interface Speaker {
  /** Queues a sentence. `done` is called exactly once, when it ended or was cut off. */
  say(text: string, done: SpeechDone): void;
  /**
   * Stops speech at once and drops the queue. `stopped` gets what was heard of the sentence
   * that was being spoken, or undefined when nothing was. It runs before any `done`: the server
   * takes a waiting sentence's empty report for an interruption with nothing heard.
   */
  cancel(stopped?: (heard: SpeechResult | undefined) => void): void;
  /** True while a sentence is being spoken or waits in the queue. */
  readonly speaking: boolean;
  /** The sentence being spoken aloud now, if any. */
  readonly current: string | undefined;
}

/** Speaks nothing and reports every sentence as heard: for a browser without speech output. */
export class SilentSpeaker implements Speaker {
  readonly speaking = false;
  readonly current = undefined;

  say(text: string, done: SpeechDone): void {
    queueMicrotask(() => {
      done({ complete: true, spoken: text, approximate: false }, false, true);
    });
  }

  cancel(stopped?: (heard: undefined) => void): void {
    stopped?.(undefined);
  }
}
