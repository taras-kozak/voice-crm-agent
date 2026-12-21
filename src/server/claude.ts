// The one place that talks to the Claude API about credentials. A call runs either on the
// server's credential or on a key the visitor brought; a visitor's key lives only in the client
// object made for that call.
import { Anthropic, APIError } from "@anthropic-ai/sdk";

import type { Logger } from "./log.ts";

export type KeyCheck = "ok" | "rejected" | "unreachable";

export interface ClaudeAccess {
  /** True when the server found a working credential of its own at start. */
  readonly hasServerCredential: boolean;
  /** Asks the API whether it accepts a visitor's key, with a request that costs nothing. */
  checkKey(key: string): Promise<KeyCheck>;
}

/** What may be logged about an API error: its kind and status, never its text or headers. */
function describeApiError(error: unknown): { errorType: string; status: number } {
  if (error instanceof APIError) {
    return { errorType: error.type ?? error.name, status: error.status ?? 0 };
  }
  return { errorType: error instanceof Error ? error.name : "unknown", status: 0 };
}

/** A client that uses this key and nothing from the environment. */
function clientForKey(key: string): Anthropic {
  return new Anthropic({ apiKey: key, authToken: null, maxRetries: 1, timeout: 60_000 });
}

/** Listing models is free and fails with 401 or 403 on a key the API does not accept. */
async function check(client: Anthropic): Promise<{ result: KeyCheck; error?: unknown }> {
  try {
    await client.models.list({ limit: 1 });
    return { result: "ok" };
  } catch (error) {
    const refused = error instanceof APIError && (error.status === 401 || error.status === 403);
    return { result: refused ? "rejected" : "unreachable", error };
  }
}

/**
 * Looks for the server's own credential (`ANTHROPIC_API_KEY`, or the profile `ant auth login`
 * stores, both found by the SDK). Without one the server still runs: every call then needs
 * the visitor's key.
 */
export async function connectClaude(log: Logger): Promise<ClaudeAccess> {
  let hasServerCredential = false;
  try {
    const { result, error } = await check(new Anthropic({ maxRetries: 1, timeout: 15_000 }));
    hasServerCredential = result === "ok";
    if (!hasServerCredential) {
      log("server_credential_missing", {
        ...describeApiError(error),
        hint: "Every call needs the visitor's own key. To give the server a credential, run `ant auth login` or set ANTHROPIC_API_KEY.",
      });
    }
  } catch (error) {
    log("server_credential_missing", {
      ...describeApiError(error),
      hint: "Every call needs the visitor's own key. To give the server a credential, run `ant auth login` or set ANTHROPIC_API_KEY.",
    });
  }
  return {
    hasServerCredential,
    async checkKey(key) {
      return (await check(clientForKey(key))).result;
    },
  };
}
