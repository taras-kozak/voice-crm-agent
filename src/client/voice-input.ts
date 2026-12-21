// What the page does with the words the recognizer hears: drop the agent's own echo, stop the
// agent when the user talks over it, show the words and send the final ones to the server.
import type { ClientMessage } from "../server/protocol.ts";
import { isEcho } from "./echo-guard.ts";
import type { Speaker } from "./speaker.ts";
import type { Transcript, TranscriptLine } from "./transcript.ts";

/** The server takes no longer `user_text` (`MAX_USER_TEXT` in the protocol). */
const MAX_SPOKEN_TEXT = 1000;
/** While the user speaks the server hears about it this often, not on every result. */
const ACTIVITY_EVERY_MS = 500;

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
  private ended: { text: string; at: number } | undefined;
  private activityAt = -ACTIVITY_EVERY_MS;

  constructor(deps: VoiceInputDeps) {
    this.deps = deps;
  }

  /** The agent's voice stopped after these words: its echo may still arrive. */
  sentenceEnded(spoken: string): void {
    if (spoken !== "") {
      this.ended = { text: spoken, at: performance.now() };
    }
  }

  interim(text: string): void {
    if (!this.deps.listening() || this.isEcho(text)) {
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
    line.setText(text);
    line.setPending(false);
    this.deps.send({ type: "user_text", text: text.slice(0, MAX_SPOKEN_TEXT) });
  }

  /** Words that were shown and never became final are taken back. */
  dropPending(): void {
    this.pending?.remove();
    this.pending = undefined;
  }

  /** A new call starts with nothing remembered from the last one. */
  reset(): void {
    this.dropPending();
    this.ended = undefined;
  }

  private bargeIn(): void {
    if (this.deps.speaker.speaking) {
      this.deps.interrupt();
    }
  }

  private isEcho(text: string): boolean {
    return isEcho(text, {
      speaking: this.deps.speaker.current,
      ended:
        this.ended === undefined
          ? undefined
          : { text: this.ended.text, agoMs: performance.now() - this.ended.at },
    });
  }
}
