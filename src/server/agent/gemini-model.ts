// The edge between the agent and the Gemini API. The loop keeps the conversation in blocks of its
// own (`model.ts`); this file translates them to Gemini's parts on the way out and back.
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";

import type { Config } from "../config.ts";
import { GEMINI_API, streamGemini, type GeminiPart, type RetryWatch } from "../gemini.ts";
import type { ContentBlock, HistoryMessage, Model, ModelReply } from "./model.ts";
import { SYSTEM_PROMPT } from "./prompt.ts";
import { TOOL_DEFINITIONS } from "./tools.ts";

const REQUEST_TIMEOUT_MS = 60_000;
/**
 * Most replies are there within two seconds, and a few requests hang for seven to nine: a copy of
 * the request, sent to the backup model, can overtake one that hangs. The user hears silence
 * meanwhile. Measured at the thinking level "minimal"; above it the API is silent while the model
 * thinks.
 */
const SILENT_AFTER_MS = 2000;
/**
 * How long a silent copy is waited for once the first request has failed for good. The backup model
 * can hang as well, and then an apology is better than a minute of silence.
 */
const LAST_CHANCE_MS = 3000;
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

interface Attempt {
  reply: Promise<ModelReply>;
  abort(): void;
  /** Whether the API is still silent: no piece of a reply, and no try that failed. */
  isSilent(): boolean;
  /** Resolves once the API answered a try that it is overloaded. Otherwise it stays open. */
  overloaded: Promise<void>;
  /** Whether a try is out at the API now: not ended, not failed, not in the pause before a new one. */
  isRunning(): boolean;
  tokens(): number;
  thinkingTokens(): number | undefined;
  retries(): number;
}

/** Sends one request and puts its reply together. A copy that fails is not tried again. */
function startAttempt(
  request: Parameters<typeof streamGemini>[0],
  signal: AbortSignal,
  isCopy = false,
): Attempt {
  const stop = new AbortController();
  let tokens = 0;
  let thinkingTokens: number | undefined;
  let retries = 0;
  let silent = true;
  let running = true;
  const overload = Promise.withResolvers<void>();
  const watch: RetryWatch = {
    onFailure: (isOverloaded) => {
      silent = false;
      running = false;
      if (isOverloaded) {
        overload.resolve();
      }
    },
    onRetry: () => {
      retries += 1;
      running = true;
    },
  };

  async function read(): Promise<ModelReply> {
    const parts: GeminiPart[] = [];
    let finishReason: string | undefined;
    const chunks = streamGemini(
      request,
      AbortSignal.any([signal, stop.signal]),
      isCopy ? undefined : watch,
    );
    for await (const chunk of chunks) {
      silent = false;
      // Each piece reports the total so far.
      tokens = chunk.usageMetadata?.totalTokenCount ?? tokens;
      if (chunk.usageMetadata !== undefined) {
        // Left out when the model did not think.
        thinkingTokens = chunk.usageMetadata.thoughtsTokenCount ?? thinkingTokens ?? 0;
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
  }

  return {
    reply: read().finally(() => {
      running = false;
    }),
    abort: () => {
      stop.abort();
    },
    isSilent: () => silent,
    overloaded: overload.promise,
    isRunning: () => running,
    tokens: () => tokens,
    thinkingTokens: () => thinkingTokens,
    retries: () => retries,
  };
}

/** The attempt's reply. Rejects when it is one the loop would discard: the other may do better. */
async function usableReply(attempt: Attempt): Promise<ModelReply> {
  const reply = await attempt.reply;
  const isUsable =
    reply.stopReason === "tool_use" ||
    (reply.stopReason === "end_turn" &&
      reply.content.some((block) => block.type === "text" && String(block["text"]).trim() !== ""));
  if (!isUsable) {
    throw new Error("The reply cannot be used.");
  }
  return reply;
}

/**
 * What an attempt given up counts for. One still running may be billed in full and has not
 * reported that, so it counts as much as the reply that was used.
 */
function tokensGivenUp(attempt: Attempt, replyTokens: number): number {
  return attempt.isRunning() ? Math.max(attempt.tokens(), replyTokens) : attempt.tokens();
}

/**
 * Whether the user would wait too long for this attempt alone: the API stays silent, or, when there
 * is another model to ask, this one is overloaded. False once the attempt ended either way.
 */
async function needsCopy(
  attempt: Attempt,
  { hasBackup, isSilenceNormal }: { hasBackup: boolean; isSilenceNormal: boolean },
): Promise<boolean> {
  const timer = new AbortController();
  const ended = attempt.reply.then(
    () => false,
    () => false,
  );
  const reasons = [ended];
  if (hasBackup) {
    reasons.push(attempt.overloaded.then(() => true));
  }
  if (!isSilenceNormal) {
    reasons.push(
      sleep(SILENT_AFTER_MS, undefined, { signal: timer.signal }).then(
        // One that began to answer, or is between two tries, is not silent: go on waiting for it.
        () => attempt.isSilent() || ended,
        () => false,
      ),
    );
  }
  const isNeeded = await Promise.race(reasons);
  timer.abort();
  return isNeeded;
}

/** Stops a copy that is the only hope left and stays silent. */
async function limitLastChance(first: Attempt, second: Attempt): Promise<void> {
  const hasFailed = await usableReply(first).then(
    () => false,
    () => true,
  );
  if (!hasFailed) {
    return;
  }
  await sleep(LAST_CHANCE_MS);
  if (second.isSilent()) {
    second.abort();
  }
}

/** Streaming requests on the call's key. Tests point them elsewhere and wait less. */
export function geminiModel(
  key: string,
  config: Config,
  apiUrl: string = GEMINI_API,
  timeoutMs: number = REQUEST_TIMEOUT_MS,
): Model {
  return {
    request(messages) {
      const stop = new AbortController();
      const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(timeoutMs)]);
      const request = {
        apiUrl,
        key,
        model: config.geminiModel,
        body: {
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: toContents(messages),
          tools: [{ functionDeclarations: FUNCTION_DECLARATIONS }],
          generationConfig: {
            maxOutputTokens: MAX_OUTPUT_TOKENS,
            thinkingConfig: { thinkingLevel: config.geminiThinkingLevel.toUpperCase() },
          },
        },
      };
      const first = startAttempt(request, signal);
      let copy: Attempt | undefined;
      let answering = first;

      /** The first usable reply of the two. A copy that fails changes nothing for the first. */
      async function fastest(): Promise<ModelReply> {
        const isCopyDue = await needsCopy(first, {
          hasBackup: config.geminiBackupModel !== config.geminiModel,
          isSilenceNormal: config.geminiThinkingLevel !== "minimal",
        });
        if (!isCopyDue) {
          return first.reply;
        }
        const second = startAttempt({ ...request, model: config.geminiBackupModel }, signal, true);
        copy = second;
        if (config.geminiThinkingLevel === "minimal") {
          void limitLastChance(first, second);
        }
        try {
          const [reply, winner] = await Promise.any(
            [first, second].map(async (attempt) => [await usableReply(attempt), attempt] as const),
          );
          answering = winner;
          const other = winner === first ? second : first;
          return { ...reply, tokens: reply.tokens + tokensGivenUp(other, reply.tokens) };
        } catch {
          // Stopped by the user, or neither can be used, also because the copy ran out of time:
          // then the first one says why, and both are billed.
          stop.signal.throwIfAborted();
          const reply = await first.reply;
          return { ...reply, tokens: reply.tokens + second.tokens() };
        } finally {
          first.abort();
          second.abort();
        }
      }

      return {
        reply: fastest(),
        abort: () => {
          stop.abort();
        },
        tokensSoFar: () => first.tokens() + (copy?.tokens() ?? 0),
        effortSoFar: () => {
          const thinking = [first, copy].flatMap((attempt) => attempt?.thinkingTokens() ?? []);
          return {
            retries: first.retries(),
            thinkingTokens:
              thinking.length === 0 ? undefined : thinking.reduce((sum, tokens) => sum + tokens),
            ...(copy === undefined ? {} : { copy: answering === copy ? "answered" : "sent" }),
          };
        },
      };
    },
  };
}
