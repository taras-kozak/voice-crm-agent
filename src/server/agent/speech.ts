// What the agent said and what the page reported back about it. The page speaks each sentence
// and answers with `speech_done`: spoken to its end, or cut off with the part that was heard.

export interface SpeechEnd {
  complete: boolean;
  spoken: string;
  approximate: boolean;
}

export interface Sentence {
  readonly id: string;
  readonly text: string;
  /** Set once the page reported how the sentence ended. */
  end: SpeechEnd | undefined;
}

/** Whether the page reported that the sentence was cut off before its first word was over. */
export function heardNothingOf({ end }: Sentence): boolean {
  return end?.complete === false && end.spoken.trim() === "";
}

type WaitOutcome = "ended" | "timeout" | "stopped";

export class SpeechTrack {
  private readonly send: (id: string, text: string) => void;
  private readonly sentences = new Map<string, Sentence>();
  private readonly waiters = new Map<string, Set<() => void>>();
  private last: Sentence | undefined;
  private count = 0;

  constructor(send: (id: string, text: string) => void) {
    this.send = send;
  }

  /** The sentence said last, if any. */
  get lastSaid(): Sentence | undefined {
    return this.last;
  }

  /**
   * Whether the user heard no whole word of any sentence said after this one. The page reports
   * the words before the one it was cut off in, so a first word may have begun: too little for the
   * user to answer it. The ones in `repeats` do not count.
   */
  isLastHeard(sentence: Sentence, repeats: ReadonlySet<Sentence>): boolean {
    const all = [...this.sentences.values()];
    return all
      .slice(all.indexOf(sentence) + 1)
      .every((later) => repeats.has(later) || heardNothingOf(later));
  }

  /** Sends a sentence to the page for speech. */
  say(text: string): Sentence {
    this.count += 1;
    const sentence: Sentence = { id: `s${this.count}`, text, end: undefined };
    this.sentences.set(sentence.id, sentence);
    this.last = sentence;
    this.send(sentence.id, text);
    return sentence;
  }

  /** The page reported the end of a sentence. Returns it, or undefined for an unknown id. */
  report(id: string, end: SpeechEnd): Sentence | undefined {
    const sentence = this.sentences.get(id);
    if (sentence === undefined || sentence.end !== undefined) {
      return undefined;
    }
    sentence.end = end;
    for (const wake of this.waiters.get(id) ?? []) {
      wake();
    }
    this.waiters.delete(id);
    return sentence;
  }

  /**
   * Waits until the page reported the end of this sentence (by default the last one said), at
   * most `timeoutMs`, and no longer than the signal allows.
   */
  async ended(
    timeoutMs: number,
    signal?: AbortSignal,
    sentence: Sentence | undefined = this.last,
  ): Promise<WaitOutcome> {
    if (sentence === undefined || sentence.end !== undefined) {
      return "ended";
    }
    if (signal?.aborted === true) {
      return "stopped";
    }
    const waiters = this.waiters.get(sentence.id) ?? new Set<() => void>();
    this.waiters.set(sentence.id, waiters);
    return new Promise((resolve) => {
      const finish = (outcome: WaitOutcome) => {
        clearTimeout(timer);
        waiters.delete(onEnd);
        signal?.removeEventListener("abort", onStop);
        resolve(outcome);
      };
      const onEnd = () => {
        finish("ended");
      };
      const onStop = () => {
        finish("stopped");
      };
      const timer = setTimeout(() => {
        finish("timeout");
      }, timeoutMs);
      waiters.add(onEnd);
      signal?.addEventListener("abort", onStop, { once: true });
    });
  }
}
