// The seam between a call's connection and the agent that talks in it. The session passes the
// page's messages in; the agent answers through the port.
import type { EndReason, FormState, SentenceTopic } from "../shared/protocol.ts";
import type { CrmDriver } from "./crm/types.ts";

/** What the agent may send to the page. */
interface AgentPort {
  /** A sentence to speak. The page reports its end with `speechDone` for the same id. */
  say(id: string, text: string, about?: SentenceTopic): void;
  /** A short transcript line about an action on screen, and the form there now if it tells. */
  action(text: string, form?: FormState): void;
}

export interface AgentContext {
  sessionId: string;
  driver: CrmDriver;
  port: AgentPort;
  /** The API key this call runs on, of the company in `config.agentModel`. */
  key: string;
  /** The visitor brought that key, so its usage is not the server's to count. */
  onVisitorKey: boolean;
  /** Asks the session to end the call, for a limit the agent watches (turns, budget). */
  requestEnd(reason: EndReason): void;
}

export interface CallAgent {
  /** The call is open: greet the user. */
  start(): void;
  /**
   * `notEcho`: the text cannot be the agent's own voice. `behind`: the user said it before the page
   * had everything the agent sent, so it agrees to nothing the agent did or said since.
   */
  userText(text: string, notEcho: boolean, behind: boolean): void;
  interrupt(spoken: string, approximate: boolean): void;
  /** Speech recognition is hearing something. */
  activity(): void;
  speechDone(id: string, complete: boolean, spoken: string, approximate: boolean): void;
  /**
   * The call is ending for this reason. The agent stops what it does, says so when the reason
   * is a limit, and resolves once that was spoken.
   */
  end(reason: EndReason): Promise<void>;
  /**
   * The call is over: stop at once, speak nothing. Resolves once a save that was already clicked
   * has reported how it ended.
   */
  close(): Promise<void>;
}

export type CreateAgent = (context: AgentContext) => CallAgent;
