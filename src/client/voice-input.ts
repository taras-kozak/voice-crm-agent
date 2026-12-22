// What the page does with the words the recognizer hears: drop the agent's own echo, stop the
// agent when the user talks over it, show the words and send the final ones to the server.
import type { ClientMessage } from "../server/protocol.ts";
import {
  ECHO_SPAN_MS,
  interruptsAgent,
  isShortAnswer,
  userWords,
  userWordsRecorded,
  type AgentSpeech,
} from "./echo-guard.ts";
import type { Speaker } from "./speaker.ts";
import type { Transcript, TranscriptLine } from "./transcript.ts";

/** The server takes no longer `user_text` (`MAX_USER_TEXT` in the protocol). */
const MAX_SPOKEN_TEXT = 1000;
/** While the user speaks the server hears about it this often, not on every result. */
const ACTIVITY_EVERY_MS = 500;
/** The recognizer notices a word this long after it was said, at most. */
const RECOGNIZER_DELAY_MS = 1500;
/** The recognizer ends an utterance after a silence: the next one may begin within this. */
const SILENCE_MS = 300;
/**
 * The recognizer ends a result at every pause. The user who tells everything at once goes on
 * after it: the agent gets the whole only once they said nothing more for this long.
 */
const TURN_END_MS = 700;
/** A turn is sent before its recording gets too long to be written down. */
const LONGEST_TURN_MS = 25_000;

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
  /** A better text of what was said since this moment; undefined when there is no recording. */
  recordedText(from: number): Promise<string | undefined> | undefined;
}

/** What the user is saying, over one or more final results. */
interface Turn {
  line: TranscriptLine;
  words: string;
  /** When it began, for its recording. */
  from: number;
  /** What the agent had said by then. */
  agent: AgentSpeech;
}

/** Words on their way to the server. */
interface Utterance {
  line: TranscriptLine;
  /** As the browser heard them. */
  heard: string;
  /** Undefined while the recording is being written down; "" when it held only the agent. */
  words: string | undefined;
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
  /** When the last utterance ended: the next recording does not repeat it. */
  private utteranceEnd = 0;
  private turn: Turn | undefined;
  private turnEnd: ReturnType<typeof setTimeout> | undefined;
  /** In the order they were said: a quick "yes" does not overtake the correction before it. */
  private outgoing: Utterance[] = [];
  private waiting: ReturnType<typeof setInterval> | undefined;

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
    // The user goes on: what they said before the pause waits for the rest.
    clearTimeout(this.turnEnd);
    if (this.turn !== undefined) {
      this.turn.line.setText(`${this.turn.words} ${words}`);
    } else if (this.pending === undefined) {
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
    const agent = this.agentSpeech();
    const words = userWords(text, agent);
    const from = this.recordingStart();
    this.utteranceEnd = performance.now();
    if (words === "") {
      // Only the agent's echo: what the user said before it still goes on its way.
      this.awaitTurnEnd();
      return;
    }
    this.bargeIn();
    if (this.turn === undefined) {
      const line = this.pending ?? this.deps.transcript.add("user", words);
      this.pending = undefined;
      this.turn = { line, words, from, agent };
    } else {
      this.turn.words = `${this.turn.words} ${words}`;
    }
    this.turn.line.setText(this.turn.words);
    this.turn.line.setPending(true);
    if (
      isShortAnswer(this.turn.words) ||
      performance.now() - this.turn.from > LONGEST_TURN_MS ||
      this.turn.words.length > MAX_SPOKEN_TEXT
    ) {
      this.finishTurn();
    } else {
      this.awaitTurnEnd();
    }
  }

  /** The user said nothing more for a moment, or cannot: what they said goes on its way. */
  finishTurn(): void {
    clearTimeout(this.turnEnd);
    const turn = this.turn;
    if (turn === undefined) {
      return;
    }
    this.turn = undefined;
    const { line, words, from, agent } = turn;
    const recorded = isShortAnswer(words) ? undefined : this.deps.recordedText(from);
    const utterance: Utterance = {
      line,
      heard: words,
      words: recorded === undefined ? words : undefined,
    };
    this.outgoing.push(utterance);
    recorded
      ?.then((better) => {
        utterance.words ??= better === undefined ? words : userWordsRecorded(better, words, agent);
        this.sendReady();
      })
      .catch(() => undefined);
    this.sendReady();
  }

  /** A typed line comes next: what was said before it goes first, as the browser heard it. */
  sendNow(): void {
    this.finishTurn();
    for (const utterance of this.outgoing) {
      utterance.words ??= utterance.heard;
    }
    this.sendReady();
  }

  private awaitTurnEnd(): void {
    clearTimeout(this.turnEnd);
    if (this.turn !== undefined) {
      this.turnEnd = setTimeout(() => {
        this.finishTurn();
      }, TURN_END_MS);
      this.reportWaiting();
    }
  }

  /** Sends what is ready, up to the first utterance that still waits for its text. */
  private sendReady(): void {
    while (this.outgoing[0]?.words !== undefined) {
      const { line, words } = this.outgoing[0];
      this.outgoing.shift();
      if (words === "") {
        line.remove();
      } else {
        const sent = withinLimit(words);
        // The line shows what the agent receives, and that something is missing.
        line.setText(sent === words ? words : `${sent}…`);
        line.setPending(false);
        this.deps.send({ type: "user_text", text: sent });
      }
    }
    this.reportWaiting();
  }

  /** The server learns that words are on their way: it would go on without them. */
  private reportWaiting(): void {
    if (this.outgoing.length === 0 && this.turn === undefined) {
      clearInterval(this.waiting);
      this.waiting = undefined;
    } else {
      this.waiting ??= setInterval(() => {
        this.deps.send({ type: "activity" });
      }, ACTIVITY_EVERY_MS);
    }
  }

  /** Not before the end of the agent's last sentence when the user began after it. */
  private recordingStart(): number {
    const heardAt = this.heardSince ?? performance.now() - RECOGNIZER_DELAY_MS;
    const agentEnd = this.ended.findLast((sentence) => sentence.at <= heardAt)?.at ?? 0;
    return Math.max(heardAt - RECOGNIZER_DELAY_MS, this.utteranceEnd - SILENCE_MS, agentEnd);
  }

  /** The recognizer ended a run or was stopped: words that never became final are taken back. */
  runEnded(): void {
    this.heardSince = undefined;
    this.dropPending();
  }

  private dropPending(): void {
    this.pending?.remove();
    this.pending = undefined;
    // What is final of the turn stays.
    this.turn?.line.setText(this.turn.words);
    this.awaitTurnEnd();
  }

  /** The server takes no more words: those that did not reach it are taken back. */
  dropAll(): void {
    this.turn?.line.remove();
    this.turn = undefined;
    clearTimeout(this.turnEnd);
    this.dropPending();
    for (const { line } of this.outgoing) {
      line.remove();
    }
    this.outgoing = [];
    this.sendReady();
  }

  /** A new call starts with nothing remembered from the last one. */
  reset(): void {
    this.dropAll();
    this.utteranceEnd = 0;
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
