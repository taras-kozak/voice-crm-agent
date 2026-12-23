// What the rest of the server knows of the model's API: the answer of a key check, and what may
// be logged about an error.

export type KeyCheck = "ok" | "rejected" | "unreachable";

/**
 * Asks the API whether it accepts a key, with a request that costs nothing. An
 * aborted check answers `unreachable`.
 */
export type CheckKey = (key: string, signal: AbortSignal) => Promise<KeyCheck>;

/** A check holds a place under the cap while it runs: it gets one try, this long. */
export const CHECK_TIMEOUT_MS = 10_000;

/** An error answer of the Gemini API: its kind and status, without the text it came with. */
export class GeminiApiError extends Error {
  override readonly name = "GeminiApiError";
  readonly status: number;
  readonly type: string;

  constructor(status: number, type: string) {
    super(`The Gemini API answered ${status} (${type}).`);
    this.status = status;
    this.type = type;
  }
}

/** What may be logged about an API error: its kind and status, never its text or headers. */
export function describeApiError(error: unknown): { errorType: string; status: number } {
  if (error instanceof GeminiApiError) {
    return { errorType: error.type, status: error.status };
  }
  return { errorType: error instanceof Error ? error.name : "unknown", status: 0 };
}
