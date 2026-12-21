// The edge between the agent and the Claude API. The loop sees a model as something that
// takes the conversation so far and returns one reply; the tests pass in a scripted one.
import type { Anthropic } from "@anthropic-ai/sdk";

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
  /** Tokens this request used, input and output, cached or not. */
  tokens: number;
}

export interface ModelRequest {
  reply: Promise<ModelReply>;
  /** Stops the request; `reply` then rejects. */
  abort(): void;
}

export interface Model {
  request(messages: readonly HistoryMessage[]): ModelRequest;
}

/** The model for a call: on the visitor's key when they brought one, else on the server's. */
export type ModelFor = (visitorKey: string | undefined) => Model;

type RequestParams = Parameters<Anthropic["beta"]["messages"]["stream"]>[0];
type Usage = Awaited<
  ReturnType<ReturnType<Anthropic["beta"]["messages"]["stream"]>["finalMessage"]>
>["usage"];

function tokensOf(usage: Usage): number {
  return (
    usage.input_tokens +
    usage.output_tokens +
    (usage.cache_creation_input_tokens ?? 0) +
    (usage.cache_read_input_tokens ?? 0)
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
      return {
        reply: stream.finalMessage().then((message) => ({
          stopReason: message.stop_reason,
          content: message.content as unknown as ContentBlock[],
          tokens: tokensOf(message.usage),
        })),
        abort: () => {
          stream.abort();
        },
      };
    },
  };
}
