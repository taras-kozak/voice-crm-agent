// How the page speaks the agent's sentences, and what it reports back about each one.

export interface SpeechResult {
  /** True when the sentence was spoken to its end. */
  complete: boolean;
  /** The part that was spoken. */
  spoken: string;
  /** True when that part is an estimate from the time spoken. */
  approximate: boolean;
}

export interface Speaker {
  /** Queues a sentence. `done` is called exactly once, when it ended or was cut off. */
  say(text: string, done: (result: SpeechResult) => void): void;
  /**
   * Stops speech at once and drops the queue. Returns what was heard of the sentence that
   * was being spoken, or undefined when nothing was.
   */
  cancel(): SpeechResult | undefined;
  /** True while a sentence is being spoken or waits in the queue. */
  readonly speaking: boolean;
}

/** Speaks nothing and reports every sentence as heard: for a browser without speech output. */
export class SilentSpeaker implements Speaker {
  readonly speaking = false;

  say(text: string, done: (result: SpeechResult) => void): void {
    queueMicrotask(() => {
      done({ complete: true, spoken: text, approximate: false });
    });
  }

  cancel(): undefined {
    return undefined;
  }
}
