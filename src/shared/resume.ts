// How a call goes on after its connection was cut: what the server and the page have to agree on.
// The page imports this file too, so it holds no schema.

/** How long the page tries to return, and how long the server keeps the call for it. */
export const RESUME_MS = 30_000;

/** The page asks this often whether the server is still there. */
export const PING_MS = 4_000;

/** A connection that ended without a close message: a dropped network, a killed process. */
export const CUT_CODE = 1006;

/** The page gives up a connection it takes for dead, and will return over another one. */
export const RETURNING_CODE = 4000;

/**
 * Both sides count the messages they receive and keep the ones they send, so that after a cut each
 * can repeat what the other lacks. These are left out on both sides: an old one is worth nothing.
 */
const NOT_COUNTED: ReadonlySet<string> = new Set([
  "start_call",
  "resume_call",
  "call_resumed",
  "call_gone",
  "ping",
  "pong",
  "frame_ack",
]);

export function isCounted(type: string): boolean {
  return !NOT_COUNTED.has(type);
}
