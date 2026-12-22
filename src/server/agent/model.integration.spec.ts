import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { text } from "node:stream/consumers";

import { afterEach, describe, expect, it, vi } from "vitest";

import { claudeClient } from "../claude.ts";
import { loadConfig } from "../config.ts";
import { until } from "../testing/harness.ts";
import { claudeModel, type HistoryMessage } from "./model.ts";
import { SYSTEM_PROMPT } from "./prompt.ts";
import { TOOL_DEFINITIONS } from "./tools.ts";

const SERVER_KEY = "made-up-server-key";
const SERVER_TOKEN = "made-up-server-token";
const VISITOR_KEY = "made-up-visitor-key";

const HISTORY: HistoryMessage[] = [
  { role: "user", content: [{ type: "text", text: "Create a contact" }] },
];
/** The usage a stream opens with: 1,231 tokens in all. */
const FIRST_USAGE = {
  input_tokens: 1000,
  cache_creation_input_tokens: 200,
  cache_read_input_tokens: 30,
  output_tokens: 1,
};

type StreamEvent = Record<string, unknown> & { type: string };

interface ApiRequest {
  headers: IncomingHttpHeaders;
  body: Record<string, unknown>;
  /** True once the connection closed, whichever side closed it. */
  closed: boolean;
}

let api: Server | undefined;

/**
 * The Claude Messages API, as far as one streaming request uses it: it answers each request
 * with these events. A stream without a `message_stop` stays open, unless the API cuts it off.
 */
async function givenApi(
  events: StreamEvent[],
  { cutsOff = false }: { cutsOff?: boolean } = {},
): Promise<ApiRequest[]> {
  const requests: ApiRequest[] = [];
  api = createServer((request, response) => {
    void text(request).then((body) => {
      const seen: ApiRequest = {
        headers: request.headers,
        body: JSON.parse(body) as Record<string, unknown>,
        closed: false,
      };
      requests.push(seen);
      response.on("close", () => {
        seen.closed = true;
      });
      response.writeHead(200, { "Content-Type": "text/event-stream" });
      for (const event of events) {
        response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      }
      if (cutsOff || events.at(-1)?.type === "message_stop") {
        response.end();
      }
    });
  });
  await new Promise<void>((resolve) => {
    api?.listen(0, "127.0.0.1", resolve);
  });
  const { port } = api.address() as AddressInfo;
  vi.stubEnv("ANTHROPIC_BASE_URL", `http://127.0.0.1:${port}`);
  return requests;
}

function started(): StreamEvent {
  return {
    type: "message_start",
    message: {
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: "test-model",
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: FIRST_USAGE,
    },
  };
}

function ended(stopReason: string, usage: Record<string, unknown>): StreamEvent[] {
  return [
    { type: "message_delta", delta: { stop_reason: stopReason, stop_sequence: null }, usage },
    { type: "message_stop" },
  ];
}

/** One content block, its deltas in order. */
function block(index: number, opening: StreamEvent, ...deltas: StreamEvent[]): StreamEvent[] {
  return [
    { type: "content_block_start", index, content_block: opening },
    ...deltas.map((delta) => ({ type: "content_block_delta", index, delta })),
    { type: "content_block_stop", index },
  ];
}

/** Sends the history to the fake API on this visitor's key, or on the server's without one. */
function request(visitorKey: string | undefined, environment: Record<string, string> = {}) {
  return claudeModel(claudeClient(visitorKey), loadConfig(environment)).request(HISTORY);
}

afterEach(async () => {
  vi.unstubAllEnvs();
  await new Promise((resolve) => {
    api?.close(resolve);
    api?.closeAllConnections();
  });
  api = undefined;
});

describe("Given a server set up with its own model, effort and token limit", () => {
  describe("when the agent requests a reply", () => {
    it("then the API gets one streaming request with them, the instructions, the history and every tool, cached and with a fallback model", async () => {
      const requests = await givenApi([started(), ...ended("end_turn", { output_tokens: 1 })]);

      await request(VISITOR_KEY, {
        CLAUDE_MODEL: "another-model",
        CLAUDE_EFFORT: "high",
        CLAUDE_MAX_TOKENS: "2048",
      }).reply;

      expect(requests).toHaveLength(1);
      expect(requests[0]?.body).toMatchObject({
        stream: true,
        model: "another-model",
        max_tokens: 2048,
        system: SYSTEM_PROMPT,
        thinking: { type: "adaptive" },
        output_config: { effort: "high" },
        cache_control: { type: "ephemeral" },
        fallbacks: "default",
        messages: HISTORY,
        tools: TOOL_DEFINITIONS,
      });
      expect(requests[0]?.headers["anthropic-beta"]).toContain("server-side-fallback-2026-07-01");
    });
  });
});

describe("Given a streamed reply that thinks and then calls a tool", () => {
  describe("when the stream ends", () => {
    it("then the reply holds both blocks whole, the stop reason and every token used", async () => {
      const input = { say: "I'm opening the Contacts list." };
      const json = JSON.stringify(input);
      await givenApi([
        started(),
        ...block(
          0,
          { type: "thinking", thinking: "", signature: "" },
          { type: "thinking_delta", thinking: "The list " },
          { type: "thinking_delta", thinking: "comes first." },
          { type: "signature_delta", signature: "signature-1" },
        ),
        ...block(
          1,
          { type: "tool_use", id: "toolu_1", name: "open_contacts", input: {} },
          { type: "input_json_delta", partial_json: json.slice(0, 12) },
          { type: "input_json_delta", partial_json: json.slice(12) },
        ),
        ...ended("tool_use", { output_tokens: 4 }),
      ]);

      const reply = await request(VISITOR_KEY).reply;

      expect(reply.content).toEqual([
        { type: "thinking", thinking: "The list comes first.", signature: "signature-1" },
        { type: "tool_use", id: "toolu_1", name: "open_contacts", input },
      ]);
      expect(reply.stopReason).toBe("tool_use");
      expect(reply.tokens).toBe(1234);
    });
  });
});

describe("Given a reply that a second model finished after the first one declined", () => {
  describe("when the stream ends", () => {
    it("then its tokens are those of both attempts", async () => {
      const declined = {
        type: "message",
        model: "first-model",
        input_tokens: 1000,
        cache_creation_input_tokens: 0,
        cache_read_input_tokens: 0,
        output_tokens: 200,
      };
      const finished = {
        type: "fallback_message",
        model: "second-model",
        input_tokens: 30,
        cache_creation_input_tokens: 0,
        cache_read_input_tokens: 0,
        output_tokens: 4,
      };
      const { input_tokens, output_tokens } = finished;
      await givenApi([
        started(),
        ...ended("end_turn", {
          input_tokens,
          output_tokens,
          cache_creation_input_tokens: 0,
          cache_read_input_tokens: 0,
          iterations: [declined, finished],
        }),
      ]);

      const reply = await request(VISITOR_KEY).reply;

      expect(reply.tokens).toBe(1234);
    });
  });
});

describe("Given a reply that is still streaming", () => {
  describe("when the agent stops it", () => {
    it("then the reply fails, the connection closes, and the tokens used so far are known", async () => {
      const requests = await givenApi([started()]);
      const open = request(VISITOR_KEY);
      const outcome = open.reply.then(
        () => "replied",
        () => "failed",
      );
      await until(() => open.tokensSoFar() > 0);

      open.abort();

      expect(await outcome).toBe("failed");
      await until(() => requests[0]?.closed === true);
      expect(open.tokensSoFar()).toBe(1231);
    });
  });
});

describe("Given an API that closes the stream before the reply ended", () => {
  const text = block(0, { type: "text", text: "" }, { type: "text_delta", text: "Who is" });
  const beforeStop = ended("end_turn", { output_tokens: 4 }).slice(0, -1);

  describe.each<{ title: string; events: StreamEvent[]; tokens: number }>([
    { title: "after the text", events: [started(), ...text], tokens: 1231 },
    {
      title: "after the final count of tokens",
      events: [started(), ...text, ...beforeStop],
      tokens: 1234,
    },
  ])("when it closes $title", ({ events, tokens }) => {
    it("then the reply fails, and each request knows the tokens it used itself", async () => {
      await givenApi(events, { cutsOff: true });
      const model = claudeModel(claudeClient(VISITOR_KEY), loadConfig({}));

      const first = model.request(HISTORY);
      await expect(first.reply).rejects.toThrow();
      const second = model.request(HISTORY);
      const secondBeforeItStarted = second.tokensSoFar();
      await expect(second.reply).rejects.toThrow();

      expect(first.tokensSoFar()).toBe(tokens);
      expect(secondBeforeItStarted).toBe(0);
      expect(second.tokensSoFar()).toBe(tokens);
    });
  });
});

describe("Given a server with a credential of its own", () => {
  const reply = [started(), ...ended("end_turn", { output_tokens: 1 })];

  describe("when a call runs on the visitor's key", () => {
    it("then the request carries that key and none of the server's credentials", async () => {
      vi.stubEnv("ANTHROPIC_API_KEY", SERVER_KEY);
      vi.stubEnv("ANTHROPIC_AUTH_TOKEN", SERVER_TOKEN);
      const requests = await givenApi(reply);

      await request(VISITOR_KEY).reply;

      const headers = JSON.stringify(requests[0]?.headers);
      expect(headers).toContain(VISITOR_KEY);
      expect(headers).not.toContain(SERVER_KEY);
      expect(headers).not.toContain(SERVER_TOKEN);
    });
  });

  describe("when a call runs without a visitor's key", () => {
    it("then the request carries the server's key", async () => {
      vi.stubEnv("ANTHROPIC_API_KEY", SERVER_KEY);
      vi.stubEnv("ANTHROPIC_AUTH_TOKEN", undefined);
      const requests = await givenApi(reply);

      await request(undefined).reply;

      expect(JSON.stringify(requests[0]?.headers)).toContain(SERVER_KEY);
    });
  });
});
