// What the page tells the user about the server's answers, in plain words.
import type { EndReason, ServerMessage } from "../shared/protocol.ts";

type Refusal = Extract<
  ServerMessage["type"],
  | "denied"
  | "busy"
  | "address_open"
  | "address_time"
  | "key_required"
  | "key_rejected"
  | "budget_spent"
>;

export const REFUSALS: Record<Refusal, string> = {
  denied:
    "This link is incomplete, so the call cannot start. The full link, with its access code, is in the application.",
  busy: "Every place for a call is taken right now. If you just ended a call, try again in a few seconds; otherwise in a few minutes.",
  address_open:
    "A call from your network is already open, and each network gets one at a time. If you just ended a call or lost the connection, try again in a minute.",
  address_time:
    "Your network has used its half hour of calls within the last hour. The limit lets others try the demo too. Please try again later.",
  key_required:
    "This demo has no model credit of its own right now. To talk to the agent, enter your own Gemini API key below.",
  key_rejected:
    "This key was not accepted. Check the key and its account. A new key can take a minute to work.",
  budget_spent:
    "Today's demo budget is used up. You can talk to the agent on your own Gemini API key.",
};

/** Instead of `REFUSALS.budget_spent` when the page shows the link to the video. */
export const BUDGET_SPENT_WITH_VIDEO =
  "Today's demo budget is used up. You can watch the recorded demo, or talk to the agent on your own Gemini API key.";

export const ENDINGS: Record<EndReason, string> = {
  user: "Call ended.",
  idle: "The call was closed because nobody spoke for a while, so that others can use its place. Press Start call to begin a new one.",
  duration:
    "The call reached its time limit and was closed, so that others can use its place. Press Start call to begin a new one.",
  turns: "The call reached its limit of turns and ended.",
  budget: "Today's demo budget is used up, so the call ended.",
  crm_unreachable: "The CRM demo could not be reached, so the call ended. Please try again later.",
  error: "Something went wrong and the call ended.",
};

export const CONNECTION_LOST = "The connection to the server was lost.";

/** While the page tries to return to the call. */
export const RECONNECTING =
  "The connection was lost. Reconnecting… The call goes on when it is back.";

export const NO_ANSWER =
  "The server did not answer, so the call could not start. Please try again in a moment.";

export const NOT_SECURE =
  "This page was opened without HTTPS, so it does not send the access code or a key. Open the https:// link instead.";

export const KEY_MALFORMED =
  "This does not look like a Gemini API key. Check that the whole key is pasted and try again.";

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
