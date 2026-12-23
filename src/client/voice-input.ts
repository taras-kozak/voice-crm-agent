// What the page does with the words the recognizer hears: drop the agent's own echo, stop the
// agent when the user talks over it, show the words and send the final ones to the server.
import { permits } from "../server/agent/save-gate.ts";
import type { ClientMessage } from "../server/protocol.ts";
import {
  ECHO_SPAN_MS,
  interruptsAgent,
  isShortAnswer,
  isSilent,
  RECORDING_LEAD_MS,
  tokensOf,
  userWords,
  userWordsBegunInSilence,
  userWordsRecorded,
  type AgentSpeech,
} from "./echo-guard.ts";
import type { Speaker } from "./speaker.ts";
import type { Transcript, TranscriptLine } from "./transcript.ts";

/** The server takes no longer `user_text` (`MAX_USER_TEXT` in the protocol). */
const MAX_SPOKEN_TEXT = 1000;
/** While the user speaks the server hears about it this often, not on every result. */
const ACTIVITY_EVERY_MS = 500;
/** The recognizer ends an utterance after a silence: the next one may begin within this. */
const SILENCE_MS = 300;
/** One word heard before the agent's voice can be a noise: its echo may follow in the result. */
const MIN_WORDS_BEFORE_ECHO = 2;

/** The words that fit into one message, cut after a whole word. */
function withinLimit(text: string): string {
  if (text.length <= MAX_SPOKEN_TEXT) {
    return text;
  }
  const end = text.lastIndexOf(" ", MAX_SPOKEN_TEXT);
  return text.slice(0, end > 0 ? end : MAX_SPOKEN_TEXT);
}

/**
 * Whether both begin with the same words, as far as the shorter one goes. The last known word may
 * have been written before it was said to its end ("test" for "Testenko").
 */
function beginAlike(tokens: string[], known: string[]): boolean {
  const bare = (token: string) => token.toLowerCase().replaceAll(/[^\p{L}\p{N}]/gu, "");
  const settled = known.length > MIN_WORDS_BEFORE_ECHO ? known.slice(0, -1) : known;
  return settled.every((word, at) => {
    const token = tokens[at];
    return token === undefined || bare(token) === bare(word);
  });
}

export interface VoiceInputDeps {
  speaker: Speaker;
  transcript: Transcript;
  /** Whether the server takes the user's words now. */
  listening(): boolean;
  /** The page's one interrupt path: stops speech and tells the server what was heard. */
  interrupt(): void;
  send(message: ClientMessage): void;
  /**
   * A better text of what was said since this moment; undefined when there is no recording. When
   * there is one, `beforeSending` runs ahead of it: audio on a slow line holds up what follows.
   */
  recordedText(from: number, beforeSending: () => void): Promise<string | undefined> | undefined;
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
  /** When the last utterance became final: the next recording does not repeat it. */
  private utteranceEnd = 0;
  /** In the order they were said: a quick "yes" does not overtake the correction before it. */
  private outgoing: Utterance[] = [];
  /** Recorded in the result being handled: a second final in it is in the same recording. */
  private justRecorded: Utterance | undefined;
  private waiting: ReturnType<typeof setInterval> | undefined;
  /** Whether the last message the server got permits a save: one on it can still be on its way. */
  private permitted = false;
  /**
   * The words being recognized, as they were while no voice of the agent could be heard. They
   * stay the user's when a sentence of the agent that begins later repeats them.
   */
  private heardInSilence: string[] = [];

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
  interim(text: string, heardAt: number): void {
    const now = performance.now();
    this.justRecorded = undefined;
    this.heardSince = text === "" ? undefined : heardAt;
    if (text === "") {
      this.heardInSilence = [];
    }
    if (!this.deps.listening()) {
      return;
    }
    const agent = this.agentSpeech();
    const beganInSilence = this.beganInSilence(text);
    const words = this.wordsOfUser(text, agent);
    if (isSilent(agent)) {
      this.heardInSilence = tokensOf(text);
    } else if (!beganInSilence) {
      this.heardInSilence = [];
    }
    if (words === "") {
      // What an earlier version of these words showed is not the user's either.
      this.dropPending();
      return;
    }
    if (!this.deps.speaker.speaking || interruptsAgent(words, agent)) {
      this.bargeIn();
    } else if (!beganInSilence) {
      // A line that shows an earlier version of these words is out of date.
      this.dropPending();
      return;
    }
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

  final(text: string, heardAt: number | undefined): void {
    this.heardSince = heardAt;
    if (!this.deps.listening()) {
      return;
    }
    const agent = this.agentSpeech();
    const known = this.knownWords(text, agent);
    const words = this.wordsOfUser(text, agent);
    const from = this.recordingStart();
    // The recognizer can end the words part by part: the next result goes on after this one.
    this.heardInSilence = this.beganInSilence(text)
      ? this.heardInSilence.slice(tokensOf(text).length)
      : [];
    if (words === "") {
      return;
    }
    const { speaking } = this.deps.speaker;
    this.bargeIn();
    if (this.justRecorded !== undefined) {
      this.justRecorded.heard += ` ${words}`;
      this.justRecorded.line.setText(this.justRecorded.heard);
      return;
    }
    const line = this.pending ?? this.deps.transcript.add("user", words);
    this.pending = undefined;
    const short = isShortAnswer(words);
    const recorded =
      short || from === undefined
        ? undefined
        : this.deps.recordedText(from, () => {
            if (!speaking) {
              this.holdSave();
            }
          });
    if (!short) {
      this.utteranceEnd = performance.now();
    }
    const utterance: Utterance = {
      line,
      heard: words,
      words: recorded === undefined ? words : undefined,
    };
    this.outgoing.push(utterance);
    if (recorded !== undefined) {
      this.justRecorded = utterance;
      line.setText(words);
      line.setPending(true);
      recorded
        .then((better) => {
          const { heard } = utterance;
          utterance.words ??=
            better === undefined ? heard : userWordsRecorded(better, heard, agent, known);
          this.sendReady();
        })
        .catch(() => undefined);
    }
    this.sendReady();
  }

  /** A typed line. What was said before it goes first. */
  sendTyped(text: string): void {
    this.sendNow();
    this.deps.transcript.add("user", text);
    this.sendText(text);
  }

  private sendText(text: string): void {
    // After any other message the server refuses to save on the permission before it.
    this.permitted = permits(text);
    this.deps.send({ type: "user_text", text });
  }

  /**
   * Words are on their way that can take back an earlier "yes": the save on it must not overtake
   * them. Without such a "yes" the agent goes on, since the words can still turn out to be its own.
   */
  private holdSave(): void {
    if (this.permitted) {
      this.deps.send({ type: "interrupt", spoken: "", approximate: false });
    }
  }

  /** Something the user does now comes after what they said: that goes first, as it is. */
  sendNow(): void {
    for (const utterance of this.outgoing) {
      utterance.words ??= utterance.heard;
    }
    this.sendReady();
  }

  /** Sends what is ready, up to the first utterance that still waits for its text. */
  private sendReady(): void {
    let sentAny = false;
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
        this.sendText(sent);
        sentAny = true;
      }
    }
    if (this.outgoing.length === 0) {
      clearInterval(this.waiting);
      this.waiting = undefined;
    } else {
      if (sentAny) {
        this.holdSave();
      }
      // The server learns that words are on their way: it would go on without them.
      this.waiting ??= setInterval(() => {
        this.deps.send({ type: "activity" });
      }, ACTIVITY_EVERY_MS);
    }
  }

  /**
   * Not before the end of the agent's last sentence when the user began after it. Undefined when a
   * recording could lack the first words: it is not known when they were heard, or they were heard
   * before the last utterance became final.
   */
  private recordingStart(): number | undefined {
    const heardAt = this.heardSince;
    if (heardAt === undefined || heardAt < this.utteranceEnd) {
      return undefined;
    }
    const agentEnd = this.ended.findLast((sentence) => sentence.at <= heardAt)?.at ?? 0;
    return Math.max(heardAt - RECORDING_LEAD_MS, this.utteranceEnd - SILENCE_MS, agentEnd);
  }

  /** The recognizer ended a run or was stopped: words that never became final are taken back. */
  runEnded(): void {
    this.heardSince = undefined;
    this.heardInSilence = [];
    this.dropPending();
  }

  private dropPending(): void {
    this.pending?.remove();
    this.pending = undefined;
  }

  /** The server takes no more words: those that did not reach it are taken back. */
  dropAll(): void {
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
    this.permitted = false;
    this.heardSince = undefined;
    this.heardInSilence = [];
    this.ended = [];
    this.shownAfter = false;
  }

  private bargeIn(): void {
    if (this.deps.speaker.speaking) {
      this.deps.interrupt();
    }
  }

  /** Whether the result begins with words that were heard before the agent's voice. */
  private beganInSilence(text: string): boolean {
    const known = this.heardInSilence;
    const tokens = tokensOf(text);
    const goesOn = tokens.length > known.length;
    return (
      known.length >= (goesOn ? MIN_WORDS_BEFORE_ECHO : 1) &&
      tokens.length > 0 &&
      beginAlike(tokens, known)
    );
  }

  /** How many words at the start of a result stay the user's, whatever the agent says now. */
  private knownWords(text: string, agent: AgentSpeech): number {
    return !isSilent(agent) && this.beganInSilence(text) ? this.heardInSilence.length : 0;
  }

  private wordsOfUser(text: string, agent: AgentSpeech): string {
    const known = this.knownWords(text, agent);
    return known === 0 ? userWords(text, agent) : userWordsBegunInSilence(text, known, agent);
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
