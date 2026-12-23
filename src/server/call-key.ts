// Which API key a call's requests carry, when it is not left to the Claude SDK to find one.
import type { VisitorKey } from "./call-agent.ts";
import type { Config } from "./config.ts";

/**
 * The visitor's key when they brought one, else the server's own Gemini key. Undefined when the
 * call runs on the server's Claude credential.
 */
export function keyForCall(
  config: Config,
  visitorKey: VisitorKey | undefined,
): VisitorKey | undefined {
  if (visitorKey !== undefined || config.geminiKey === undefined) {
    return visitorKey;
  }
  return { provider: "gemini", key: config.geminiKey };
}
