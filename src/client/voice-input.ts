// What the page does with the words the recognizer hears: drop the agent's own echo, stop the
// agent when the user talks over it, show the words and send the final ones to the server.
import type { ClientMessage } from "../server/protocol.ts";
import { ECHO_SPAN_MS, interruptsAgent, userWords, type AgentSpeech } from "./echo-guard.ts";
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
  private ended: { text: string; whole: string; at: number }[] = [];
  /** Whether a sentence was shown without a voice after the last of those. */
  private shownAfter = false;
  private activityAt = -ACTIVITY_EVERY_MS;
  /**
   * When the words being recognized now were first heard. The final result can come seconds
   * later: what the agent said is compared with this moment, not with that one.
   */
  private heardSince: number | undefined;

  constructor(deps: VoiceInputDeps) {
    this.deps = deps;
  }

  /** The agent's voice stopped after these words: its echo may still arrive. */
  sentenceEnded(spoken: string, whole: string): void {
    if (spoken !== "") {
      const now = performance.now();
      this.ended = this.ended.filter((sentence) => now - sentence.at <= ECHO_SPAN_MS);
      this.ended.push({ text: spoken, whole, at: now });
      this.shownAfter = false;
    }
  }

  /** A sentence was only shown: it has no echo, but the one before it is no longer the last. */
  sentenceShown(): void {
    this.shownAfter = true;
  }

  /** All the words still being recognized; none when the recognizer took them back. */
  interim(text: string): void {
    const now = performance.now();
    this.heardSince = text === "" ? undefined : (this.heardSince ?? now);
    if (!this.deps.listening()) {
      return;
    }
    const agent = this.agentSpeech();
    const words = userWords(text, agent);
    if (words === "") {
      // What an earlier version of these words showed is not the user's either.
      this.dropPending();
      return;
    }
    if (this.deps.speaker.speaking && !interruptsAgent(words, agent)) {
      // A line that shows an earlier version of these words is out of date.
      this.dropPending();
      return;
    }
    this.bargeIn();
    if (now - this.activityAt >= ACTIVITY_EVERY_MS) {
      this.activityAt = now;
      this.deps.send({ type: "activity" });
    }
    if (this.pending === undefined) {
      this.pending = this.deps.transcript.add("user", words);
      this.pending.setPending(true);
    } else {
      this.pending.setText(words);
    }
  }

  final(text: string): void {
    if (!this.deps.listening()) {
      return;
    }
    // `heardSince` stays: one event can bring two finals, and an interim result follows them.
    const words = userWords(text, this.agentSpeech());
    if (words === "") {
      return;
    }
    this.bargeIn();
    const line = this.pending ?? this.deps.transcript.add("user", words);
    this.pending = undefined;
    const sent = withinLimit(words);
    // The line shows what the agent receives, and that something is missing.
    line.setText(sent === words ? words : `${sent}…`);
    line.setPending(false);
    this.deps.send({ type: "user_text", text: sent });
  }

  /** The recognizer ended a run or was stopped: words that never became final are taken back. */
  runEnded(): void {
    this.heardSince = undefined;
    this.dropPending();
  }

  private dropPending(): void {
    this.pending?.remove();
    this.pending = undefined;
  }

  /** A new call starts with nothing remembered from the last one. */
  reset(): void {
    this.dropPending();
    this.heardSince = undefined;
    this.ended = [];
    this.shownAfter = false;
  }

  private bargeIn(): void {
    if (this.deps.speaker.speaking) {
      this.deps.interrupt();
    }
  }

  /** What the agent said, as seen when the words being recognized were first heard. */
  private agentSpeech(): AgentSpeech {
    const since = this.heardSince ?? performance.now();
    return {
      speaking: this.deps.speaker.current,
      ended: this.ended.map(({ text, whole, at }) => ({
        text,
        whole,
        agoMs: Math.max(0, since - at),
      })),
      shownAfter: this.shownAfter,
    };
  }
}
