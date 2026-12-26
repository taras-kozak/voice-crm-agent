// What keeps the user's wait short, whichever company's model answers: new tries after a failed
// one, a second request when the first stays silent, and a time limit for both.
import { setTimeout as sleep } from "node:timers/promises";

import type { ModelReply, ModelRequest } from "../agent/model.ts";
import { ModelApiError } from "../model-api.ts";

const REQUEST_TIMEOUT_MS = 60_000;
/**
 * Most replies are there within two seconds, and a few requests hang for seven to nine: the same
 * request sent again can overtake one that hangs. The user hears silence meanwhile.
 */
const SILENT_AFTER_MS = 2000;
/** Before each new try. An overloaded model often answers again within a few seconds. */
const RETRY_PAUSES_MS = [500, 1500, 3000];
/** Answers that a new try may change. Not 429: a spent quota does not come back in a moment. */
const RETRIED = new Set([408, 500, 502, 503, 504]);

/** Told by one try how far it got. */
export interface TryWatch {
  /** The API refused the request. Known from the status, before the body with the reason. */
  onRefused(): void;
  /** The API took the request: a failure from here on is not tried again. */
  onAccepted(): void;
  /** Something of the reply arrived. */
  onPiece(): void;
  /** The tokens so far, and how many of them were thinking. */
  onTokens(total: number, thinking: number): void;
  /** How urgently the API handled the request, in its own word. */
  onTier(tier: string): void;
}

/** Asks the model once. An urgent request may cost more, and asks the API to put it first. */
export type AskOnce = (
  signal: AbortSignal,
  watch: TryWatch,
  isUrgent: boolean,
) => Promise<ModelReply>;

export interface Patience {
  /**
   * Whether silence means that the request hangs. Not so for a model that may think for long: its
   * API is silent meanwhile.
   */
  isSilenceOdd: boolean;
  /**
   * About how many tokens the request itself holds. A try stopped before the API reported any
   * counts for these, since it may be billed.
   */
  inputTokens: number;
  timeoutMs?: number;
}

interface Attempt {
  reply: Promise<ModelReply>;
  abort(): void;
  /** Whether the API is still silent: no piece of a reply, and no try that failed. */
  isSilent(): boolean;
  /** Whether it neither ended nor failed yet. */
  isRunning(): boolean;
  /** What it counts for so far: the tokens the API reported or, without any, the estimate. */
  tokens(): number;
  /** The tokens the API reported so far. */
  reportedTokens(): number;
  thinkingTokens(): number | undefined;
  tier(): string | undefined;
  retries(): number;
}

interface AttemptOptions {
  inputTokens: number;
  /** A copy that fails is not tried again. */
  isCopy: boolean;
}

/** Sends one request, again after a failure that may pass. */
function startAttempt(
  askOnce: AskOnce,
  callSignal: AbortSignal,
  { inputTokens, isCopy }: AttemptOptions,
): Attempt {
  const stop = new AbortController();
  const signal = AbortSignal.any([callSignal, stop.signal]);
  let tokens = 0;
  let thinkingTokens: number | undefined;
  let tier: string | undefined;
  let retries = 0;
  let silent = true;
  let running = true;
  let accepted = false;
  /** Whether the API may bill the last try, though it reported no tokens. */
  let maybeBilled = false;
  const watch: TryWatch = {
    onRefused: () => {
      silent = false;
      maybeBilled = false;
    },
    onAccepted: () => {
      accepted = true;
    },
    onPiece: () => {
      silent = false;
    },
    onTokens: (total, thinking) => {
      tokens = total;
      thinkingTokens = thinking;
    },
    onTier: (served) => {
      tier = served;
    },
  };

  async function ask(): Promise<ModelReply> {
    maybeBilled = true;
    try {
      // The user has been waiting for a while when the copy goes out.
      return await askOnce(signal, watch, isCopy);
    } catch (error) {
      if (!accepted && !signal.aborted) {
        // Refused, or the connection failed before an answer: taken as never having reached the API.
        maybeBilled = false;
      }
      throw error;
    }
  }

  /** Tries again while the API is overloaded, and once when the connection failed before an answer. */
  async function askPatiently(): Promise<ModelReply> {
    let lostConnection = false;
    for (const pause of RETRY_PAUSES_MS) {
      try {
        return await ask();
      } catch (error) {
        const answered = error instanceof ModelApiError;
        const passing = answered ? RETRIED.has(error.status) : !lostConnection && !signal.aborted;
        if (accepted || !passing) {
          throw error;
        }
        silent = false;
        lostConnection ||= !answered;
      }
      await sleep(pause, undefined, { signal });
      retries += 1;
    }
    return ask();
  }

  return {
    reply: (isCopy ? ask() : askPatiently()).finally(() => {
      running = false;
    }),
    abort: () => {
      stop.abort();
    },
    isSilent: () => silent,
    isRunning: () => running,
    tokens: () => (tokens === 0 && maybeBilled ? inputTokens : tokens),
    reportedTokens: () => tokens,
    thinkingTokens: () => thinkingTokens,
    tier: () => tier,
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

/** The refusal that ended the attempt, when it says that the key's quota for the day is used up. */
async function spentDayIn(attempt: Attempt): Promise<ModelApiError | undefined> {
  const error: unknown = await attempt.reply.then(
    () => undefined,
    (failure: unknown) => failure,
  );
  return error instanceof ModelApiError && error.spentForTheDay ? error : undefined;
}

/**
 * What an attempt given up counts for. One still running may be billed in full and has not
 * reported that, so it counts as much as the reply that was used: both sent the same, so that is
 * closer than the estimate.
 */
function tokensGivenUp(attempt: Attempt, replyTokens: number): number {
  return attempt.isRunning() ? Math.max(attempt.reportedTokens(), replyTokens) : attempt.tokens();
}

/** Whether the reply is still not there after this long. A request that failed counts as there. */
async function isLate(reply: Promise<unknown>, afterMs: number): Promise<boolean> {
  const timer = new AbortController();
  const answered = reply.then(
    () => false,
    () => false,
  );
  const late = sleep(afterMs, true, { signal: timer.signal }).catch(() => false);
  const isStillOut = await Promise.race([answered, late]);
  timer.abort();
  return isStillOut;
}

/** One request of the agent, sent as often as it takes within its time. */
export function askWithPatience(
  askOnce: AskOnce,
  { isSilenceOdd, inputTokens, timeoutMs = REQUEST_TIMEOUT_MS }: Patience,
): ModelRequest {
  const stop = new AbortController();
  const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(timeoutMs)]);
  const first = startAttempt(askOnce, signal, { inputTokens, isCopy: false });
  let copy: Attempt | undefined;
  let answering = first;

  /** The first usable reply of the two. A copy that fails changes nothing for the first. */
  async function fastest(): Promise<ModelReply> {
    if (!isSilenceOdd) {
      return first.reply;
    }
    if (!(await isLate(first.reply, SILENT_AFTER_MS)) || !first.isSilent()) {
      return first.reply;
    }
    const second = startAttempt(askOnce, signal, { inputTokens, isCopy: true });
    copy = second;
    try {
      const [reply, winner] = await Promise.any(
        [first, second].map(async (attempt) => [await usableReply(attempt), attempt] as const),
      );
      answering = winner;
      const other = winner === first ? second : first;
      return { ...reply, tokens: reply.tokens + tokensGivenUp(other, reply.tokens) };
    } catch {
      // Stopped by the user, or neither can be used, also because the copy ran out of time:
      // then the first one says why, and both are billed. A copy refused for the rest of the day
      // says more than a first one that failed: no later request will do better.
      stop.signal.throwIfAborted();
      const reply = await first.reply.catch(async (error: unknown) => {
        throw (await spentDayIn(second)) ?? error;
      });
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
      const copyTier = copy?.tier();
      return {
        retries: first.retries(),
        thinkingTokens:
          thinking.length === 0 ? undefined : thinking.reduce((sum, tokens) => sum + tokens),
        ...(copy === undefined ? {} : { copy: answering === copy ? "answered" : "sent" }),
        ...(copyTier === undefined ? {} : { copyTier }),
      };
    },
  };
}
