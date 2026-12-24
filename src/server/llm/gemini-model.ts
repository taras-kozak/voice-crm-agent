// The edge between the agent and the Gemini API. The loop keeps the conversation in blocks of its
// own (`agent/model.ts`); this file translates them to Gemini's parts on the way out and back.
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import type { ContentBlock, HistoryMessage, Model } from "../agent/model.ts";
import { SYSTEM_PROMPT } from "../agent/prompt.ts";
import { TOOL_DEFINITIONS } from "../agent/tools.ts";
import { GEMINI_API, streamGemini, type GeminiPart } from "./gemini.ts";
import { askWithPatience, type AskOnce } from "./patience.ts";
import type { ModelSettings } from "./providers.ts";

/** Google's own rule of thumb for text. */
const CHARACTERS_PER_TOKEN = 4;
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

/**
 * Gemini's word for a request it handles before the usual ones, for about twice the price. A key
 * that does not have this gets the usual handling at the usual price, and no error.
 */
const URGENT = { service_tier: "priority" };

/** Sends one request and puts its reply together. */
function askGemini(request: Parameters<typeof streamGemini>[0]): AskOnce {
  return async (signal, watch, isUrgent) => {
    const sent = isUrgent ? { ...request, body: { ...request.body, ...URGENT } } : request;
    const parts: GeminiPart[] = [];
    let finishReason: string | undefined;
    let tokens = 0;
    let thinkingTokens = 0;
    for await (const chunk of streamGemini(sent, signal, watch)) {
      watch.onPiece();
      if (chunk.usageMetadata !== undefined) {
        // Each piece reports the total so far. The thinking is left out when there was none.
        tokens = chunk.usageMetadata.totalTokenCount ?? tokens;
        thinkingTokens = chunk.usageMetadata.thoughtsTokenCount ?? thinkingTokens;
        watch.onTokens(tokens, thinkingTokens);
        if (chunk.usageMetadata.serviceTier !== undefined) {
          watch.onTier(chunk.usageMetadata.serviceTier);
        }
      }
      const candidate = chunk.candidates?.[0];
      parts.push(...(candidate?.content?.parts ?? []));
      finishReason = candidate?.finishReason ?? chunk.promptFeedback?.blockReason ?? finishReason;
    }
    if (finishReason === undefined) {
      throw new Error("The Gemini API closed the stream before the reply ended.");
    }
    // An empty part says nothing and may be refused on its way back, unless it is signed.
    const content = toBlocks(
      parts.filter((part) => part.text !== "" || part.thoughtSignature !== undefined),
    );
    return { stopReason: stopReasonOf(finishReason, content), content, tokens };
  };
}

/** Streaming requests on the call's key. Tests point them elsewhere and wait less. */
export function geminiModel(
  key: string,
  { model, reasoning }: ModelSettings,
  apiUrl: string = GEMINI_API,
  timeoutMs?: number,
): Model {
  return {
    request(messages) {
      const body = {
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: toContents(messages),
        tools: [{ functionDeclarations: FUNCTION_DECLARATIONS }],
        generationConfig: {
          maxOutputTokens: MAX_OUTPUT_TOKENS,
          thinkingConfig: { thinkingLevel: reasoning.toUpperCase() },
        },
      };
      return askWithPatience(askGemini({ apiUrl, key, model, body }), {
        // Measured at "minimal". Above it the API is silent while the model thinks.
        isSilenceOdd: reasoning === "minimal",
        inputTokens: Math.ceil(JSON.stringify(body).length / CHARACTERS_PER_TOKEN),
        ...(timeoutMs === undefined ? {} : { timeoutMs }),
      });
    },
  };
}
