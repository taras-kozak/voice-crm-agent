import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { describe, expect, it } from "vitest";

import { SYSTEM_PROMPT } from "../agent/prompt.ts";
import { TOOL_DEFINITIONS, TOOL_NAMES } from "../agent/tools.ts";
import { CONTACT_FIELDS, HIGHLIGHT_TARGETS } from "../crm/types.ts";
import { describeApiError, type ApiErrorKind } from "../model-api.ts";
import { until } from "../testing/harness.ts";
import {
  API_ERROR_TEXT,
  type Answer,
  DAY_QUOTA,
  estimateOf,
  givenApi,
  KEY,
  MINUTE_QUOTA,
  modelAt,
  outcomeOf,
  piece,
  QUESTION,
  quotaFailure,
  quotaSpent,
  SETTINGS,
  setUpApi,
  startServer,
  turns,
  UNCOUNTED,
} from "./gemini-api-stand-in.ts";
import { geminiModel } from "./gemini-model.ts";
import { geminiKeyCheck, geminiTranscribe } from "./gemini.ts";

setUpApi();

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
      const server = await startServer({ model: modelAt(url) });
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
  describe("when the key's quota is spent", () => {
    it("then it is not asked again, and the error holds none of the API's text", async () => {
      const { url, requests } = await givenApi({ status: 429, type: "RESOURCE_EXHAUSTED" });
      const { reply } = modelAt(url).request([QUESTION]);

      expect(await outcomeOf(reply)).toEqual({ errorType: "RESOURCE_EXHAUSTED", status: 429 });
      expect(await reply.catch(String)).not.toContain(API_ERROR_TEXT);
      expect(requests).toHaveLength(1);
    });
  });

  describe("when it says that a quota of the day is used up", () => {
    const spent = { errorType: "RESOURCE_EXHAUSTED", status: 429, spentForTheDay: true };

    it.each([
      { named: "alone", violations: [DAY_QUOTA] },
      { named: "beside one of a minute", violations: [MINUTE_QUOTA, DAY_QUOTA] },
    ])("then the error says so, after one request: $named", async ({ violations }) => {
      const { url, requests } = await givenApi({ ...quotaSpent, violations });

      expect(await outcomeOf(modelAt(url).request([QUESTION]).reply)).toEqual(spent);
      expect(requests).toHaveLength(1);
    });

    it("then an error inside a stream the API had accepted says so too", async () => {
      const started = piece([{ text: "Who" }]);
      const error = {
        code: 429,
        status: "RESOURCE_EXHAUSTED",
        // Google sends other details along, in no promised order.
        details: [{ "@type": "type.googleapis.com/google.rpc.Help" }, quotaFailure([DAY_QUOTA])],
      };
      const { url } = await givenApi({ chunks: [started, { error }] });

      expect(await outcomeOf(modelAt(url).request([QUESTION]).reply)).toEqual(spent);
    });
  });

  describe("when nothing says that a quota of the day is used up", () => {
    it.each<{ refusal: string; violations?: unknown; status?: number }>([
      { refusal: "a quota of a minute", violations: [MINUTE_QUOTA] },
      { refusal: "no quota named" },
      { refusal: "a quota without a name", violations: [{}] },
      { refusal: "another status with a day's quota", violations: [DAY_QUOTA], status: 403 },
      { refusal: "a text where the quotas belong", violations: "PerDay" },
      { refusal: "a list of texts", violations: [DAY_QUOTA.quotaId] },
      { refusal: "a number as the name of a quota", violations: [{ quotaId: 1 }] },
    ])(
      "then the error holds its type and status only: $refusal",
      async ({ violations, status = 429 }) => {
        const { url } = await givenApi({ ...quotaSpent, status, violations });

        const outcome = await outcomeOf(modelAt(url).request([QUESTION]).reply);

        expect(outcome).toEqual({ errorType: "RESOURCE_EXHAUSTED", status });
      },
    );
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
      const started = await startServer({
        model: modelAt(url),
        environment: { DAILY_TOKEN_BUDGET: "100" },
      });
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
