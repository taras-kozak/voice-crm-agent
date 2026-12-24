// The one place that talks to the Gemini API over HTTP. The key, the visitor's or the server's
// own, is passed to each request and kept nowhere here.
//
// Plain `fetch` instead of Google's SDK: the server needs one streaming request and one key
// check, and the SDK brings 38 packages for them.
import { setTimeout as sleep } from "node:timers/promises";

import { z } from "zod";

import type { Logger } from "./log.ts";
import { CHECK_TIMEOUT_MS, describeApiError, GeminiApiError, type CheckKey } from "./model-api.ts";
import { SAMPLE_RATE } from "./speech-audio.ts";
import type { Transcribe } from "./transcriber.ts";

export const GEMINI_API = "https://generativelanguage.googleapis.com/v1beta";

/** Before each new try. An overloaded model often answers again within a few seconds. */
const RETRY_PAUSES_MS = [500, 1500, 3000];
/** Answers that a new try may change. Not 429: a spent quota does not come back in a moment. */
const RETRIED = new Set([408, 500, 502, 503, 504]);

/** A part of a turn. What the server does not read (a thought signature) is kept as it came. */
const partSchema = z.looseObject({
  text: z.string().optional(),
  thought: z.boolean().optional(),
  thoughtSignature: z.string().optional(),
  functionCall: z
    .looseObject({
      id: z.string().optional(),
      name: z.string(),
      args: z.record(z.string(), z.unknown()).optional(),
    })
    .optional(),
});

export type GeminiPart = z.infer<typeof partSchema>;

const chunkSchema = z.object({
  candidates: z
    .array(
      z.object({
        content: z.object({ parts: z.array(partSchema).optional() }).optional(),
        finishReason: z.string().optional(),
      }),
    )
    .optional(),
  promptFeedback: z.object({ blockReason: z.string().optional() }).optional(),
  usageMetadata: z
    .object({
      totalTokenCount: z.number().optional(),
      thoughtsTokenCount: z.number().optional(),
    })
    .optional(),
});

export type GeminiChunk = z.infer<typeof chunkSchema>;

const errorSchema = z.object({
  error: z.object({
    code: z.number().optional(),
    status: z.string().optional(),
    details: z.array(z.looseObject({ reason: z.string().optional() })).optional(),
  }),
});

/** The error in a body, or undefined when the body holds none. `reason` is the narrower name. */
function errorIn(body: unknown, httpStatus: number): GeminiApiError | undefined {
  const parsed = errorSchema.safeParse(body);
  if (!parsed.success) {
    return undefined;
  }
  const { code, status, details } = parsed.data.error;
  const reason = details?.find((detail) => detail.reason !== undefined)?.reason;
  return new GeminiApiError(code ?? httpStatus, reason ?? status ?? "unknown");
}

/** `onRefused` gets the status as soon as it is known: the body of a refusal may take longer. */
async function send(
  url: string,
  key: string,
  init: RequestInit,
  onRefused?: (status: number) => void,
): Promise<Response> {
  const response = await fetch(url, {
    ...init,
    // In a header, not in the address: an address ends up in logs. A redirect would carry the
    // header to another host, so none is followed.
    headers: { "content-type": "application/json", "x-goog-api-key": key },
    redirect: "error",
  });
  if (response.ok) {
    return response;
  }
  onRefused?.(response.status);
  const answer: unknown = await response.json().catch(() => undefined);
  // The Interactions API puts the error into a list.
  const body: unknown = Array.isArray(answer) ? answer[0] : answer;
  throw errorIn(body, response.status) ?? new GeminiApiError(response.status, "unknown");
}

/** Told when a try failed, which may be more than once for one try, and when the next one goes out. */
export interface RetryWatch {
  /** `isOverloaded`: the API answered that it cannot take the request now. */
  onFailure(isOverloaded: boolean): void;
  onRetry(): void;
}

/** Tries again while the API is overloaded, and once when the connection failed before an answer. */
async function sendPatiently(
  url: string,
  key: string,
  init: RequestInit,
  signal: AbortSignal,
  watch: RetryWatch,
) {
  let lostConnection = false;
  for (const pause of RETRY_PAUSES_MS) {
    try {
      return await send(url, key, { ...init, signal }, (status) => {
        watch.onFailure(RETRIED.has(status));
      });
    } catch (error) {
      const answered = error instanceof GeminiApiError;
      const passing = answered ? RETRIED.has(error.status) : !lostConnection && !signal.aborted;
      if (!passing) {
        throw error;
      }
      watch.onFailure(answered);
      lostConnection ||= !answered;
    }
    await sleep(pause, undefined, { signal });
    watch.onRetry();
  }
  return send(url, key, { ...init, signal });
}

/** An event's data. An error can arrive as bare JSON, without the `data:` in front of it. */
function dataOf(event: string): string {
  const data = event
    .split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice("data:".length).trimStart())
    .join("\n");
  return data === "" && event.trimStart().startsWith("{") ? event : data;
}

/** The data of each server-sent event. The last one may lack the blank line that ends it. */
async function* events(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const bytes of body) {
    buffer += decoder.decode(bytes, { stream: true });
    const complete = buffer.split(/\r?\n\r?\n/);
    buffer = complete.pop() ?? "";
    yield* complete.map(dataOf).filter((data) => data !== "");
  }
  const last = dataOf(buffer + decoder.decode());
  if (last !== "") {
    yield last;
  }
}

/**
 * Sends one request and yields the pieces of the reply as they arrive. Without a `watch` a
 * request that fails is not tried again.
 */
export async function* streamGemini(
  request: { apiUrl: string; key: string; model: string; body: object },
  signal: AbortSignal,
  watch?: RetryWatch,
): AsyncGenerator<GeminiChunk> {
  const { apiUrl, key, model, body } = request;
  const url = `${apiUrl}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
  const init = { method: "POST", body: JSON.stringify(body) };
  const response =
    watch === undefined
      ? await send(url, key, { ...init, signal })
      : await sendPatiently(url, key, init, signal, watch);
  if (response.body === null) {
    return;
  }
  for await (const data of events(response.body)) {
    const json: unknown = JSON.parse(data);
    const error = errorIn(json, response.status);
    if (error !== undefined) {
      throw error;
    }
    yield chunkSchema.parse(json);
  }
}

const interactionSchema = z.object({
  steps: z.array(
    z.looseObject({
      type: z.string().optional(),
      content: z.array(z.looseObject({ text: z.string().optional() })).optional(),
    }),
  ),
  // One that cannot be read counts as none: it must not cost the user the text.
  usage: z.object({ total_tokens: z.number() }).optional().catch(undefined),
});

const WAV_HEADER_BYTES = 44;

/** A WAV file around the samples: 16-bit, mono. */
function wav(pcm: Buffer): Buffer {
  const header = Buffer.alloc(WAV_HEADER_BYTES);
  header.write("RIFF", 0);
  header.writeUInt32LE(WAV_HEADER_BYTES - 8 + pcm.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/**
 * Writes down what is said, in English. One try: the user is waiting, and the page has the
 * browser's own text. This model answers on the Interactions API only; `store: false` asks
 * Google not to keep the recording for later requests.
 */
export function geminiTranscribe(model: string, apiUrl: string = GEMINI_API): Transcribe {
  return async (key, pcm, signal, onTokens) => {
    const response = await send(`${apiUrl}/interactions`, key, {
      method: "POST",
      body: JSON.stringify({
        model,
        input: [{ type: "audio", data: wav(pcm).toString("base64"), mime_type: "audio/wav" }],
        generation_config: { transcription_config: { language_codes: ["en-US"] } },
        store: false,
      }),
      signal,
    });
    const { steps, usage } = interactionSchema.parse(await response.json());
    if (usage !== undefined) {
      onTokens(usage.total_tokens);
    }
    return steps
      .filter((step) => step.type === undefined || step.type === "model_output")
      .flatMap((step) => step.content ?? [])
      .map((content) => content.text ?? "")
      .join(" ");
  };
}

/**
 * Listing models is free. The API answers a key it does not know with 400 and the reason
 * `API_KEY_INVALID`, and one it does not let in with 401 or 403.
 */
export function geminiKeyCheck(
  log: Logger,
  apiUrl: string = GEMINI_API,
  timeoutMs: number = CHECK_TIMEOUT_MS,
): CheckKey {
  return async (key, signal) => {
    try {
      const response = await send(`${apiUrl}/models?pageSize=1`, key, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
      });
      await response.body?.cancel();
      return "ok";
    } catch (error) {
      if (
        error instanceof GeminiApiError &&
        (error.status === 401 || error.status === 403 || error.type === "API_KEY_INVALID")
      ) {
        return "rejected";
      }
      if (!signal.aborted) {
        log("gemini_key_unchecked", describeApiError(error));
      }
      return "unreachable";
    }
  };
}
