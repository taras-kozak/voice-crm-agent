// The one place that talks to the Gemini API over HTTP. The key, the visitor's or the server's
// own, is passed to each request and kept nowhere here.
//
// Plain `fetch` instead of Google's SDK: the server needs one streaming request and one key
// check, and the SDK brings 38 packages for them.
import { z } from "zod";

import { SAMPLE_RATE } from "../../shared/speech-audio.ts";
import type { Logger } from "../log.ts";
import {
  CHECK_TIMEOUT_MS,
  describeApiError,
  ModelApiError,
  type ApiErrorKind,
  type CheckKey,
} from "../model-api.ts";
import type { Transcribe } from "../transcriber.ts";
import type { TryWatch } from "./patience.ts";

export const GEMINI_API = "https://generativelanguage.googleapis.com/v1beta";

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
      // For the log only: anything but a short word counts as none, and must not cost the reply.
      serviceTier: z
        .string()
        .regex(/^[\w-]{1,32}$/)
        .optional()
        .catch(undefined),
    })
    .optional(),
});

export type GeminiChunk = z.infer<typeof chunkSchema>;

const errorSchema = z.object({
  error: z.object({
    code: z.number().optional(),
    status: z.string().optional(),
    details: z
      .array(
        z.looseObject({
          reason: z.string().optional(),
          // Which quota was reached. One that cannot be read must not cost the error.
          violations: z
            .array(z.looseObject({ quotaId: z.string().optional() }))
            .optional()
            .catch(undefined),
        }),
      )
      .optional(),
  }),
});

/** Gemini's name for a request it cannot read: our fault, whatever key it came with. */
const REQUEST_MALFORMED = "INVALID_ARGUMENT";
const KEY_REFUSED_STATUSES: ReadonlySet<number> = new Set([400, 401, 402, 403]);

function kindOf(status: number, type: string): ApiErrorKind {
  if (type === REQUEST_MALFORMED) {
    return "malformed";
  }
  if (status === 429) {
    return "quota";
  }
  return KEY_REFUSED_STATUSES.has(status) ? "key" : "unavailable";
}

/** Gemini names a day's quota like `GenerateRequestsPerDayPerProjectPerModel-FreeTier`. */
const PER_DAY = "PerDay";

function apiError(status: number, type: string, quotaIds: string[] = []): ModelApiError {
  const spentForTheDay = status === 429 && quotaIds.some((id) => id.includes(PER_DAY));
  return new ModelApiError(kindOf(status, type), status, type, spentForTheDay);
}

/** The error in a body, or undefined when the body holds none. `reason` is the narrower name. */
function errorIn(body: unknown, httpStatus: number): ModelApiError | undefined {
  const parsed = errorSchema.safeParse(body);
  if (!parsed.success) {
    return undefined;
  }
  const { code, status, details } = parsed.data.error;
  const reason = details?.find((detail) => detail.reason !== undefined)?.reason;
  const quotaIds = details
    ?.flatMap((detail) => detail.violations ?? [])
    .flatMap((violation) => violation.quotaId ?? []);
  return apiError(code ?? httpStatus, reason ?? status ?? "unknown", quotaIds);
}

/** `onRefused` runs as soon as the status is known: the body of a refusal may take longer. */
async function send(
  url: string,
  key: string,
  init: RequestInit,
  onRefused?: () => void,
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
  onRefused?.();
  const answer: unknown = await response.json().catch(() => undefined);
  // The Interactions API puts the error into a list.
  const body: unknown = Array.isArray(answer) ? answer[0] : answer;
  throw errorIn(body, response.status) ?? apiError(response.status, "unknown");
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

/** Sends one request and yields the pieces of the reply as they arrive. */
export async function* streamGemini(
  request: { apiUrl: string; key: string; model: string; body: object },
  signal: AbortSignal,
  watch: TryWatch,
): AsyncGenerator<GeminiChunk> {
  const { apiUrl, key, model, body } = request;
  const url = `${apiUrl}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
  const init = { method: "POST", body: JSON.stringify(body), signal };
  const response = await send(url, key, init, () => {
    watch.onRefused();
  });
  watch.onAccepted();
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
        error instanceof ModelApiError &&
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
