// What a `start_call` may carry. The server's schema and the page share these rules, so the
// page can tell a visitor at once that a key cannot be right instead of sending a message the
// server answers by closing the connection. No dependencies: the page bundle imports this file.

/** The access code's length: the configuration refuses a longer one, the page cannot send it. */
export const MAX_ACCESS_CODE_LENGTH = 200;

/** The model APIs a visitor may bring a key for. */
export const MODEL_PROVIDERS = ["claude", "gemini"] as const;
export type ModelProvider = (typeof MODEL_PROVIDERS)[number];

/** A visitor's API key: printable characters only, no spaces. */
export const VISITOR_KEY_RULE = {
  minLength: 20,
  maxLength: 300,
  pattern: /^[\u0021-\u007e]+$/,
} as const;

export function isWellFormedKey(key: string): boolean {
  return (
    key.length >= VISITOR_KEY_RULE.minLength &&
    key.length <= VISITOR_KEY_RULE.maxLength &&
    VISITOR_KEY_RULE.pattern.test(key)
  );
}

/**
 * Whose key this is by its first characters, or undefined when they do not tell. Google's older
 * keys start with `AIza`, the ones AI Studio makes since 2026 with `AQ.`.
 */
export function providerOfKey(key: string): ModelProvider | undefined {
  if (key.startsWith("sk-ant-")) {
    return "claude";
  }
  return /^(AIza|AQ\.)/.test(key) ? "gemini" : undefined;
}
