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

/**
 * What an error answer means for the user, whichever company it came from: a usage limit was
 * reached, the key or its account was turned down, the request was wrong, or anything else.
 */
export type ApiErrorKind = "quota" | "key" | "malformed" | "unavailable";

/** An error answer of a model's API, without the text it came with: that can quote the request. */
export class ModelApiError extends Error {
  override readonly name = "ModelApiError";
  readonly kind: ApiErrorKind;
  readonly status: number;
  /** The company's own name for the error, for the log. */
  readonly type: string;

  constructor(kind: ApiErrorKind, status: number, type: string) {
    super(`The model's API answered ${status} (${type}).`);
    this.kind = kind;
    this.status = status;
    this.type = type;
  }
}

/** What may be logged about an API error: its type and status, never its text or headers. */
export function describeApiError(error: unknown): { errorType: string; status: number } {
  if (error instanceof ModelApiError) {
    return { errorType: error.type, status: error.status };
  }
  return { errorType: error instanceof Error ? error.name : "unknown", status: 0 };
}
