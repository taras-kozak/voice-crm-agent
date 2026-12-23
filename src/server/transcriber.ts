// The user's speech on its way to the transcription model. The page streams an utterance as
// binary messages and then asks for its text; the page keeps the browser's own version, so
// whatever goes wrong here is answered without a text and the call goes on.
import type { Logger } from "./log.ts";
import { describeApiError } from "./model-api.ts";
import { MAX_UTTERANCE_MS, SAMPLE_RATE, TRANSCRIPTION_TIMEOUT_MS } from "./speech-audio.ts";

const BYTES_PER_SECOND = SAMPLE_RATE * 2;
/** A piece of slack: the page cuts at whole pieces. A longer utterance is dropped. */
const MAX_UTTERANCE_BYTES = (MAX_UTTERANCE_MS / 1000 + 1) * BYTES_PER_SECOND;
/** Requests at the same time: a page that asks faster than a person speaks gets no text. */
const MAX_RUNNING = 3;

/** Writes down one utterance on the visitor's key. */
export type Transcribe = (key: string, pcm: Buffer, signal: AbortSignal) => Promise<string>;

export interface TranscriberDeps {
  transcribe: Transcribe;
  key: string;
  log: Logger;
  sessionId: string;
  answer(id: string, text: string | undefined): void;
}

export class Transcriber {
  private readonly deps: TranscriberDeps;
  private readonly closing = new AbortController();
  /**
   * The samples so far, copied into one buffer: a message kept as it came can hold on to a much
   * larger piece of what the socket read.
   */
  private pcm: Buffer | undefined;
  private bytes = 0;
  private running = 0;

  constructor(deps: TranscriberDeps) {
    this.deps = deps;
  }

  /** The next piece of the utterance. */
  audio(chunk: Buffer): void {
    if (chunk.length === 0) {
      return;
    }
    if (this.bytes + chunk.length > MAX_UTTERANCE_BYTES) {
      // Too long: the rest is dropped too, and the utterance gets no text.
      this.pcm = undefined;
      this.bytes = Infinity;
      return;
    }
    this.pcm ??= Buffer.alloc(MAX_UTTERANCE_BYTES);
    chunk.copy(this.pcm, this.bytes);
    this.bytes += chunk.length;
  }

  /** The utterance is complete: its text is answered under this id. */
  finish(id: string): void {
    const pcm = this.pcm?.subarray(0, this.bytes);
    this.pcm = undefined;
    this.bytes = 0;
    if (pcm === undefined || pcm.length % 2 !== 0 || this.running >= MAX_RUNNING) {
      this.deps.answer(id, undefined);
      return;
    }
    this.running += 1;
    this.request(pcm)
      .then((text) => {
        this.deps.answer(id, text);
      })
      .catch(() => undefined)
      .finally(() => {
        this.running -= 1;
      });
  }

  close(): void {
    this.closing.abort();
    this.pcm = undefined;
  }

  private async request(pcm: Buffer): Promise<string | undefined> {
    const { transcribe, key, log, sessionId } = this.deps;
    const startedAt = performance.now();
    const facts = {
      session: sessionId,
      audioMs: Math.round((pcm.length / BYTES_PER_SECOND) * 1000),
    };
    try {
      const signal = AbortSignal.any([
        this.closing.signal,
        AbortSignal.timeout(TRANSCRIPTION_TIMEOUT_MS),
      ]);
      const text = (await transcribe(key, pcm, signal)).trim();
      log("speech_transcribed", {
        ...facts,
        ms: Math.round(performance.now() - startedAt),
        empty: text === "",
      });
      return text === "" ? undefined : text;
    } catch (error) {
      if (!this.closing.signal.aborted) {
        log("transcription_failed", { ...facts, ...describeApiError(error) });
      }
      return undefined;
    }
  }
}
