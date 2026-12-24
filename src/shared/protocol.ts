// Every message that crosses the call's WebSocket, in both directions. Messages from the page
// are parsed with these schemas before anything else looks at them. Binary messages are not
// listed here: screen frames to the page, and the user's speech from it (`speech-audio.ts`).
// The page takes only types from here, so that the schemas and zod stay out of its bundle.
import { z } from "zod";

import { MAX_ACCESS_CODE_LENGTH, MAX_USER_TEXT, VISITOR_KEY_RULE } from "./message-limits.ts";

/** A WebSocket frame from the page may not be larger than this many bytes. */
export const MAX_FRAME_BYTES = 16 * 1024;

const spokenText = z.string().max(4000);

const clientMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("start_call"),
    /** The access code from the link's fragment. */
    code: z.string().max(MAX_ACCESS_CODE_LENGTH).optional(),
    /** The visitor's own Gemini API key: printable characters only, no spaces. */
    key: z
      .string()
      .min(VISITOR_KEY_RULE.minLength)
      .max(VISITOR_KEY_RULE.maxLength)
      .regex(VISITOR_KEY_RULE.pattern)
      .optional(),
  }),
  z.object({
    type: z.literal("user_text"),
    text: z.string().trim().min(1).max(MAX_USER_TEXT),
    /**
     * The words cannot be the agent's voice, returned by the microphone: the user typed them, or
     * they were heard when the agent had been silent for a while.
     */
    notEcho: z.boolean().optional(),
    /** How many of the call's messages the page had when the user began to say it (`resume.ts`). */
    received: z.int().min(0).optional(),
  }),
  /** The user started talking over the agent; `spoken` is the part of the sentence they heard. */
  z.object({ type: z.literal("interrupt"), spoken: spokenText, approximate: z.boolean() }),
  /** Speech recognition is hearing something: words are on their way. */
  z.object({ type: z.literal("activity") }),
  z.object({
    type: z.literal("speech_done"),
    id: z.string().min(1).max(40),
    complete: z.boolean(),
    spoken: spokenText,
    approximate: z.boolean(),
  }),
  /** The binary messages since the last one are an utterance: the page asks for its text. */
  z.object({ type: z.literal("transcribe"), id: z.string().min(1).max(40) }),
  z.object({ type: z.literal("frame_ack") }),
  /** Instead of `start_call`: the page returns to a call whose connection was cut. */
  z.object({
    type: z.literal("resume_call"),
    /** The secret from `call_started`. */
    call: z.string().min(1).max(64),
    /** How many of the call's messages the page received (`resume.ts` says which count). */
    received: z.int().min(0),
  }),
  /** Is the server still there? Answered with `pong`. */
  z.object({ type: z.literal("ping") }),
  z.object({ type: z.literal("end_call") }),
]);

export type ClientMessage = z.infer<typeof clientMessageSchema>;

export type EndReason =
  | "user"
  | "idle"
  | "duration"
  | "turns"
  | "budget"
  | "crm_unreachable"
  | "error";

/**
 * The form on the screen after an action: `new` was just opened and is another contact's, `open` was
 * changed, `closed` is gone. An action that tells nothing about it has no such field.
 */
export type FormState = "new" | "open" | "closed";

/** What a sentence is about, when the page has to know. */
export type SentenceTopic = "similar_contact";

export type ServerMessage =
  /**
   * The call passed the checks; the CRM is still opening and nothing is routed yet. `resume` is the
   * secret that gives the call back to the page after a cut connection.
   */
  | { type: "call_started"; resume: string }
  /** The page has its call back. `received`: how many of the page's messages arrived. */
  | { type: "call_resumed"; received: number }
  /** There is no call to return to. */
  | { type: "call_gone" }
  | { type: "pong" }
  /**
   * The CRM is open and the agent listens: from now on the page's text and interrupts count, and
   * it may send speech and ask for its text.
   */
  | { type: "call_open" }
  /** The text of an utterance; none when it could not be written down. */
  | { type: "transcribed"; id: string; text?: string }
  /** The link carries no access code, or a wrong one. */
  | { type: "denied" }
  | { type: "busy" }
  /** This address already has a call open. */
  | { type: "address_open" }
  /** This address has used its time for calls. */
  | { type: "address_time" }
  /** The server has no working key of its own: the visitor's is needed. */
  | { type: "key_required" }
  | { type: "key_rejected" }
  | { type: "budget_spent"; videoUrl?: string }
  /** A sentence to speak. The page answers with `speech_done` for the same id. */
  | { type: "say"; id: string; text: string; about?: SentenceTopic }
  /** A short line for the transcript about what the agent did on screen. */
  | { type: "action"; text: string; form?: FormState }
  /** The agent takes no more text or interrupts; it may still say goodbye before `call_ended`. */
  | { type: "call_ending" }
  | { type: "call_ended"; reason: EndReason }
  | { type: "error"; message: string };

/** The parsed message, or the reason it is ignored. Never throws. */
export function parseClientMessage(
  raw: string,
): { ok: true; message: ClientMessage } | { ok: false; type: string } {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, type: "not JSON" };
  }
  const parsed = clientMessageSchema.safeParse(json);
  if (parsed.success) {
    return { ok: true, message: parsed.data };
  }
  const type =
    typeof json === "object" && json !== null && "type" in json && typeof json.type === "string"
      ? json.type.slice(0, 40)
      : "unknown";
  return { ok: false, type };
}
