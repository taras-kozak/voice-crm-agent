// The one place that talks to the Gemini API over HTTP. It is used only on a key the visitor
// brought: the server has no Gemini credential of its own, and the key is passed to each
// request and kept nowhere here.
//
// Plain `fetch` instead of Google's SDK: the server needs one streaming request and one key
// check, and the SDK brings 38 packages for them.
import { setTimeout as sleep } from "node:timers/promises";

import { z } from "zod";

import type { Logger } from "./log.ts";
import { CHECK_TIMEOUT_MS, describeApiError, GeminiApiError, type CheckKey } from "./model-api.ts";

export const GEMINI_API = "https://generativelanguage.googleapis.com/v1beta";

const RETRY_PAUSE_MS = 500;
/** Answers that a second try may change. Not 429: a spent quota does not come back in a moment. */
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
  usageMetadata: z.object({ totalTokenCount: z.number().optional() }).optional(),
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

async function send(url: string, key: string, init: RequestInit): Promise<Response> {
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
  const body: unknown = await response.json().catch(() => undefined);
  throw errorIn(body, response.status) ?? new GeminiApiError(response.status, "unknown");
}

/** One more try when the API is overloaded or the connection failed before any answer. */
async function sendTwice(url: string, key: string, init: RequestInit, signal: AbortSignal) {
  try {
    return await send(url, key, { ...init, signal });
  } catch (error) {
    const passing = error instanceof GeminiApiError ? RETRIED.has(error.status) : !signal.aborted;
    if (!passing) {
      throw error;
    }
    await sleep(RETRY_PAUSE_MS, undefined, { signal });
    return send(url, key, { ...init, signal });
  }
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
): AsyncGenerator<GeminiChunk> {
  const { apiUrl, key, model, body } = request;
  const response = await sendTwice(
    `${apiUrl}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
    key,
    { method: "POST", body: JSON.stringify(body) },
    signal,
  );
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
        log("visitor_key_unchecked", describeApiError(error));
      }
      return "unreachable";
    }
  };
}
