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

export interface Speaker {
  /** Queues a sentence. `done` is called exactly once, when it ended or was cut off. */
  say(text: string, done: (result: SpeechResult) => void): void;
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
  /** False when sentences are only shown: the microphone cannot hear them. */
  readonly audible: boolean;
}

/** Speaks nothing and reports every sentence as heard: for a browser without speech output. */
export class SilentSpeaker implements Speaker {
  readonly speaking = false;
  readonly current = undefined;
  readonly audible = false;

  say(text: string, done: (result: SpeechResult) => void): void {
    queueMicrotask(() => {
      done({ complete: true, spoken: text, approximate: false });
    });
  }

  cancel(stopped?: (heard: undefined) => void): void {
    stopped?.(undefined);
  }
}
