// The seam between a call's connection and the agent that talks in it. The session passes the
// page's messages in; the agent answers through the port.
import type { CrmDriver } from "./crm/types.ts";
import type { EndReason } from "./protocol.ts";
import type { ModelProvider } from "./start-call-limits.ts";

/** An API key a call runs on, and the API it is for: the visitor's, or the server's own. */
export interface VisitorKey {
  readonly provider: ModelProvider;
  readonly key: string;
}

/** What the agent may send to the page. */
interface AgentPort {
  /** A sentence to speak. The page reports its end with `speechDone` for the same id. */
  say(id: string, text: string): void;
  /** A short transcript line about an action on screen. */
  action(text: string): void;
}

export interface AgentContext {
  sessionId: string;
  driver: CrmDriver;
  port: AgentPort;
  /** The visitor's own key for this call, when they brought one. */
  visitorKey: VisitorKey | undefined;
  /** Asks the session to end the call, for a limit the agent watches (turns, budget). */
  requestEnd(reason: EndReason): void;
}

export interface CallAgent {
  /** The call is open: greet the user. */
  start(): void;
  /** `notEcho`: the text cannot be the agent's own voice. */
  userText(text: string, notEcho: boolean): void;
  interrupt(spoken: string, approximate: boolean): void;
  /** Speech recognition is hearing something. */
  activity(): void;
  speechDone(id: string, complete: boolean, spoken: string, approximate: boolean): void;
  /**
   * The call is ending for this reason. The agent stops what it does, says so when the reason
   * is a limit, and resolves once that was spoken.
   */
  end(reason: EndReason): Promise<void>;
  /** The connection is gone: stop at once, speak nothing. */
  close(): void;
}

export type CreateAgent = (context: AgentContext) => CallAgent;
