// The user's speech on its way to the transcription model. The page streams an utterance as
// binary messages and then asks for its text; the page keeps the browser's own version, so
// whatever goes wrong here is answered without a text and the call goes on.
import { MAX_UTTERANCE_MS, SAMPLE_RATE, TRANSCRIPTION_TIMEOUT_MS } from "../shared/speech-audio.ts";
import type { DailyBudget } from "./limits.ts";
import type { Logger } from "./log.ts";
import { describeApiError, ModelApiError } from "./model-api.ts";

const BYTES_PER_SECOND = SAMPLE_RATE * 2;
/** A piece of slack: the page cuts at whole pieces. A longer utterance is dropped. */
const MAX_UTTERANCE_BYTES = (MAX_UTTERANCE_MS / 1000 + 1) * BYTES_PER_SECOND;
/** Requests at the same time: a page that asks faster than a person speaks gets no text. */
const MAX_RUNNING = 3;

/**
 * What a second of audio costs, for an answer that does not say what it used:
 * https://ai.google.dev/gemini-api/docs/audio. The few tokens of the text are not in it.
 */
const TOKENS_PER_SECOND = 32;

/** Writes down one utterance on this key. `onTokens` hears what it used, when the API says so. */
export type Transcribe = (
  key: string,
  pcm: Buffer,
  signal: AbortSignal,
  onTokens: (tokens: number) => void,
) => Promise<string>;

export interface TranscriberDeps {
  /** Undefined when no model writes speech down: every utterance is then answered without a text. */
  transcribe: Transcribe | undefined;
  key: string;
  /** Pays for the requests. Undefined on a visitor's key, which no limit of the server covers. */
  budget: DailyBudget | undefined;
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

  /** The connection was cut: what is here of an utterance lacks its end. */
  dropAudio(): void {
    this.pcm = undefined;
    this.bytes = 0;
  }

  /** The utterance is complete: its text is answered under this id. */
  finish(id: string): void {
    const pcm = this.pcm?.subarray(0, this.bytes);
    this.pcm = undefined;
    this.bytes = 0;
    const { transcribe } = this.deps;
    if (
      transcribe === undefined ||
      pcm === undefined ||
      pcm.length % 2 !== 0 ||
      this.running >= MAX_RUNNING ||
      this.deps.budget?.spent() === true
    ) {
      this.deps.answer(id, undefined);
      return;
    }
    this.running += 1;
    this.request(transcribe, pcm)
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

  private async request(transcribe: Transcribe, pcm: Buffer): Promise<string | undefined> {
    const { key, budget, log, sessionId } = this.deps;
    const startedAt = performance.now();
    const facts = {
      session: sessionId,
      audioMs: Math.round((pcm.length / BYTES_PER_SECOND) * 1000),
    };
    let tokens = Math.ceil((pcm.length / BYTES_PER_SECOND) * TOKENS_PER_SECOND);
    try {
      const signal = AbortSignal.any([
        this.closing.signal,
        AbortSignal.timeout(TRANSCRIPTION_TIMEOUT_MS),
      ]);
      const text = (
        await transcribe(key, pcm, signal, (used) => {
          tokens = used;
        })
      ).trim();
      log("speech_transcribed", {
        ...facts,
        ms: Math.round(performance.now() - startedAt),
        empty: text === "",
      });
      return text === "" ? undefined : text;
    } catch (error) {
      if (error instanceof ModelApiError) {
        // Refused, so nothing was used. One that was stopped or ran out of time is billed.
        tokens = 0;
      }
      if (!this.closing.signal.aborted) {
        log("transcription_failed", { ...facts, ...describeApiError(error) });
      }
      return undefined;
    } finally {
      budget?.add(tokens);
    }
  }
}
