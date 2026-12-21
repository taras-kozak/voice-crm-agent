// The one place that talks to the Claude API about credentials. A call runs either on the
// server's credential or on a key the visitor brought; a visitor's key lives only in the client
// object made for that call.
import { Anthropic, APIError, CredentialsError, type ClientOptions } from "@anthropic-ai/sdk";

import type { Logger } from "./log.ts";

export type KeyCheck = "ok" | "rejected" | "unreachable";

export interface ClaudeAccess {
  /**
   * Whether the server has a working credential of its own. Found once; while the API could
   * not be reached, every call that needs it asks again.
   */
  hasServerCredential(): Promise<boolean>;
  /**
   * Asks the API whether it accepts a visitor's key, with a request that costs nothing. An
   * aborted check answers `unreachable`.
   */
  checkKey(key: string, signal: AbortSignal): Promise<KeyCheck>;
}

/** A check holds a place under the cap while it runs: it gets one try, this long. */
const CHECK_TIMEOUT_MS = 10_000;

/** What may be logged about an API error: its kind and status, never its text or headers. */
export function describeApiError(error: unknown): { errorType: string; status: number } {
  if (error instanceof APIError) {
    return { errorType: error.type ?? error.name, status: error.status ?? 0 };
  }
  return { errorType: error instanceof Error ? error.name : "unknown", status: 0 };
}

/**
 * The client a call's requests go through: made for the visitor's key when they brought one
 * (that key and nothing from the environment), else the server's own credential. Nothing
 * keeps a visitor's client after the call.
 */
export function claudeClient(visitorKey: string | undefined): Anthropic {
  const options = { maxRetries: 1, timeout: 60_000 };
  return visitorKey === undefined
    ? new Anthropic(options)
    : new Anthropic({ ...options, apiKey: visitorKey, authToken: null });
}

/**
 * Listing models is free and fails with 401 or 403 on a key the API does not accept. A client
 * that finds no credential at all counts as refused too.
 */
async function check(
  client: () => Anthropic,
  signal?: AbortSignal,
): Promise<{ result: KeyCheck; error?: unknown }> {
  try {
    await client().models.list({ limit: 1 }, { signal });
    return { result: "ok" };
  } catch (error) {
    const refused =
      error instanceof CredentialsError ||
      (error instanceof APIError && (error.status === 401 || error.status === 403));
    return { result: refused ? "rejected" : "unreachable", error };
  }
}

/**
 * Looks for the server's own credential (`ANTHROPIC_API_KEY`, or the profile `ant auth login`
 * stores, both found by the SDK). Without one the server still runs: every call then needs
 * the visitor's key. `options` points the clients elsewhere, for tests.
 */
export async function connectClaude(
  log: Logger,
  options: ClientOptions = {},
): Promise<ClaudeAccess> {
  const checkOptions = { ...options, maxRetries: 0, timeout: CHECK_TIMEOUT_MS };
  let known: boolean | undefined;
  let pending: Promise<boolean> | undefined;

  async function checkServerCredential(): Promise<boolean> {
    const { result, error } = await check(() => new Anthropic(checkOptions));
    if (result === "unreachable") {
      log("server_credential_unchecked", {
        ...describeApiError(error),
        hint: "The Claude API could not be reached. The next call without a key checks again.",
      });
      return false;
    }
    known = result === "ok";
    if (!known) {
      log("server_credential_missing", {
        ...describeApiError(error),
        hint: "Every call needs the visitor's own key. To give the server a credential, run `ant auth login` or set ANTHROPIC_API_KEY, then restart the server.",
      });
    }
    return known;
  }

  function hasServerCredential(): Promise<boolean> {
    if (known !== undefined) {
      return Promise.resolve(known);
    }
    // Calls that arrive together share one check.
    pending ??= checkServerCredential().finally(() => {
      pending = undefined;
    });
    return pending;
  }

  await hasServerCredential();
  return {
    hasServerCredential,
    async checkKey(key, signal) {
      // This key and nothing from the environment.
      const client = () => new Anthropic({ ...checkOptions, apiKey: key, authToken: null });
      const { result, error } = await check(client, signal);
      if (result === "unreachable" && !signal.aborted) {
        log("visitor_key_unchecked", describeApiError(error));
      }
      return result;
    },
  };
}
