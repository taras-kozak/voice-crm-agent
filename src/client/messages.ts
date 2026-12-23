// What the page tells the user about the server's answers, in plain words.
import type { EndReason, ServerMessage } from "../server/protocol.ts";
import type { ModelProvider } from "../server/start-call-limits.ts";

type Refusal = Extract<
  ServerMessage["type"],
  "denied" | "busy" | "key_required" | "key_rejected" | "budget_spent"
>;

export const REFUSALS: Record<Refusal, string> = {
  denied:
    "This link is incomplete, so the call cannot start. The full link, with its access code, is in the application.",
  busy: "Every place for a call is taken right now. If you just ended a call, try again in a few seconds; otherwise in a few minutes.",
  key_required:
    "This demo has no model credit of its own right now. To talk to the agent, choose Claude or Gemini below and enter your own API key.",
  key_rejected:
    "This key was not accepted. Check the key, its account and the model chosen above it. A new key can take a minute to work.",
  budget_spent:
    "Today's demo budget is used up. You can talk to the agent on your own Claude or Gemini API key.",
};

/** Instead of `REFUSALS.budget_spent` when the page shows the link to the video. */
export const BUDGET_SPENT_WITH_VIDEO =
  "Today's demo budget is used up. You can watch the recorded demo, or talk to the agent on your own Claude or Gemini API key.";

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

export const NO_ANSWER =
  "The server did not answer, so the call could not start. Please try again in a moment.";

export const NOT_SECURE =
  "This page was opened without HTTPS, so it does not send the access code or a key. Open the https:// link instead.";

export const KEY_MALFORMED =
  "This does not look like an API key. Check that the whole key is pasted and try again.";

/** By the provider the key looks like. */
export const KEY_OF_OTHER_PROVIDER: Record<ModelProvider, string> = {
  claude: "This is a Claude key, but Gemini is chosen. Choose Claude, or enter a Gemini key.",
  gemini: "This is a Gemini key, but Claude is chosen. Choose Gemini, or enter a Claude key.",
};

/** What the line next to the microphone says in each state where it is not simply on. */
export const MICROPHONE = {
  opening: "The microphone is opening. Wait a moment before you speak.",
  unsupported:
    "This browser has no speech recognition. Use Chrome or Edge to talk, or type instead.",
  blocked:
    "The microphone is blocked for this page. Allow it in the browser's site settings and press Microphone, or type instead.",
  no_microphone: "No microphone was found. Connect one and press Microphone, or type instead.",
  failing: "Speech recognition keeps stopping. Press Microphone to try again, or type instead.",
  off: "The microphone is off. Press Microphone to talk again, or type instead.",
} as const;
