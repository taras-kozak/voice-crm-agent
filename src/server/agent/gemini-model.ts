// The edge between the agent and the Gemini API. The loop keeps the conversation in the shape
// of the Claude Messages API; this file translates it to Gemini's on the way out and back.
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import type { Config } from "../config.ts";
import { GEMINI_API, streamGemini, type GeminiPart } from "../gemini.ts";
import type { ContentBlock, HistoryMessage, Model, ModelReply } from "./model.ts";
import { SYSTEM_PROMPT } from "./prompt.ts";
import { TOOL_DEFINITIONS } from "./tools.ts";

const REQUEST_TIMEOUT_MS = 60_000;
/** Thinking and reply together. */
const MAX_OUTPUT_TOKENS = 16_000;

/**
 * The block that keeps a reply's own parts. They hold thought signatures, which the API wants
 * back exactly where they were, so a reply goes back as these parts and not as a translation.
 */
const TURN = "gemini_turn";

interface GeminiContent {
  role: "user" | "model";
  parts: object[];
}

const SCHEMA_KEYWORDS = new Set([
  "type",
  "description",
  "enum",
  "required",
  "additionalProperties",
]);

/** Left out on purpose: `parseToolCall` checks every input against the full schema. */
const LEFT_OUT = new Set(["const", "format", "pattern", "minLength", "maxLength", "minProperties"]);

/**
 * A tool's input schema with keywords the API documents. A keyword that is in no list stops the
 * server's start: a new tool field must not reach the model with a part of its meaning missing.
 */
function plainSchema(schema: unknown): Record<string, unknown> {
  const plain: Record<string, unknown> = {};
  for (const [keyword, value] of Object.entries(schema as Record<string, unknown>)) {
    if (SCHEMA_KEYWORDS.has(keyword)) {
      plain[keyword] = value;
    } else if (keyword === "properties") {
      plain[keyword] = Object.fromEntries(
        Object.entries(value as object).map(([name, property]) => [name, plainSchema(property)]),
      );
    } else if (keyword === "anyOf") {
      const options = (value as unknown[]).map((option) => plainSchema(option));
      const [first] = options;
      // Options that differed only in what was left out are one option now.
      if (options.every((option) => isDeepStrictEqual(option, first))) {
        Object.assign(plain, { ...first, ...plain });
      } else {
        plain[keyword] = options;
      }
    } else if (!LEFT_OUT.has(keyword)) {
      throw new Error(`Decide how the schema keyword "${keyword}" reaches Gemini.`);
    }
  }
  return plain;
}

const FUNCTION_DECLARATIONS = TOOL_DEFINITIONS.map((tool) => ({
  name: tool.name,
  description: tool.description,
  parametersJsonSchema: plainSchema(tool.input_schema),
}));

function ownParts(message: HistoryMessage): GeminiPart[] {
  const turn = message.content.find((block) => block.type === TURN);
  return (turn?.["parts"] as GeminiPart[] | undefined) ?? [];
}

/** The conversation as the API takes it: turns alternate, so messages in a row become one. */
function toContents(messages: readonly HistoryMessage[]): GeminiContent[] {
  const contents: GeminiContent[] = [];
  const toolNames = new Map<unknown, unknown>();
  const idsFromApi = new Set<unknown>();
  for (const message of messages) {
    if (message.role === "assistant") {
      const parts = ownParts(message);
      for (const part of parts) {
        idsFromApi.add(part.functionCall?.id);
      }
      for (const block of message.content.filter(({ type }) => type === "tool_use")) {
        toolNames.set(block["id"], block["name"]);
      }
      contents.push({ role: "model", parts });
      continue;
    }
    const parts = message.content.map((block) => {
      if (block.type !== "tool_result") {
        return { text: block["text"] };
      }
      const id = block["tool_use_id"];
      return {
        functionResponse: {
          // An id this file made up means nothing to the API; it then matches by order.
          ...(idsFromApi.has(id) ? { id } : {}),
          name: toolNames.get(id),
          response: { [block["is_error"] === true ? "error" : "output"]: block["content"] },
        },
      };
    });
    const last = contents.at(-1);
    if (last?.role === "user") {
      last.parts.push(...parts);
    } else {
      contents.push({ role: "user", parts });
    }
  }
  return contents;
}

/** The reply as the loop reads it: its own parts, then its text and its tool calls. */
function toBlocks(parts: GeminiPart[]): ContentBlock[] {
  const spoken = parts.filter((part) => part.thought !== true);
  const text = spoken.map((part) => part.text ?? "").join("");
  const calls = spoken.flatMap(({ functionCall }) =>
    functionCall === undefined
      ? []
      : [
          {
            type: "tool_use",
            id: functionCall.id ?? randomUUID(),
            name: functionCall.name,
            input: functionCall.args ?? {},
          },
        ],
  );
  return [{ type: TURN, parts }, ...(text === "" ? [] : [{ type: "text", text }]), ...calls];
}

/** The loop's name for the way a reply ended. Any reason it does not know discards the reply. */
function stopReasonOf(finishReason: string, content: readonly ContentBlock[]): string {
  if (finishReason !== "STOP") {
    return finishReason.toLowerCase();
  }
  return content.some((block) => block.type === "tool_use") ? "tool_use" : "end_turn";
}

/** Streaming requests on the visitor's key. Tests point them elsewhere and wait less. */
export function geminiModel(
  key: string,
  config: Config,
  apiUrl: string = GEMINI_API,
  timeoutMs: number = REQUEST_TIMEOUT_MS,
): Model {
  return {
    request(messages) {
      const stop = new AbortController();
      const body = {
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: toContents(messages),
        tools: [{ functionDeclarations: FUNCTION_DECLARATIONS }],
        generationConfig: {
          maxOutputTokens: MAX_OUTPUT_TOKENS,
          thinkingConfig: { thinkingLevel: config.geminiThinkingLevel.toUpperCase() },
        },
      };
      let tokens = 0;
      let thinkingTokens: number | undefined;
      let retries = 0;

      async function read(): Promise<ModelReply> {
        const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(timeoutMs)]);
        const parts: GeminiPart[] = [];
        let finishReason: string | undefined;
        const request = { apiUrl, key, model: config.geminiModel, body };
        const chunks = streamGemini(request, signal, () => {
          retries += 1;
        });
        for await (const chunk of chunks) {
          // Each piece reports the total so far.
          tokens = chunk.usageMetadata?.totalTokenCount ?? tokens;
          if (chunk.usageMetadata !== undefined) {
            // Left out when the model did not think.
            thinkingTokens = chunk.usageMetadata.thoughtsTokenCount ?? thinkingTokens ?? 0;
          }
          const candidate = chunk.candidates?.[0];
          parts.push(...(candidate?.content?.parts ?? []));
          finishReason =
            candidate?.finishReason ?? chunk.promptFeedback?.blockReason ?? finishReason;
        }
        if (finishReason === undefined) {
          throw new Error("The Gemini API closed the stream before the reply ended.");
        }
        // An empty part says nothing and may be refused on its way back, unless it is signed.
        const content = toBlocks(
          parts.filter((part) => part.text !== "" || part.thoughtSignature !== undefined),
        );
        return { stopReason: stopReasonOf(finishReason, content), content, tokens };
      }

      return {
        reply: read(),
        abort: () => {
          stop.abort();
        },
        tokensSoFar: () => tokens,
        effortSoFar: () => ({ retries, thinkingTokens }),
      };
    },
  };
}
