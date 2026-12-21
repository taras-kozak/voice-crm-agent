// What the page tells the user about the server's answers, in plain words.
import type { EndReason, ServerMessage } from "../server/protocol.ts";

type Refusal = Extract<
  ServerMessage["type"],
  "denied" | "busy" | "key_required" | "key_rejected" | "budget_spent"
>;

export const REFUSALS: Record<Refusal, string> = {
  denied:
    "This link is incomplete, so the call cannot start. The full link, with its access code, is in the application.",
  busy: "Other calls are using the demo right now. Please try again in a few minutes.",
  key_required:
    "This demo has no Claude credit of its own right now. To talk to the agent, enter your own Claude API key below.",
  key_rejected: "The Claude API did not accept this key. Check it and try again.",
  budget_spent:
    "Today's demo budget is used up. You can watch the recorded demo, or talk to the agent on your own Claude API key.",
};

export const ENDINGS: Record<EndReason, string> = {
  user: "Call ended.",
  idle: "The call ended after a period of silence.",
  duration: "The call reached its time limit and ended.",
  turns: "The call reached its limit of turns and ended.",
  budget: "Today's demo budget is used up, so the call ended.",
  crm_unreachable: "The CRM demo could not be reached, so the call ended. Please try again later.",
  error: "Something went wrong and the call ended.",
};

export const CONNECTION_LOST = "The connection to the server was lost.";
