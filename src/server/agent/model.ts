// The edge between the agent and the Claude API (`gemini-model.ts` is the one to Gemini). The
// loop sees a model as something that takes the conversation so far and returns one reply; the
// tests pass in a scripted one.
import type { Anthropic } from "@anthropic-ai/sdk";

import type { VisitorKey } from "../call-agent.ts";
import type { Config } from "../config.ts";
import { SYSTEM_PROMPT } from "./prompt.ts";
import { TOOL_DEFINITIONS } from "./tools.ts";

/** A content block as the API takes and returns it. The loop reads `type` and little else. */
export type ContentBlock = Readonly<Record<string, unknown>> & { readonly type: string };

export interface HistoryMessage {
  readonly role: "user" | "assistant";
  readonly content: readonly ContentBlock[];
}

export interface ModelReply {
  stopReason: string | null;
  /** Every block of the reply, thinking included, to be sent back unchanged. */
  content: ContentBlock[];
  /** Tokens this request used, input and output, cached or not, over every model that ran. */
  tokens: number;
}

export interface ModelRequest {
  reply: Promise<ModelReply>;
  /** Stops the request; `reply` then rejects. */
  abort(): void;
  /**
   * The tokens the API reported for this request so far. A request that was stopped or
   * failed after it started is billed for them, though it never returns a reply.
   */
  tokensSoFar(): number;
  /**
   * What made the user wait, for the log: new tries after a failed one, and thinking. Known for a
   * request that was stopped or failed too. Only Gemini tells. The thinking is `undefined` until
   * the API reported it, which it does only with a piece of the reply.
   */
  effortSoFar?(): { retries: number; thinkingTokens: number | undefined };
}

export interface Model {
  request(messages: readonly HistoryMessage[]): ModelRequest;
}

/** The model for a call: on the visitor's key when they brought one, else on the server's. */
export type ModelFor = (visitorKey: VisitorKey | undefined) => Model;

type RequestParams = Parameters<Anthropic["beta"]["messages"]["stream"]>[0];
type Usage = Anthropic.Beta.BetaUsage;

interface TokenCounts {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens: number | null;
  cache_read_input_tokens: number | null;
}

function sum(counts: TokenCounts): number {
  return (
    counts.input_tokens +
    counts.output_tokens +
    (counts.cache_creation_input_tokens ?? 0) +
    (counts.cache_read_input_tokens ?? 0)
  );
}

/**
 * The top-level usage covers only the attempt that produced the reply. When the server-side
 * fallback ran, `iterations` holds every attempt, the declined one included, which is billed
 * too. Cache reads count as whole tokens: the budget errs towards ending a day early.
 */
function tokensOf(usage: Usage): number {
  const attempts = usage.iterations ?? [];
  return attempts.length === 0
    ? sum(usage)
    : attempts.reduce((total, attempt) => total + sum(attempt), 0);
}

const MODEL_INTERNAL_BEFORE_FALLBACK = new Set(["thinking", "redacted_thinking", "tool_use"]);

/**
 * The blocks of a reply that may be sent back and acted on. When a safety classifier declined
 * the first model partway through and another one continued, the API marks the switch with a
 * `fallback` block. Before the last such block, the thinking and tool calls of the declined
 * model are left out (no tool runs and no `tool_result` answers them); its text stays, and so
 * does the `fallback` block itself, in its place.
 */
export function afterFallback(content: readonly ContentBlock[]): ContentBlock[] {
  const boundary = content.findLastIndex((block) => block.type === "fallback");
  if (boundary === -1) {
    return [...content];
  }
  return content.filter(
    (block, index) => index >= boundary || !MODEL_INTERNAL_BEFORE_FALLBACK.has(block.type),
  );
}

/**
 * Streaming requests with adaptive thinking and the configured effort. The server-side
 * fallback answers on another model when a safety classifier declines the first one. The
 * system prompt and the tools never change during a call, so the cache covers them and the
 * history that only grows.
 */
export function claudeModel(client: Anthropic, config: Config): Model {
  return {
    request(messages) {
      const stream = client.beta.messages.stream({
        model: config.model,
        max_tokens: config.maxTokens,
        system: SYSTEM_PROMPT,
        tools: TOOL_DEFINITIONS,
        thinking: { type: "adaptive" },
        output_config: { effort: config.effort },
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        cache_control: { type: "ephemeral" },
        messages: messages as unknown as RequestParams["messages"],
      });
      // Kept here, one per request: the SDK forgets its `currentMessage` when the stream closes,
      // even before the reply ended. Every snapshot holds the totals so far, so none is added up.
      let usage: Usage | undefined;
      stream.on("streamEvent", (_event, snapshot) => {
        usage = snapshot.usage;
      });
      return {
        reply: stream.finalMessage().then((message) => ({
          stopReason: message.stop_reason,
          content: message.content as unknown as ContentBlock[],
          tokens: tokensOf(message.usage),
        })),
        abort: () => {
          stream.abort();
        },
        tokensSoFar: () => (usage === undefined ? 0 : tokensOf(usage)),
      };
    },
  };
}
