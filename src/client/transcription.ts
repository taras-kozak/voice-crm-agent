// Asks the server for the text of an utterance. Answers with nothing when there is no recording,
// or when the server has none or takes too long: the browser's own text is used then.
import type { ClientMessage } from "../server/protocol.ts";
import { MAX_SAMPLES_PER_MESSAGE, TRANSCRIPTION_TIMEOUT_MS } from "../server/speech-audio.ts";
import type { Recorder } from "./recorder.ts";

/** Longer than the server's own limit, so its answer has time to arrive. */
const ANSWER_TIMEOUT_MS = TRANSCRIPTION_TIMEOUT_MS + 1000;

export interface TranscriptionDeps {
  recorder: Recorder;
  send(message: ClientMessage): void;
  sendAudio(samples: Int16Array<ArrayBuffer>): void;
}

export class Transcription {
  private readonly deps: TranscriptionDeps;
  private readonly waiting = new Map<string, (text: string | undefined) => void>();
  private count = 0;

  constructor(deps: TranscriptionDeps) {
    this.deps = deps;
  }

  /**
   * The text of what was said since this moment. Undefined at once without a recording.
   * `beforeSending` runs when there is one: what it sends does not wait behind the audio.
   */
  textSince(from: number, beforeSending: () => void): Promise<string | undefined> | undefined {
    const audio = this.deps.recorder.since(from);
    if (audio === undefined) {
      return undefined;
    }
    beforeSending();
    for (let start = 0; start < audio.length; start += MAX_SAMPLES_PER_MESSAGE) {
      this.deps.sendAudio(audio.slice(start, start + MAX_SAMPLES_PER_MESSAGE));
    }
    this.count += 1;
    const id = `u${String(this.count)}`;
    this.deps.send({ type: "transcribe", id });
    return new Promise((resolve) => {
      const timeout = setTimeout(() => {
        this.answered(id, undefined);
      }, ANSWER_TIMEOUT_MS);
      this.waiting.set(id, (text) => {
        clearTimeout(timeout);
        resolve(text);
      });
    });
  }

  answered(id: string, text: string | undefined): void {
    this.waiting.get(id)?.(text);
    this.waiting.delete(id);
  }

  /** The call is over: nothing more is coming. */
  reset(): void {
    for (const id of this.waiting.keys()) {
      this.answered(id, undefined);
    }
  }
}
