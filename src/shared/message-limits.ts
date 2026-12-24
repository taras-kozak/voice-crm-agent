// How long the parts of a message may be. The server's schema and the page share these rules, so
// the page sends nothing that the server would refuse, and can tell a visitor at once that a key
// cannot be right. No dependencies: the page bundle imports this file.

/** The longest `user_text`. */
export const MAX_USER_TEXT = 1000;

/** The access code's length: the configuration refuses a longer one, the page cannot send it. */
export const MAX_ACCESS_CODE_LENGTH = 200;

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
