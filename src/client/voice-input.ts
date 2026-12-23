// What the page does with the words the recognizer hears: drop the agent's own echo, stop the
// agent when the user talks over it, show the words and send the final ones to the server.
import { permits } from "../server/agent/save-gate.ts";
import type { ClientMessage } from "../server/protocol.ts";
import {
  beginsAsEcho,
  ECHO_SPAN_MS,
  interruptsAgent,
  isSilent,
  userWords,
  type AgentSpeech,
} from "./echo-guard.ts";
import type { Speaker } from "./speaker.ts";
import type { Transcript, TranscriptLine } from "./transcript.ts";

/** The server takes no longer `user_text` (`MAX_USER_TEXT` in the protocol). */
const MAX_SPOKEN_TEXT = 1000;
/** While the user speaks the server hears about it this often, not on every result. */
const ACTIVITY_EVERY_MS = 500;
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

function tokensOf(text: string): string[] {
  return text.split(/\s+/).filter((token) => token !== "");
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

  final(text: string, heardAt: number): void {
    this.heardSince = heardAt;
    if (!this.deps.listening()) {
      return;
    }
    const words = this.wordsOfUser(text, this.agentSpeech());
    // The recognizer can end the words part by part: the next result goes on after this one.
    this.heardInSilence = this.beganInSilence(text)
      ? this.heardInSilence.slice(tokensOf(text).length)
      : [];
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
    this.heardInSilence = [];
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

  /**
   * The user's own words in a result. Those heard before the agent's voice are not its echo, and
   * neither is what follows them, unless it begins like a sentence of the agent: "save it but
   * change the last name" must not become "save it".
   */
  private wordsOfUser(text: string, agent: AgentSpeech): string {
    if (isSilent(agent) || !this.beganInSilence(text)) {
      return userWords(text, agent);
    }
    const tokens = tokensOf(text);
    const rest = tokens.slice(this.heardInSilence.length).join(" ");
    if (!beginsAsEcho(rest, agent)) {
      return text;
    }
    const known = tokens.slice(0, this.heardInSilence.length);
    const words = [...known, ...tokensOf(userWords(rest, agent))].join(" ");
    // The Save check has to see what came with the permission: it can be a correction.
    return permits(words) ? text : words;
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
