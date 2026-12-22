// What the page does with the words the recognizer hears: drop the agent's own echo, stop the
// agent when the user talks over it, show the words and send the final ones to the server.
import type { ClientMessage } from "../server/protocol.ts";
import { ECHO_SPAN_MS, isEcho } from "./echo-guard.ts";
import type { Speaker } from "./speaker.ts";
import type { Transcript, TranscriptLine } from "./transcript.ts";

/** The server takes no longer `user_text` (`MAX_USER_TEXT` in the protocol). */
const MAX_SPOKEN_TEXT = 1000;
/** While the user speaks the server hears about it this often, not on every result. */
const ACTIVITY_EVERY_MS = 500;

/** The words that fit into one message, cut after a whole word. */
function withinLimit(text: string): string {
  if (text.length <= MAX_SPOKEN_TEXT) {
    return text;
  }
  const end = text.lastIndexOf(" ", MAX_SPOKEN_TEXT);
  return text.slice(0, end > 0 ? end : MAX_SPOKEN_TEXT);
}

export interface VoiceInputDeps {
  speaker: Speaker;
  transcript: Transcript;
  /** Whether the server takes the user's words now. */
  listening(): boolean;
  /** The page's one interrupt path: stops speech and tells the server what was heard. */
  interrupt(): void;
  send(message: ClientMessage): void;
}

export class VoiceInput {
  private readonly deps: VoiceInputDeps;
  /** The line that shows words still being recognized. */
  private pending: TranscriptLine | undefined;
  /** The sentences whose echo may still arrive, the last one at the end. */
  private ended: { text: string; at: number }[] = [];
  /** Whether a sentence was shown without a voice after the last of those. */
  private shownAfter = false;
  private activityAt = -ACTIVITY_EVERY_MS;

  constructor(deps: VoiceInputDeps) {
    this.deps = deps;
  }

  /** The agent's voice stopped after these words: its echo may still arrive. */
  sentenceEnded(spoken: string): void {
    if (spoken !== "") {
      const now = performance.now();
      this.ended = this.ended.filter((sentence) => now - sentence.at <= ECHO_SPAN_MS);
      this.ended.push({ text: spoken, at: now });
      this.shownAfter = false;
    }
  }

  /** A sentence was only shown: it has no echo, but the one before it is no longer the last. */
  sentenceShown(): void {
    this.shownAfter = true;
  }

  /** All the words still being recognized; none when the recognizer took them back. */
  interim(text: string): void {
    if (!this.deps.listening()) {
      return;
    }
    if (text === "" || this.isEcho(text)) {
      // What an earlier version of these words showed is not the user's either.
      this.dropPending();
      return;
    }
    this.bargeIn();
    const now = performance.now();
    if (now - this.activityAt >= ACTIVITY_EVERY_MS) {
      this.activityAt = now;
      this.deps.send({ type: "activity" });
    }
    if (this.pending === undefined) {
      this.pending = this.deps.transcript.add("user", text);
      this.pending.setPending(true);
    } else {
      this.pending.setText(text);
    }
  }

  final(text: string): void {
    if (!this.deps.listening() || this.isEcho(text)) {
      return;
    }
    this.bargeIn();
    const line = this.pending ?? this.deps.transcript.add("user", text);
    this.pending = undefined;
    const sent = withinLimit(text);
    // The line shows what the agent receives, and that something is missing.
    line.setText(sent === text ? text : `${sent}…`);
    line.setPending(false);
    this.deps.send({ type: "user_text", text: sent });
  }

  /** Words that were shown and never became final are taken back. */
  dropPending(): void {
    this.pending?.remove();
    this.pending = undefined;
  }

  /** A new call starts with nothing remembered from the last one. */
  reset(): void {
    this.dropPending();
    this.ended = [];
    this.shownAfter = false;
  }

  private bargeIn(): void {
    if (this.deps.speaker.speaking) {
      this.deps.interrupt();
    }
  }

  private isEcho(text: string): boolean {
    return isEcho(text, {
      speaking: this.deps.speaker.current,
      ended: this.ended.map(({ text: spoken, at }) => ({
        text: spoken,
        agoMs: performance.now() - at,
      })),
      shownAfter: this.shownAfter,
    });
  }
}
