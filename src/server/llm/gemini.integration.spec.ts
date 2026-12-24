import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { text } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";

import { afterEach, describe, expect, it, vi } from "vitest";

import type { HistoryMessage } from "../agent/model.ts";
import { SYSTEM_PROMPT } from "../agent/prompt.ts";
import { TOOL_DEFINITIONS, TOOL_NAMES } from "../agent/tools.ts";
import { CONTACT_FIELDS, HIGHLIGHT_TARGETS } from "../crm/types.ts";
import { describeApiError, type ApiErrorKind } from "../model-api.ts";
import { startTestServer, until, type TestServer } from "../testing/harness.ts";
import { geminiModel } from "./gemini-model.ts";
import { geminiKeyCheck, geminiTranscribe } from "./gemini.ts";
import type { ModelSettings } from "./providers.ts";

const KEY = "AIza-visitor-key-for-this-test-only";
/** The text of every error the fake API answers with. */
const API_ERROR_TEXT = "api-error-text-for-this-test-only";
const SETTINGS: ModelSettings = { model: "gemini-3.5-flash-lite", reasoning: "minimal" };
const QUESTION: HistoryMessage = {
  role: "user",
  content: [{ type: "text", text: "Create a contact" }],
};

interface ApiRequest {
  method: string | undefined;
  url: string;
  headers: IncomingHttpHeaders;
  body: Record<string, unknown>;
  /** True once the connection closed, whichever side closed it. */
  closed: boolean;
}

/** One answer: an error with its status and reason, or the pieces of a streamed reply. */
type Answer =
  /** `afterMs`: how long the API is silent first. `bodyAfterMs`: how long the body takes then. */
  | { status: number; type: string; reason?: string; afterMs?: number; bodyAfterMs?: number }
  /** `tail` is sent as it is, after the pieces. */
  | { chunks: object[]; staysOpen?: boolean; tail?: string; afterMs?: number }
  /** A whole body, as the Interactions API answers. */
  | { status: number; json: unknown }
  | { drops: true; afterMs?: number }
  | { silent: true }
  | { redirectTo: string };

let api: Server | undefined;
let server: TestServer | undefined;

/** The Gemini API, as far as the server uses it. It gives the answers in order, the last one on. */
async function givenApi(...answers: Answer[]): Promise<{ url: string; requests: ApiRequest[] }> {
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
        const { status, type, reason } = answer;
        response.writeHead(status, { "Content-Type": "application/json" });
        if (answer.bodyAfterMs !== undefined) {
          response.flushHeaders();
          await sleep(answer.bodyAfterMs);
        }
        const details = reason === undefined ? [] : [{ reason }];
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

function piece(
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
function servedOn(tier: unknown, chunk: object): object {
  const { usageMetadata } = chunk as { usageMetadata: object };
  return { ...chunk, usageMetadata: { ...usageMetadata, serviceTier: tier } };
}

/** A piece of a reply that says neither how many tokens it took nor that the reply ended. */
const UNCOUNTED = { candidates: [{ content: { role: "model", parts: [{ text: "Who" }] } }] };

function modelAt(url: string, settings: Partial<ModelSettings> = {}) {
  return geminiModel(KEY, { ...SETTINGS, ...settings }, url);
}

/** The turns of the nth request (from 1). */
function turns(requests: ApiRequest[], number: number) {
  return requests[number - 1]?.body["contents"];
}

/** What a request counts for without a count of the API: four characters of it for one token. */
function estimateOf(request: ApiRequest | undefined): number {
  return Math.ceil(JSON.stringify(request?.body).length / 4);
}

function outcomeOf(reply: Promise<unknown>): Promise<unknown> {
  return reply.then(
    () => "replied",
    (error: unknown) => describeApiError(error),
  );
}

afterEach(async () => {
  vi.unstubAllEnvs();
  await server?.close();
  server = undefined;
  await new Promise((resolve) => {
    api?.close(resolve);
    api?.closeAllConnections();
  });
  api = undefined;
});

describe("Given a server set up with a Gemini model", () => {
  describe("when the agent requests a reply", () => {
    it("then the API gets the instructions, the user's words and every tool, with the key in a header only", async () => {
      const { url, requests } = await givenApi({ chunks: [piece([{ text: "Hi" }], "STOP")] });

      await modelAt(url, { model: "another-model" }).request([QUESTION]).reply;

      expect(requests).toHaveLength(1);
      expect(requests[0]?.url).toBe("/models/another-model:streamGenerateContent?alt=sse");
      expect(requests[0]?.headers["x-goog-api-key"]).toBe(KEY);
      expect(requests[0]?.body).toMatchObject({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: "user", parts: [{ text: "Create a contact" }] }],
        generationConfig: { maxOutputTokens: 16_000, thinkingConfig: { thinkingLevel: "MINIMAL" } },
      });
      const tools = requests[0]?.body["tools"] as
        | { functionDeclarations: { name: string }[] }[]
        | undefined;
      expect(tools?.[0]?.functionDeclarations.map((tool) => tool.name)).toEqual(TOOL_NAMES);
    });
  });
});

describe("Given a model set to think more", () => {
  describe("when the agent requests a reply", () => {
    it("then the API gets that level", async () => {
      const { url, requests } = await givenApi({ chunks: [piece([{ text: "Hi" }], "STOP")] });

      await modelAt(url, { reasoning: "high" }).request([QUESTION]).reply;

      expect(requests[0]?.body).toMatchObject({
        generationConfig: { thinkingConfig: { thinkingLevel: "HIGH" } },
      });
    });
  });
});

describe("Given the tools as Gemini gets them", () => {
  describe("when the agent requests a reply", () => {
    it("then each keeps its fields, what is required and what may be chosen, in keywords the API documents", async () => {
      const { url, requests } = await givenApi({ chunks: [piece([{ text: "Hi" }], "STOP")] });

      await modelAt(url).request([QUESTION]).reply;

      const sent = requests[0]?.body["tools"] as
        | {
            functionDeclarations: {
              name: string;
              description: string;
              parametersJsonSchema: object;
            }[];
          }[]
        | undefined;
      const tools = sent?.[0]?.functionDeclarations ?? [];
      const schemaOf = (name: string) =>
        tools.find((tool) => tool.name === name)?.parametersJsonSchema;
      expect(schemaOf("fill_form")).toMatchObject({
        type: "object",
        required: ["say", "fields"],
        properties: {
          fields: {
            type: "object",
            properties: Object.fromEntries(
              CONTACT_FIELDS.map((field) => [field, { type: "string" }]),
            ),
          },
        },
      });
      expect(schemaOf("highlight")).toMatchObject({
        properties: { target: { type: "string", enum: [...HIGHLIGHT_TARGETS] } },
      });
      expect(schemaOf("open_contacts")).toMatchObject({ additionalProperties: false });
      expect(tools.map((tool) => tool.description)).toEqual(
        TOOL_DEFINITIONS.map((tool) => tool.description),
      );
      expect(JSON.stringify(tools)).not.toMatch(/"(pattern|format|const|minLength|maxLength)":/);
    });
  });
});

describe("Given a call whose agent runs on Gemini", () => {
  describe("when the user speaks after a tool ran, and again after a request failed", () => {
    it("then the CRM moved, the user heard the reply, and every request keeps the turns in order", async () => {
      const call = {
        functionCall: { id: "call-1", name: "open_contacts", args: { say: "Opening." } },
        thoughtSignature: "signature-1",
      };
      const { url, requests } = await givenApi(
        { chunks: [piece([call], "STOP")] },
        { chunks: [piece([{ text: "Who is the contact?" }], "STOP")] },
        { status: 429, type: "RESOURCE_EXHAUSTED" },
        { chunks: [piece([{ text: "Hello again." }], "STOP")] },
      );
      server = await startTestServer({ model: modelAt(url) });
      const page = await server.connect();
      page.autoSpeak = true;
      page.send({ type: "start_call", key: KEY });
      await page.sentence(1);

      page.send({ type: "user_text", text: "Create a contact" });
      expect((await page.sentence(2)).text).toBe("Opening.");
      expect((await page.sentence(3)).text).toBe("Who is the contact?");
      page.send({ type: "user_text", text: "Anna" });
      await page.sentence(4);
      page.send({ type: "user_text", text: "Are you there?" });
      expect((await page.sentence(5)).text).toBe("Hello again.");

      expect(server.crmCalls[0]?.driver.page).toBe("list");
      const last = turns(requests, 4) as { role: string; parts: Record<string, unknown>[] }[];
      expect(last.map((turn) => turn.role)).toEqual(["user", "model", "user", "model", "user"]);
      expect(last[1]?.parts).toEqual([call]);
      expect(last[2]?.parts[0]).toMatchObject({
        functionResponse: { id: "call-1", name: "open_contacts" },
      });
      expect(last[4]?.parts).toEqual(
        expect.arrayContaining([{ text: "Anna" }, { text: "Are you there?" }]),
      );
    });
  });
});

describe("Given a call on a Gemini API that keeps the user waiting", () => {
  const overloaded = { status: 503, type: "UNAVAILABLE" };

  /** Starts a call, and returns its page and what the log says of its first model request. */
  async function firstRequest(url: string, interruptWhen?: () => boolean) {
    const started = await startTestServer({ model: modelAt(url) });
    server = started;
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

  describe("when it was overloaded twice before it replied", () => {
    it("then the log holds the time, both new tries and the thinking", async () => {
      const answer = piece([{ text: "Hi" }], "STOP", 30, 12);
      const { url } = await givenApi(overloaded, overloaded, { chunks: [answer] });

      const { logged } = await firstRequest(url);

      expect(logged).toMatchObject({ outcome: "replied", retries: 2, thinkingTokens: 12 });
      // The two pauses, less what a timer may be early.
      expect(logged?.["ms"]).toBeGreaterThanOrEqual(1900);
    }, 15_000);
  });

  describe("when it stays overloaded", () => {
    it("then the log holds the time and the new tries of the request that failed", async () => {
      const { url } = await givenApi(overloaded);

      const { logged } = await firstRequest(url);

      expect(logged).toMatchObject({ outcome: "failed", retries: 3 });
      expect(logged?.["thinkingTokens"]).toBeUndefined();
      expect(logged?.["ms"]).toBeGreaterThanOrEqual(4900);
    }, 15_000);
  });

  describe("when it leaves the request without an answer", () => {
    it("then the same request goes out once more, and the user hears the reply to that one once", async () => {
      const { url, requests } = await givenApi(
        { silent: true },
        {
          chunks: [
            servedOn("standard", piece([{ text: "H" }])),
            piece([{ text: "i" }], "STOP", 30, 12),
          ],
        },
      );

      const { logged, page } = await firstRequest(url);
      await page.sentence(2);

      expect(logged).toMatchObject({
        outcome: "replied",
        retries: 0,
        copy: "answered",
        copyTier: "standard",
        thinkingTokens: 12,
      });
      expect(requests).toHaveLength(2);
      expect(requests[0]?.body).not.toHaveProperty("service_tier");
      expect(requests[1]?.body).toEqual({ ...requests[0]?.body, service_tier: "priority" });
      await vi.waitFor(() => {
        expect(requests[0]?.closed).toBe(true);
      });
      expect(page.said().filter(({ text: said }) => said === "Hi")).toHaveLength(1);
    }, 15_000);

    it("then the request that was given up counts as much as the reply", async () => {
      const { url } = await givenApi(
        { silent: true },
        { chunks: [piece([{ text: "Hi" }], "STOP", 30)] },
      );

      const reply = await modelAt(url).request([QUESTION]).reply;

      expect(reply.tokens).toBe(60);
    }, 15_000);

    it("then a tier that is not a short word is left out, and the reply is used all the same", async () => {
      const { url } = await givenApi(
        { silent: true },
        {
          chunks: [
            servedOn(7, piece([{ text: "H" }])),
            servedOn("no tier but a whole sentence", piece([{ text: "i" }], "STOP", 30)),
          ],
        },
      );
      // A short limit: a copy that failed would leave only the silent request to wait for.
      const request = geminiModel(KEY, SETTINGS, url, 3500).request([QUESTION]);

      const reply = await request.reply;

      expect(reply.content).toContainEqual({ type: "text", text: "Hi" });
      expect(reply.tokens).toBe(60);
      expect(request.effortSoFar()).toMatchObject({ copy: "answered" });
      expect(request.effortSoFar()).not.toHaveProperty("copyTier");
    }, 15_000);

    it("then both requests stop when the user speaks", async () => {
      const { url, requests } = await givenApi({ silent: true });

      const { logged } = await firstRequest(url, () => requests.length === 2);

      expect(logged).toMatchObject({ outcome: "stopped", copy: "sent" });
      await vi.waitFor(() => {
        expect(requests.slice(0, 2).map(({ closed }) => closed)).toEqual([true, true]);
      });
    }, 15_000);
  });

  describe("when a slow request is answered before its copy", () => {
    it("then its reply is used, the copy stops, and the log still names the copy's tier", async () => {
      const { url, requests } = await givenApi(
        { chunks: [servedOn("standard", piece([{ text: "Hi" }], "STOP"))], afterMs: 2600 },
        { chunks: [servedOn("priority", piece([{ text: "Who" }]))], staysOpen: true },
      );

      const { logged, page } = await firstRequest(url);

      expect((await page.sentence(2)).text).toBe("Hi");
      expect(logged).toMatchObject({ outcome: "replied", copy: "sent", copyTier: "priority" });
      expect(requests).toHaveLength(2);
      await vi.waitFor(() => {
        expect(requests[1]?.closed).toBe(true);
      });
    }, 15_000);
  });

  describe("when a slow request is refused after its copy went out, and is tried again", () => {
    it("then the new try asks for no priority", async () => {
      const { url, requests } = await givenApi(
        { ...overloaded, afterMs: 2300 },
        { silent: true },
        { chunks: [piece([{ text: "Hi" }], "STOP")] },
      );

      const reply = await modelAt(url).request([QUESTION]).reply;

      expect(reply.content).toContainEqual({ type: "text", text: "Hi" });
      expect(requests.map(({ body }) => body["service_tier"])).toEqual([
        undefined,
        "priority",
        undefined,
      ]);
      // It never answered at all.
      await vi.waitFor(() => {
        expect(requests[1]?.closed).toBe(true);
      });
    }, 15_000);
  });

  describe("when the copy of a slow request is refused", () => {
    it("then it is not tried again, and the reply to the first request counts alone", async () => {
      const { url, requests } = await givenApi(
        // Long enough for a new try of the copy to show.
        { chunks: [piece([{ text: "Hi" }], "STOP", 30)], afterMs: 3000 },
        overloaded,
      );

      const reply = await modelAt(url).request([QUESTION]).reply;

      expect(requests).toHaveLength(2);
      expect(reply.content).toContainEqual({ type: "text", text: "Hi" });
      expect(reply.tokens).toBe(30);
    }, 15_000);
  });

  describe("when the API refuses the copy of a slow request because of its tier", () => {
    it("then the user hears the reply to the first request, and no error", async () => {
      const { url, requests } = await givenApi(
        { chunks: [servedOn("standard", piece([{ text: "Hi" }], "STOP"))], afterMs: 2600 },
        { status: 400, type: "INVALID_ARGUMENT" },
      );

      const { logged, page } = await firstRequest(url);

      expect((await page.sentence(2)).text).toBe("Hi");
      expect(logged).toMatchObject({ outcome: "replied", copy: "sent" });
      // The tier the first request ran on is not the copy's.
      expect(logged).not.toHaveProperty("copyTier");
      expect(server?.logs.map(({ event }) => event)).not.toContain("model_error");
      expect(requests).toHaveLength(2);
      expect(requests[1]?.body["service_tier"]).toBe("priority");
    }, 15_000);
  });

  describe("when a slow request ends without a count before its copy is answered", () => {
    it("then the copy's reply is used, and the first request counts for the estimate", async () => {
      const { url, requests } = await givenApi(
        { chunks: [UNCOUNTED], afterMs: 2500 },
        // The first request ends before this.
        { chunks: [piece([{ text: "Hi" }], "STOP", 30)], afterMs: 1000 },
      );

      const reply = await modelAt(url).request([QUESTION]).reply;

      expect(requests).toHaveLength(2);
      expect(reply.content).toContainEqual({ type: "text", text: "Hi" });
      expect(reply.tokens).toBe(30 + estimateOf(requests[0]));
    }, 15_000);
  });

  describe("when the copy of a slow request ends without a reply that can be used", () => {
    it.each([
      ["cut at the token limit", piece([{ text: "H" }], "MAX_TOKENS", 5)],
      ["empty", piece([], "STOP", 5)],
      ["blank", piece([{ text: " \n" }], "STOP", 5)],
    ])(
      "then the reply to the first request is used (%s), and both are counted",
      async (_, unusable) => {
        const { url } = await givenApi(
          { chunks: [piece([{ text: "Hi" }], "STOP", 30)], afterMs: 2600 },
          { chunks: [unusable] },
        );

        const reply = await modelAt(url).request([QUESTION]).reply;

        expect(reply.stopReason).toBe("end_turn");
        expect(reply.content).toContainEqual({ type: "text", text: "Hi" });
        expect(reply.tokens).toBe(35);
      },
      15_000,
    );
  });

  describe("when neither a slow request nor its copy ends with a reply that can be used", () => {
    it("then the agent learns how the first one ended, and both are counted", async () => {
      const { url } = await givenApi(
        { chunks: [piece([{ text: "H" }], "MAX_TOKENS", 30)], afterMs: 2600 },
        { chunks: [piece([], "STOP", 5)] },
      );

      const reply = await modelAt(url).request([QUESTION]).reply;

      expect(reply.stopReason).toBe("max_tokens");
      expect(reply.tokens).toBe(35);
    }, 15_000);

    it("then a copy that ended without a count counts for the estimate", async () => {
      const { url, requests } = await givenApi(
        { chunks: [piece([{ text: "H" }], "MAX_TOKENS", 30)], afterMs: 2600 },
        { chunks: [UNCOUNTED] },
      );

      const reply = await modelAt(url).request([QUESTION]).reply;

      expect(requests).toHaveLength(2);
      expect(reply.stopReason).toBe("max_tokens");
      // The copy sends the same conversation. That it asks for priority is no text for the model.
      expect(reply.tokens).toBe(30 + estimateOf(requests[0]));
    }, 15_000);
  });

  describe("when a slow request and its copy both fail", () => {
    it("then the error of the first one is reported", async () => {
      const { url, requests } = await givenApi(
        { status: 429, type: "RESOURCE_EXHAUSTED", afterMs: 2500 },
        { status: 400, type: "INVALID_ARGUMENT" },
      );

      const outcome = await outcomeOf(modelAt(url).request([QUESTION]).reply);

      expect(requests).toHaveLength(2);
      expect(outcome).toMatchObject({ status: 429 });
    }, 15_000);
  });

  describe("when a slow request is refused after its copy went out, and the copy never answers", () => {
    it("then the time limit ends the wait, the refusal is what is reported, and the copy counts alone", async () => {
      const { url, requests } = await givenApi(
        { status: 429, type: "RESOURCE_EXHAUSTED", afterMs: 2500 },
        { silent: true },
      );
      const model = geminiModel(KEY, SETTINGS, url, 3500);

      const request = model.request([QUESTION]);
      const outcome = await outcomeOf(request.reply);

      expect(requests).toHaveLength(2);
      expect(outcome).toMatchObject({ status: 429 });
      // Both sent the model the same. The tier the copy also asks for is nothing the model reads.
      expect(request.tokensSoFar()).toBe(estimateOf(requests[0]));
    }, 15_000);
  });

  describe("when a slow request is refused after its copy went out, and the copy calls a tool", () => {
    it("then that call is the reply, and only the copy's tokens count", async () => {
      const args = { say: "Opening." };
      const { url, requests } = await givenApi(
        { status: 429, type: "RESOURCE_EXHAUSTED", afterMs: 2500 },
        {
          chunks: [
            piece([{ functionCall: { id: "call-1", name: "open_contacts", args } }], "STOP", 30),
          ],
          // The refusal comes first.
          afterMs: 1200,
        },
      );

      const reply = await modelAt(url).request([QUESTION]).reply;

      expect(requests).toHaveLength(2);
      expect(reply.stopReason).toBe("tool_use");
      expect(reply.content).toContainEqual({
        type: "tool_use",
        id: "call-1",
        name: "open_contacts",
        input: args,
      });
      expect(reply.tokens).toBe(30);
    }, 15_000);
  });

  describe("when the agent stops a slow request while its copy is open", () => {
    it("then the tokens both used so far are known, and those spent on thinking", async () => {
      const { url, requests } = await givenApi(
        // Begins well after the copy did.
        { chunks: [piece([{ text: "Who" }], undefined, 7, 3)], staysOpen: true, afterMs: 2600 },
        // Silent for a moment, to read what both count for before they report anything.
        { chunks: [piece([{ text: "Who" }], undefined, 12, 5)], staysOpen: true, afterMs: 300 },
      );
      const open = modelAt(url).request([QUESTION]);
      const outcome = outcomeOf(open.reply);
      await until(() => requests.length === 2);
      expect(open.tokensSoFar()).toBe(2 * estimateOf(requests[0]));
      await until(() => open.tokensSoFar() === 19);

      open.abort();

      expect(await outcome).not.toBe("replied");
      expect(open.tokensSoFar()).toBe(19);
      expect(open.effortSoFar().thinkingTokens).toBe(8);
      expect(open.effortSoFar()).not.toHaveProperty("copyTier");
    }, 15_000);

    it("then a reply that ended before that and cannot be used is not given to it", async () => {
      const { url, requests } = await givenApi(
        { chunks: [piece([{ text: "H" }], "MAX_TOKENS", 30)], afterMs: 2300 },
        { silent: true },
      );
      const open = modelAt(url).request([QUESTION]);
      const outcome = outcomeOf(open.reply);
      await until(
        () => open.effortSoFar().thinkingTokens !== undefined && requests[0]?.closed === true,
      );
      // The end of the reply has left the API; let the model read it.
      await sleep(50);

      open.abort();

      expect(await outcome).not.toBe("replied");
    }, 15_000);
  });

  describe.each<{ failure: string; answer: Answer }>([
    { failure: "refuses the request", answer: { ...overloaded, afterMs: 1700 } },
    { failure: "drops the connection", answer: { drops: true, afterMs: 1700 } },
  ])("when it $failure just before a copy is due", ({ answer }) => {
    it("then the request is tried again, and no copy is sent", async () => {
      const { url, requests } = await givenApi(
        answer,
        // Slow, so that a copy sent by mistake does not answer before the new try goes out.
        { chunks: [servedOn("standard", piece([{ text: "Hi" }], "STOP"))], afterMs: 800 },
      );

      const { logged } = await firstRequest(url);

      expect(logged).toMatchObject({ outcome: "replied", retries: 1 });
      expect(logged?.["copy"]).toBeUndefined();
      expect(logged).not.toHaveProperty("copyTier");
      expect(requests).toHaveLength(2);
    }, 15_000);
  });

  describe("when it refuses the request at once, but the body of the refusal takes long", () => {
    it("then no copy is sent, and the refusal is reported", async () => {
      const { url, requests } = await givenApi({
        status: 429,
        type: "RESOURCE_EXHAUSTED",
        bodyAfterMs: 2500,
      });

      const outcome = await outcomeOf(modelAt(url).request([QUESTION]).reply);

      expect(requests).toHaveLength(1);
      expect(outcome).toMatchObject({ status: 429, errorType: "RESOURCE_EXHAUSTED" });
    }, 15_000);
  });

  describe("when the model may think longer than the least", () => {
    it("then its silence brings no copy", async () => {
      const { url, requests } = await givenApi({
        chunks: [piece([{ text: "Hi" }], "STOP")],
        afterMs: 2500,
      });

      await modelAt(url, { reasoning: "low" }).request([QUESTION]).reply;

      expect(requests).toHaveLength(1);
      expect(requests[0]?.body).not.toHaveProperty("service_tier");
    }, 15_000);
  });

  describe("when a reply began but takes long to end", () => {
    it("then no copy is sent", async () => {
      const { url, requests } = await givenApi({
        chunks: [piece([{ text: "Hi" }])],
        staysOpen: true,
      });

      const open = modelAt(url).request([QUESTION]);
      const outcome = outcomeOf(open.reply);
      await sleep(2400);
      const sent = requests.length;
      open.abort();
      await outcome;

      expect(sent).toBe(1);
    }, 15_000);
  });

  describe("when the user speaks before it replied", () => {
    it("then the log holds the request that was stopped, with its new try", async () => {
      const { url, requests } = await givenApi(overloaded, { silent: true });

      const { logged } = await firstRequest(url, () => requests.length === 2);

      expect(logged).toMatchObject({ outcome: "stopped", retries: 1 });
      // One pause, less what a timer may be early.
      expect(logged?.["ms"]).toBeGreaterThanOrEqual(400);
      expect(logged?.["thinkingTokens"]).toBeUndefined();
    }, 15_000);
  });
});

describe("Given a reply that arrives in pieces", () => {
  describe("when it holds only words", () => {
    it("then the pieces join as they were, without the model's thoughts, and the last count of tokens holds", async () => {
      const { url } = await givenApi({
        chunks: [
          piece([{ text: "A plan", thought: true }], undefined, 10),
          piece([{ text: "Who is Zoë" }], undefined, 20),
          piece([{ text: " Kovač?" }], "STOP", 30),
        ],
      });

      const reply = await modelAt(url).request([QUESTION]).reply;

      expect(reply.stopReason).toBe("end_turn");
      expect(reply.content.filter((block) => block.type === "text")).toEqual([
        { type: "text", text: "Who is Zoë Kovač?" },
      ]);
      expect(reply.tokens).toBe(30);
    });
  });

  describe.each([
    {
      usage: "a count of thinking that grows",
      first: { usageMetadata: { totalTokenCount: 20, thoughtsTokenCount: 5 } },
      last: { usageMetadata: { totalTokenCount: 30, thoughtsTokenCount: 12 } },
      thinkingTokens: 12,
    },
    {
      usage: "a count of thinking at first only",
      first: { usageMetadata: { totalTokenCount: 20, thoughtsTokenCount: 12 } },
      last: { usageMetadata: { totalTokenCount: 30 } },
      thinkingTokens: 12,
    },
    // The API leaves the count out when the model did not think.
    {
      usage: "tokens and no thinking",
      first: { usageMetadata: { totalTokenCount: 20 } },
      last: { usageMetadata: { totalTokenCount: 30 } },
      thinkingTokens: 0,
    },
    {
      usage: "no usage at all",
      first: { usageMetadata: undefined },
      last: { usageMetadata: undefined },
      thinkingTokens: undefined,
    },
  ])("when they report $usage", ({ first, last, thinkingTokens }) => {
    it(`then the count of thinking known at the end is ${thinkingTokens}`, async () => {
      const { url } = await givenApi({
        chunks: [
          { ...piece([{ text: "Who is" }]), ...first },
          { ...piece([{ text: " it?" }], "STOP"), ...last },
        ],
      });
      const request = modelAt(url).request([QUESTION]);

      await request.reply;

      expect(request.effortSoFar?.().thinkingTokens).toBe(thinkingTokens);
    });
  });
});

describe("Given a reply that calls two tools", () => {
  const signed = {
    functionCall: { id: "call-1", name: "open_contacts", args: { say: "Opening." } },
    thoughtSignature: "signature-1",
  };
  // The API may sign an empty last part.
  const signedEnd = { text: "", thoughtSignature: "signature-2" };
  // The API may leave the id out.
  const second = { functionCall: { name: "list_accounts" } };

  describe("when the agent sends the results back", () => {
    it("then the reply returns unchanged, signature included, and each result names its tool", async () => {
      const { url, requests } = await givenApi({
        chunks: [piece([signed]), piece([second]), piece([{ text: "" }, signedEnd], "STOP")],
      });
      const model = modelAt(url);

      const reply = await model.request([QUESTION]).reply;
      const uses = reply.content.filter((block) => block.type === "tool_use");
      await model.request([
        QUESTION,
        { role: "assistant", content: reply.content },
        {
          role: "user",
          content: [
            { type: "tool_result", tool_use_id: uses[0]?.["id"], content: "Opened." },
            { type: "tool_result", tool_use_id: uses[1]?.["id"], content: "Lost.", is_error: true },
          ],
        },
        // The user spoke before the agent replied: two user messages in a row.
        { role: "user", content: [{ type: "text", text: "Go on" }] },
      ]).reply;

      expect(reply.stopReason).toBe("tool_use");
      expect(uses.map((use) => [use["name"], use["input"]])).toEqual([
        ["open_contacts", { say: "Opening." }],
        ["list_accounts", {}],
      ]);
      expect(turns(requests, 2)).toEqual([
        { role: "user", parts: [{ text: "Create a contact" }] },
        { role: "model", parts: [signed, second, signedEnd] },
        {
          role: "user",
          parts: [
            {
              functionResponse: {
                id: "call-1",
                name: "open_contacts",
                response: { output: "Opened." },
              },
            },
            { functionResponse: { name: "list_accounts", response: { error: "Lost." } } },
            { text: "Go on" },
          ],
        },
      ]);
    });
  });

  describe("when the reply was cut at the token limit", () => {
    it("then it does not count as a call of a tool", async () => {
      const { url } = await givenApi({ chunks: [piece([signed], "MAX_TOKENS")] });

      const reply = await modelAt(url).request([QUESTION]).reply;

      expect(reply.stopReason).toBe("max_tokens");
    });
  });
});

describe("Given an API that blocks the conversation", () => {
  describe("when the agent requests a reply", () => {
    it("then the reply ends with that reason and holds no words", async () => {
      const { url } = await givenApi({ chunks: [{ promptFeedback: { blockReason: "SAFETY" } }] });

      const reply = await modelAt(url).request([QUESTION]).reply;

      expect(reply.stopReason).toBe("safety");
      expect(reply.content.some((block) => block.type === "text")).toBe(false);
    });
  });
});

describe("Given a reply that does not end", () => {
  const started = piece([{ text: "Who" }], undefined, 12);

  describe("when the agent stops it", () => {
    it("then it fails, the connection closes, and the tokens and the thinking so far are known", async () => {
      const thought = {
        ...started,
        usageMetadata: { totalTokenCount: 12, thoughtsTokenCount: 5 },
      };
      const { url, requests } = await givenApi({ chunks: [thought], staysOpen: true });
      const open = modelAt(url).request([QUESTION]);
      const outcome = outcomeOf(open.reply);
      // Until the API reports a count, the request counts for an estimate.
      await until(() => open.tokensSoFar() === 12);

      open.abort();

      expect(await outcome).not.toBe("replied");
      await until(() => requests[0]?.closed === true);
      expect(open.tokensSoFar()).toBe(12);
      expect(open.effortSoFar?.().thinkingTokens).toBe(5);
    });
  });

  describe("when the API closes the stream early, and the agent then asks again", () => {
    it("then the failed request still knows the tokens it used, and the next one starts from an estimate of its own", async () => {
      const { url, requests } = await givenApi({ chunks: [started] });
      const model = modelAt(url);

      const failed = model.request([QUESTION]);
      await expect(failed.reply).rejects.toThrow();
      const next = model.request([QUESTION]);
      // Read before the next reply: it reports 12 too, and would hide a count both share.
      const tokens = { failed: failed.tokensSoFar(), next: next.tokensSoFar() };
      await expect(next.reply).rejects.toThrow();

      expect(tokens).toEqual({ failed: 12, next: estimateOf(requests[1]) });
    });
  });

  describe("when the API closes the stream before it reported a count", () => {
    it("then the failed request counts for the estimate", async () => {
      const { url, requests } = await givenApi({ chunks: [UNCOUNTED] });
      const request = modelAt(url).request([QUESTION]);

      await expect(request.reply).rejects.toThrow();

      expect(request.tokensSoFar()).toBe(estimateOf(requests[0]));
    });
  });

  describe("when its last event lacks the blank line after it", () => {
    it("then the reply is whole all the same", async () => {
      const tail = `data: ${JSON.stringify(piece([{ text: " is it?" }], "STOP"))}`;
      const { url } = await givenApi({ chunks: [started], tail });

      const reply = await modelAt(url).request([QUESTION]).reply;

      expect(reply.content).toContainEqual({ type: "text", text: "Who is it?" });
    });
  });

  describe("when the API ends it with an error outside an event", () => {
    it("then the reply fails with that error's kind", async () => {
      const tail = JSON.stringify({ error: { code: 503, status: "UNAVAILABLE" } });
      const { url } = await givenApi({ chunks: [started], tail });

      const outcome = await outcomeOf(modelAt(url).request([QUESTION]).reply);

      expect(outcome).toEqual({ errorType: "UNAVAILABLE", status: 503 });
    });
  });

  describe("when the API reports an error in the stream", () => {
    it("then the reply fails with that error's kind", async () => {
      const error = { code: 503, status: "UNAVAILABLE", message: API_ERROR_TEXT };
      const { url } = await givenApi({ chunks: [started, { error }] });

      const outcome = await outcomeOf(modelAt(url).request([QUESTION]).reply);

      expect(outcome).toEqual({ errorType: "UNAVAILABLE", status: 503 });
    });
  });

  describe("when the API reports in the stream that the key's quota is spent", () => {
    it("then the agent learns that it means the quota", async () => {
      const error = { code: 429, status: "RESOURCE_EXHAUSTED" };
      const { url } = await givenApi({ chunks: [started, { error }] });

      await expect(modelAt(url).request([QUESTION]).reply).rejects.toMatchObject({ kind: "quota" });
    });
  });

  describe("when it breaks off after its first piece, and a new try would get a whole reply", () => {
    it.each([
      {
        cause: "the API reports that it is overloaded",
        chunks: [started, { error: { code: 503, status: "UNAVAILABLE" } }],
      },
      { cause: "the API closes the stream early", chunks: [started] },
    ])("then it fails and is not asked for again: $cause", async ({ chunks }) => {
      const { url, requests } = await givenApi(
        { chunks },
        { chunks: [piece([{ text: "Hi" }], "STOP")] },
      );

      const outcome = await outcomeOf(modelAt(url).request([QUESTION]).reply);

      expect(outcome).not.toBe("replied");
      expect(requests).toHaveLength(1);
    });
  });
});

describe("Given an API that refuses a request", () => {
  describe.each([408, 500, 502, 503, 504])("when it answers %d once", (status) => {
    it("then the second try gets the reply", async () => {
      const { url, requests } = await givenApi(
        { status, type: "UNAVAILABLE" },
        { chunks: [piece([{ text: "Hi" }], "STOP")] },
      );

      const reply = await modelAt(url).request([QUESTION]).reply;

      expect(reply.stopReason).toBe("end_turn");
      expect(requests).toHaveLength(2);
    });
  });

  describe("when it stays overloaded for three tries", () => {
    it("then the fourth gets the reply", async () => {
      const overloaded = { status: 503, type: "UNAVAILABLE" };
      const { url, requests } = await givenApi(overloaded, overloaded, overloaded, {
        chunks: [piece([{ text: "Hi" }], "STOP")],
      });

      const reply = await modelAt(url).request([QUESTION]).reply;

      expect(reply.stopReason).toBe("end_turn");
      expect(requests).toHaveLength(4);
      expect(requests.map(({ body }) => body["service_tier"])).toEqual([
        undefined,
        undefined,
        undefined,
        undefined,
      ]);
    }, 15_000);
  });

  describe("when the connection drops before an answer", () => {
    it("then the second try gets the reply", async () => {
      const { url, requests } = await givenApi(
        { drops: true },
        { chunks: [piece([{ text: "Hi" }], "STOP")] },
      );

      const reply = await modelAt(url).request([QUESTION]).reply;

      expect(reply.stopReason).toBe("end_turn");
      expect(requests).toHaveLength(2);
    });
  });

  describe("when the connection drops after an overload, and drops again", () => {
    it("then one more try follows the first drop, none the second, and none of them counts", async () => {
      const { url, requests } = await givenApi(
        { status: 503, type: "UNAVAILABLE" },
        { drops: true },
        { drops: true },
        { chunks: [piece([{ text: "Hi" }], "STOP")] },
      );

      const request = modelAt(url).request([QUESTION]);

      await expect(request.reply).rejects.toThrow();

      expect(requests).toHaveLength(3);
      expect(request.tokensSoFar()).toBe(0);
    }, 15_000);
  });

  describe("when the key's quota is spent", () => {
    it("then it is not asked again, and the error holds none of the API's text", async () => {
      const { url, requests } = await givenApi({ status: 429, type: "RESOURCE_EXHAUSTED" });
      const { reply } = modelAt(url).request([QUESTION]);

      expect(await outcomeOf(reply)).toEqual({ errorType: "RESOURCE_EXHAUSTED", status: 429 });
      expect(await reply.catch(String)).not.toContain(API_ERROR_TEXT);
      expect(requests).toHaveLength(1);
    });
  });

  describe.each<{ status: number; type: string; reason?: string; kind: ApiErrorKind }>([
    { status: 400, type: "INVALID_ARGUMENT", kind: "malformed" },
    // The narrower reason of an INVALID_ARGUMENT: a key revoked during the call.
    { status: 400, type: "INVALID_ARGUMENT", reason: "API_KEY_INVALID", kind: "key" },
    { status: 400, type: "FAILED_PRECONDITION", kind: "key" },
    { status: 401, type: "UNAUTHENTICATED", kind: "key" },
    { status: 402, type: "PAYMENT_REQUIRED", kind: "key" },
    { status: 403, type: "PERMISSION_DENIED", kind: "key" },
    { status: 429, type: "RESOURCE_EXHAUSTED", kind: "quota" },
    { status: 404, type: "NOT_FOUND", kind: "unavailable" },
    { status: 501, type: "UNIMPLEMENTED", kind: "unavailable" },
  ])("when it answers $status $type $reason", ({ kind, ...refusal }) => {
    it(`then the agent learns that it means "${kind}", and the request counts for nothing`, async () => {
      const { url } = await givenApi(refusal);
      const request = modelAt(url).request([QUESTION]);

      await expect(request.reply).rejects.toMatchObject({ kind });

      expect(request.tokensSoFar()).toBe(0);
    });
  });

  describe("when the agent stops the new try after an overload before the API answers it", () => {
    it("then the refusal counts for nothing, and the stopped try for the estimate", async () => {
      const { url, requests } = await givenApi(
        { status: 503, type: "UNAVAILABLE" },
        { silent: true },
      );
      const open = modelAt(url).request([QUESTION]);
      const outcome = outcomeOf(open.reply);
      await until(() => open.tokensSoFar() === 0);
      await until(() => requests.length === 2);

      open.abort();

      expect(await outcome).not.toBe("replied");
      expect(open.tokensSoFar()).toBe(estimateOf(requests[1]));
    });
  });

  describe("when the agent stops a refused request before the body of the refusal is there", () => {
    it("then it counts for nothing", async () => {
      // The body takes longer than `until` waits: its end must not be what sets the count.
      const { url } = await givenApi({
        status: 429,
        type: "RESOURCE_EXHAUSTED",
        bodyAfterMs: 5000,
      });
      const open = modelAt(url).request([QUESTION]);
      const outcome = outcomeOf(open.reply);
      await until(() => open.tokensSoFar() === 0);

      open.abort();

      expect(await outcome).not.toBe("replied");
      expect(open.tokensSoFar()).toBe(0);
    });
  });
});

describe("Given a visitor's Gemini key", () => {
  describe.each<{ title: string; answer: Answer; result: string; logged: number }>([
    {
      title: "the API accepts it",
      answer: { status: 200, type: "OK" },
      result: "ok",
      logged: 0,
    },
    {
      title: "the API does not know it",
      answer: { status: 400, type: "INVALID_ARGUMENT", reason: "API_KEY_INVALID" },
      result: "rejected",
      logged: 0,
    },
    {
      title: "the API does not authenticate it",
      answer: { status: 401, type: "UNAUTHENTICATED" },
      result: "rejected",
      logged: 0,
    },
    {
      title: "the API does not let it in",
      answer: { status: 403, type: "PERMISSION_DENIED" },
      result: "rejected",
      logged: 0,
    },
    {
      title: "the API refuses the request for another reason",
      answer: { status: 400, type: "FAILED_PRECONDITION" },
      result: "unreachable",
      logged: 1,
    },
    {
      title: "the API fails",
      answer: { status: 500, type: "INTERNAL" },
      result: "unreachable",
      logged: 1,
    },
  ])("when it is checked and $title", ({ answer, result, logged }) => {
    it(`then the answer is "${result}", after one free request, and no log holds the key`, async () => {
      const { url, requests } = await givenApi(answer);
      const logs: object[] = [];
      const check = geminiKeyCheck((event, fields) => {
        logs.push({ event, fields });
      }, url);

      expect(await check(KEY, AbortSignal.any([]))).toBe(result);

      expect(requests.map(({ method, url: path }) => `${method} ${path}`)).toEqual([
        "GET /models?pageSize=1",
      ]);
      expect(logs).toHaveLength(logged);
      expect(JSON.stringify(logs)).not.toContain(KEY);
      expect(JSON.stringify(logs)).not.toContain(API_ERROR_TEXT);
    });
  });
});

describe("Given an API address that sends requests on to another host", () => {
  describe("when a key is checked and a reply is requested", () => {
    it("then both fail, and the other host never hears of the key", async () => {
      let heard = 0;
      const other = createServer((_request, response) => {
        heard += 1;
        response.end("{}");
      });
      await new Promise<void>((resolve) => {
        other.listen(0, "127.0.0.1", resolve);
      });
      const { url } = await givenApi({
        redirectTo: `http://127.0.0.1:${(other.address() as AddressInfo).port}/`,
      });

      const checked = await geminiKeyCheck(() => undefined, url)(KEY, AbortSignal.any([]));
      const requested = await outcomeOf(modelAt(url).request([QUESTION]).reply);
      await new Promise((resolve) => {
        other.close(resolve);
      });

      expect(checked).toBe("unreachable");
      expect(requested).not.toBe("replied");
      expect(heard).toBe(0);
    });
  });
});

describe("Given an API that never answers", () => {
  describe("when the page leaves during the key check", () => {
    it("then the check ends, its connection closes, and nothing is logged", async () => {
      const { url, requests } = await givenApi({ silent: true });
      const events: string[] = [];
      const leaving = new AbortController();
      const result = geminiKeyCheck((event) => events.push(event), url)(KEY, leaving.signal);
      await until(() => requests.length === 1);

      leaving.abort();

      expect(await result).toBe("unreachable");
      await until(() => requests[0]?.closed === true);
      expect(events).toEqual([]);
    });
  });

  describe("when the time for a key check or a reply runs out", () => {
    it("then neither waits any longer, and the reply's request counts for the estimate", async () => {
      const { url, requests } = await givenApi({ silent: true });

      const check = geminiKeyCheck(() => undefined, url, 50);
      // Longer, so that the request surely reaches the API within it.
      const request = geminiModel(KEY, SETTINGS, url, 500).request([QUESTION]);
      const reply = outcomeOf(request.reply);

      expect(await check(KEY, AbortSignal.any([]))).toBe("unreachable");
      expect(await reply).toEqual({ errorType: "TimeoutError", status: 0 });
      const sent = requests.find(({ method }) => method === "POST");
      expect(request.tokensSoFar()).toBe(estimateOf(sent));
    });
  });

  describe.each([
    { payer: "the server's key", key: undefined, spent: true },
    { payer: "a visitor's key", key: KEY, spent: false },
  ])("when the user speaks before the reply, in a call on $payer", ({ key, spent }) => {
    it(`then the estimate ${spent ? "counts" : "does not count"} against the day's budget`, async () => {
      const { url, requests } = await givenApi({ silent: true });
      const started = await startTestServer({
        model: modelAt(url),
        environment: { DAILY_TOKEN_BUDGET: "100" },
      });
      server = started;
      const page = await started.connect();
      page.autoSpeak = true;
      page.send({ type: "start_call", key });
      await page.sentence(1);
      page.send({ type: "user_text", text: "Create a contact" });
      await until(() => requests.length === 1);

      page.send({ type: "user_text", text: "Are you there?" });

      // Written after the request was counted.
      await until(() =>
        started.logs.some(
          ({ event, fields }) => event === "model_request" && fields["outcome"] === "stopped",
        ),
      );
      expect(started.budget.spent()).toBe(spent);
    });
  });
});

describe("Given an utterance of a visitor with a Gemini key", () => {
  const PCM = Buffer.from([1, 0, 2, 0, 3, 0]);

  function transcribeAt(
    url: string,
    onTokens: (tokens: number) => void = () => undefined,
    signal = AbortSignal.any([]),
  ): Promise<string> {
    return geminiTranscribe("gemini-transcribe-1", url)(KEY, PCM, signal, onTokens);
  }

  describe("when it is written down", () => {
    it("then the API gets it as a WAV file, with the key in a header, and is asked not to store it", async () => {
      const { url, requests } = await givenApi({
        status: 200,
        json: {
          status: "completed",
          steps: [
            { type: "user_input", content: [{ type: "audio" }] },
            {
              type: "model_output",
              content: [
                { type: "text", text: "Anna Testenko." },
                { type: "text", text: "Save it." },
              ],
            },
          ],
        },
      });

      expect(await transcribeAt(url)).toBe("Anna Testenko. Save it.");

      const [request] = requests;
      expect(request).toMatchObject({
        method: "POST",
        url: "/interactions",
        body: {
          model: "gemini-transcribe-1",
          store: false,
          generation_config: { transcription_config: { language_codes: ["en-US"] } },
        },
      });
      expect(request?.headers["x-goog-api-key"]).toBe(KEY);
      const [input] = (request?.body["input"] ?? []) as { mime_type: string; data: string }[];
      const file = Buffer.from(input?.data ?? "", "base64");
      expect(input?.mime_type).toBe("audio/wav");
      expect(file.toString("latin1", 0, 4)).toBe("RIFF");
      // Uncompressed samples of 16 bits, one channel, 16,000 a second.
      expect(file.readUInt16LE(20)).toBe(1);
      expect(file.readUInt16LE(22)).toBe(1);
      expect(file.readUInt32LE(24)).toBe(16_000);
      expect(file.readUInt32LE(28)).toBe(32_000);
      expect(file.readUInt16LE(32)).toBe(2);
      expect(file.readUInt16LE(34)).toBe(16);
      expect(file.readUInt32LE(40)).toBe(PCM.length);
      expect(file.subarray(44)).toEqual(PCM);
    });
  });

  describe("when the answer says what it used", () => {
    it("then the caller hears the total", async () => {
      const { url } = await givenApi({
        status: 200,
        json: { steps: [], usage: { total_input_tokens: 30, total_tokens: 41 } },
      });
      const used: number[] = [];

      await transcribeAt(url, (tokens) => used.push(tokens));

      expect(used).toEqual([41]);
    });

    it.each([null, { total_tokens: null }, {}])("then %j costs the user no text", async (usage) => {
      const steps = [{ type: "model_output", content: [{ type: "text", text: "Anna." }] }];
      const { url } = await givenApi({ status: 200, json: { steps, usage } });
      const used: number[] = [];

      expect(await transcribeAt(url, (tokens) => used.push(tokens))).toBe("Anna.");
      expect(used).toEqual([]);
    });
  });

  describe("when the API refuses it", () => {
    it("then it is asked once, and the error names the kind and holds none of the API's text", async () => {
      const error = { code: 429, status: "RESOURCE_EXHAUSTED", message: API_ERROR_TEXT };
      const { url, requests } = await givenApi({ status: 429, json: [{ error }] });

      const outcome = await transcribeAt(url).catch((failure: unknown) => failure);

      expect(describeApiError(outcome)).toEqual({ errorType: "RESOURCE_EXHAUSTED", status: 429 });
      expect(String(outcome)).not.toContain(API_ERROR_TEXT);
      expect(requests).toHaveLength(1);
    });
  });

  describe("when the request is cancelled before the API answers", () => {
    it("then it fails and its connection closes", async () => {
      const { url, requests } = await givenApi({ silent: true });
      const cancelling = new AbortController();
      const outcome = outcomeOf(transcribeAt(url, undefined, cancelling.signal));
      await until(() => requests.length === 1);

      cancelling.abort();

      await until(() => requests[0]?.closed === true);
      expect(await outcome).toEqual({ errorType: "AbortError", status: 0 });
    });
  });
});
