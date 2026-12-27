// The Gemini API as the tests need it: it answers as told and remembers what it was asked. Used by
// the `gemini*` specs.
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { text } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";

import { afterEach, expect, vi } from "vitest";

import type { HistoryMessage } from "../agent/model.ts";
import { describeApiError } from "../model-api.ts";
import { startTestServer, until, type TestServer } from "../testing/harness.ts";
import { geminiModel } from "./gemini-model.ts";
import type { ModelSettings } from "./providers.ts";

export const KEY = "AIza-visitor-key-for-this-test-only";
/** The text of every error the fake API answers with. */
export const API_ERROR_TEXT = "api-error-text-for-this-test-only";
export const SETTINGS: ModelSettings = { model: "gemini-3.5-flash-lite", reasoning: "minimal" };
export const QUESTION: HistoryMessage = {
  role: "user",
  content: [{ type: "text", text: "Create a contact" }],
};

/** Quotas as Google names them in a refusal. */
export const DAY_QUOTA = { quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" };
export const MINUTE_QUOTA = { quotaId: "GenerateRequestsPerMinutePerProjectPerModel-FreeTier" };

/** The detail of an error that names the quotas that were reached. */
export function quotaFailure(violations: unknown): object {
  return { "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations };
}

interface ApiRequest {
  method: string | undefined;
  url: string;
  headers: IncomingHttpHeaders;
  body: Record<string, unknown>;
  /** True once the connection closed, whichever side closed it. */
  closed: boolean;
}

/** One answer: an error with its status and reason, or the pieces of a streamed reply. */
export type Answer =
  /** `afterMs`: how long the API is silent first. `bodyAfterMs`: how long the body takes then. */
  | {
      status: number;
      type: string;
      reason?: string;
      violations?: unknown;
      afterMs?: number;
      bodyAfterMs?: number;
    }
  /** `tail` is sent as it is, after the pieces. */
  | { chunks: object[]; staysOpen?: boolean; tail?: string; afterMs?: number }
  /** A whole body, as the Interactions API answers. */
  | { status: number; json: unknown }
  | { drops: true; afterMs?: number }
  | { silent: true }
  | { redirectTo: string };

let api: Server | undefined;
export let server: TestServer | undefined;

/** The Gemini API, as far as the server uses it. It gives the answers in order, the last one on. */
export async function givenApi(
  ...answers: Answer[]
): Promise<{ url: string; requests: ApiRequest[] }> {
  const requests: ApiRequest[] = [];
  api = createServer((request, response) => {
    void text(request).then(async (body) => {
      const answer = answers[Math.min(requests.length, answers.length - 1)];
      const seen: ApiRequest = {
        method: request.method,
        url: request.url ?? "",
        headers: request.headers,
        body: body === "" ? {} : (JSON.parse(body) as Record<string, unknown>),
        closed: false,
      };
      requests.push(seen);
      response.on("close", () => {
        seen.closed = true;
      });
      if (answer === undefined) {
        return;
      }
      if ("silent" in answer) {
        return;
      }
      if ("afterMs" in answer) {
        await sleep(answer.afterMs);
      }
      if ("redirectTo" in answer) {
        response.writeHead(307, { Location: answer.redirectTo }).end();
        return;
      }
      if ("drops" in answer) {
        response.destroy();
        return;
      }
      if ("json" in answer) {
        response.writeHead(answer.status, { "Content-Type": "application/json" });
        response.end(JSON.stringify(answer.json));
        return;
      }
      if ("status" in answer) {
        const { status, type, reason, violations } = answer;
        response.writeHead(status, { "Content-Type": "application/json" });
        if (answer.bodyAfterMs !== undefined) {
          response.flushHeaders();
          await sleep(answer.bodyAfterMs);
        }
        const details = [
          ...(reason === undefined ? [] : [{ reason }]),
          ...(violations === undefined ? [] : [quotaFailure(violations)]),
        ];
        const error = { code: status, message: API_ERROR_TEXT, status: type, details };
        response.end(JSON.stringify(status === 200 ? { models: [] } : { error }));
        return;
      }
      response.writeHead(200, { "Content-Type": "text/event-stream" });
      // Cut in the middle of events and characters, as a network may.
      const bytes = Buffer.from(
        answer.chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\r\n\r\n`).join("") +
          (answer.tail ?? ""),
      );
      for (let start = 0; start < bytes.length; start += 7) {
        response.write(bytes.subarray(start, start + 7));
      }
      if (answer.staysOpen !== true) {
        response.end();
      }
    });
  });
  await new Promise<void>((resolve) => {
    api?.listen(0, "127.0.0.1", resolve);
  });
  return { url: `http://127.0.0.1:${(api.address() as AddressInfo).port}`, requests };
}

export function piece(
  parts: object[],
  finishReason?: string,
  totalTokenCount = 10,
  thoughtsTokenCount?: number,
): object {
  return {
    candidates: [{ content: { role: "model", parts }, finishReason }],
    usageMetadata: { totalTokenCount, thoughtsTokenCount },
  };
}

/** The piece, with the tier the API says it handled the request on. */
export function servedOn(tier: unknown, chunk: object): object {
  const { usageMetadata } = chunk as { usageMetadata: object };
  return { ...chunk, usageMetadata: { ...usageMetadata, serviceTier: tier } };
}

/** A piece of a reply that says neither how many tokens it took nor that the reply ended. */
export const UNCOUNTED = { candidates: [{ content: { role: "model", parts: [{ text: "Who" }] } }] };

export function modelAt(url: string, settings: Partial<ModelSettings> = {}) {
  return geminiModel(KEY, { ...SETTINGS, ...settings }, url);
}

/** The turns of the nth request (from 1). */
export function turns(requests: ApiRequest[], number: number) {
  return requests[number - 1]?.body["contents"];
}

/** What a request counts for without a count of the API: four characters of it for one token. */
export function estimateOf(request: ApiRequest | undefined): number {
  return Math.ceil(JSON.stringify(request?.body).length / 4);
}

export function outcomeOf(reply: Promise<unknown>): Promise<unknown> {
  return reply.then(
    () => "replied",
    (error: unknown) => describeApiError(error),
  );
}

export const overloaded = { status: 503, type: "UNAVAILABLE" };
export const quotaSpent = { status: 429, type: "RESOURCE_EXHAUSTED" };

/** The server under test. It is closed after the test. */
export async function startServer(
  options: Parameters<typeof startTestServer>[0],
): Promise<TestServer> {
  server = await startTestServer(options);
  return server;
}

/** Starts a call, and returns its page and what the log says of its first model request. */
export async function firstRequest(url: string, interruptWhen?: () => boolean) {
  const started = await startServer({ model: modelAt(url) });
  const page = await started.connect();
  page.autoSpeak = true;
  page.send({ type: "start_call", key: KEY });
  await page.sentence(1);
  page.send({ type: "user_text", text: "Create a contact" });
  if (interruptWhen !== undefined) {
    await until(interruptWhen);
    page.send({ type: "user_text", text: "Are you there?" });
  }
  const logged = await vi.waitFor(
    () => {
      const line = started.logs.find(({ event }) => event === "model_request");
      expect(line).toBeDefined();
      return line?.fields;
    },
    { timeout: 10_000 },
  );
  return { page, logged };
}

/** Closes the API and the server after each test. Every spec calls it once. */
export function setUpApi(): void {
  afterEach(async () => {
    vi.unstubAllEnvs();
    await server?.close();
    server = undefined;
    // A spec may use the stand-in in some of its tests only.
    if (api !== undefined) {
      await new Promise((resolve) => {
        api?.close(resolve);
        api?.closeAllConnections();
      });
    }
    api = undefined;
  });
}
