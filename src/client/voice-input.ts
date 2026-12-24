// What the page does with the words the recognizer hears: drop the agent's own echo, stop the
// agent when the user talks over it, show the words and send the final ones to the server.
import { MAX_USER_TEXT } from "../shared/message-limits.ts";
import type { ClientMessage, FormState } from "../shared/protocol.ts";
import {
  ECHO_SPAN_MS,
  ECHO_TAIL_MS,
  interruptsAgent,
  isRequestOfUser,
  isShortAnswer,
  isSilent,
  isSurelyEcho,
  RECORDING_LEAD_MS,
  refuses,
  tokensOf,
  type AgentSpeech,
  userWords,
  userWordsBegunInSilence,
  userWordsRecorded,
  withoutNextSentences,
  canSave,
} from "./echo-guard.ts";
import type { Speaker } from "./speaker.ts";
import { alignTaken, countRecorded } from "./taken-words.ts";
import type { Transcript, TranscriptLine } from "./transcript.ts";

/** While the user speaks the server hears about it this often, not on every result. */
const ACTIVITY_EVERY_MS = 500;
/** The recognizer ends an utterance after a silence: the next one may begin within this. */
const SILENCE_MS = 300;
/** The user who said nothing more for this long is done: people stop to think for a second. */
const TURN_END_MS = 1500;
/** After "her email is" or "anna@" the rest is still to come: the page waits longer for it. */
const UNFINISHED_TURN_END_MS = 2500;
/** After this much silence the recording is written down already: the user is probably done. */
const DRAFT_AFTER_MS = 1200;
const MAX_DRAFTS = 2;
/** Words that changed this recently may still change. */
const WORDS_SETTLE_MS = 200;
/** The recognizer writes most words down this soon after they were said. */
const LATE_WORDS_MS = 1000;
const TICK_MS = 100;
/** Words a sentence rarely ends with. */
const UNFINISHED =
  /(?:\b(?:and|or|but|with|for|to|of|at|dot|is|are|the|a|an|my|her|his|their|name|email|called|add|change)|@)$/iu;
/** A turn is sent before its recording gets too long to be written down. */
const LONGEST_TURN_MS = 25_000;
/** And before it fills a message: its recording's text can be longer than the browser's. */
const LONGEST_TURN_TEXT = 900;
/** A "yes, save it" with no text of its recording waits this long for the browser to end it. */
const PERMISSION_END_MS = 2000;
/** One word heard before the agent's voice can be a noise: its echo may follow in the result. */
const MIN_WORDS_BEFORE_ECHO = 2;

/** The words that fit into one message, cut after a whole word. */
function withinLimit(text: string): string {
  if (text.length <= MAX_USER_TEXT) {
    return text;
  }
  const end = text.lastIndexOf(" ", MAX_USER_TEXT);
  return text.slice(0, end > 0 ? end : MAX_USER_TEXT);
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

function countWords(text: string): number {
  return tokensOf(text).length;
}

function join(first: string, second: string): string {
  return first === "" || second === "" ? first + second : `${first} ${second}`;
}

function wordsOfTurn(turn: Turn): string {
  return join(turn.final, turn.interim);
}

export interface VoiceInputDeps {
  speaker: Speaker;
  transcript: Transcript;
  /** Whether the server takes the user's words now. */
  listening(): boolean;
  /** The page's one interrupt path: stops speech and tells the server what was heard. */
  interrupt(): void;
  send(message: ClientMessage): void;
  /** How many of the call's messages the page has now. */
  received(): number;
  /**
   * A better text of what was said since this moment; undefined when there is no recording. When
   * there is one, `beforeSending` runs ahead of it: audio on a slow line holds up what follows.
   */
  recordedText(from: number, beforeSending: () => void): Promise<string | undefined> | undefined;
  /** Whether the page records the microphone. */
  recording(): boolean;
  /** When the microphone last heard a sound; undefined when it heard none, or is not recorded. */
  lastSound(): number | undefined;
  /** Whether the agent's voice is taken out of the microphone. */
  hearsOnlyUser(): boolean;
}

/** Whether a turn is sent though the user still speaks. */
function isFull(turn: Turn): boolean {
  return (
    performance.now() - turn.from > LONGEST_TURN_MS || wordsOfTurn(turn).length > LONGEST_TURN_TEXT
  );
}

/** What the user is saying, over one or more results of the recognizer. */
interface Turn {
  line: TranscriptLine;
  /** The words that no longer change, and those that still may. */
  final: string;
  interim: string;
  changedAt: number;
  /** How many words it holds. */
  count: number;
  /** When it last got words though the microphone heard nothing: a voice can be that quiet. */
  saidAt: number;
  /** When it began, for its recording. */
  from: number;
  /** How many of the call's messages the page had then: the user knew of no later ones. */
  received: number;
  /** Whether a recording could lack its first words: it is not known when they were said. */
  lacksStart: boolean;
  /** What the agent had said by the first final words. */
  agent: AgentSpeech | undefined;
  /** How many of its first words were heard before the agent's voice, as told by then. */
  known: number;
  /** Whether the agent was stopped for it since the last message the server got. */
  holdsAgent: boolean;
  /** The agent speaks on over words that can be its own: the text of their recording tells. */
  isUnsure: boolean;
  /** Every word of it was first heard while no voice of the agent could be. */
  isInSilence: boolean;
  /** The text of its recording up to this moment. */
  draft: { at: number; count: number; text: Promise<string | undefined> | undefined } | undefined;
  drafts: number;
}

/** How many of the first words were heard before the agent's voice, and what it said then. */
interface BegunInSilence {
  known: number;
  agent: AgentSpeech;
}

/** Interim words that were sent before the recognizer made them final. */
interface Taken {
  /** The recognizer's result with them, and where they begin in it. */
  words: string[];
  from: number;
  /** Until when they were recorded, or when they were sent without a recording. */
  at: number;
  /** The words of the turn before them. */
  before: string;
  /**
   * Set when the first of them were heard before the agent's voice: its echo can follow those, and
   * more words of the user's the echo.
   */
  begun: BegunInSilence | undefined;
  /** The echo after them that is hidden so far. */
  echo: string[];
  utterance: Utterance;
  /** The browser ended the result that held the others: what begins after them is new. */
  isLeftover: boolean;
  /** The recording's text does not hold the words after these: the user went on. */
  goesOn: boolean;
}

/** Words on their way to the server. */
interface Utterance {
  line: TranscriptLine;
  /** As the browser heard them. */
  heard: string;
  /** How many of the first ones were heard before the agent's voice. */
  known: number;
  /** Since when they are recorded. */
  from: number;
  /** How many of the call's messages the page had when the user began to say them. */
  received: number;
  /** Until when they were recorded, or when they were sent without a recording. */
  until: number;
  /** Said before them, but in no recording that has a text. */
  lead: string;
  /** The last of those, shown after the words went out: the recording should hold them. */
  late: string[];
  /** Undefined while the recording is being written down; "" when it held only the agent. */
  words: string | undefined;
  /** Whether the recording gave a text, which can hold more than the browser showed so far. */
  isRecorded: boolean;
  /** The browser has not ended their result: it can still add the rest of what was said. */
  isInterim: boolean;
  /** A permission without a text of its recording: it goes out once the browser ended it. */
  waitsForEnd: boolean;
  /** The agent has not been stopped for them. */
  isUnsure: boolean;
  /** How many words the browser heard while no echo could arrive; 0 when one could. */
  heardWithoutEcho: number;
}

export class VoiceInput {
  private readonly deps: VoiceInputDeps;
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
  /** When the words being recognized were last only the agent's. */
  private echoAt = 0;
  /** Until when the last message, other than a short answer, goes: the next does not repeat it. */
  private utteranceEnd = 0;
  private turn: Turn | undefined;
  private ticking: ReturnType<typeof setInterval> | undefined;
  private taken: Taken | undefined;
  /** The recognizer's last interim result, with the words already taken. */
  private interimResult = "";
  /** That result without them. */
  private interimText = "";
  /**
   * The recognizer's result, without the words already taken, as it was while no voice of the agent
   * could be heard. Its words stay the user's when a sentence that begins later repeats them.
   */
  private heardInSilence: string[] = [];
  /**
   * The new words can have been said before the last message left, and no text of its recording
   * came: the next recording lacks them, so they are sent as the browser heard them.
   */
  private isUnrecorded = false;
  /** In the order they were said: a quick "yes" does not overtake the correction before it. */
  private outgoing: Utterance[] = [];
  private waiting: ReturnType<typeof setInterval> | undefined;
  /** Whether a save is likely to follow the last message the server got, and can be on its way. */
  private permitted = false;
  /** Whether there was a form to save when it got that message. */
  private sentWithForm = false;
  /** Whether the agent warned of a contact like the one on the form. */
  private knowsSimilar = false;
  /** Whether there is a form to save: without one no words can be too late for a save. */
  private isFormOpen = false;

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
  interim(result: string, heardAt: number): void {
    const now = performance.now();
    if (result !== "") {
      this.forgetLeftover(heardAt);
    }
    // What follows words already sent was heard later than the result they stand in.
    const since = (this.taken?.words ?? []).length === 0 ? heardAt : (this.heardSince ?? now);
    const text = this.withoutTaken(result, false);
    this.interimResult = result;
    this.interimText = text;
    if (result === "") {
      this.heardInSilence = [];
    }
    if (result === "" && this.taken?.isLeftover !== true) {
      this.taken = undefined;
    }
    this.heardSince = text === "" ? undefined : since;
    if (!this.deps.listening()) {
      return;
    }
    const agent = this.agentSpeech();
    const known = this.knownWords(text, agent);
    const words = wordsOfUser(text, known, agent);
    if (text !== "" && words === "" && isSurelyEcho(text, agent)) {
      this.echoAt = now;
    }
    if (isSilent(agent)) {
      this.heardInSilence = tokensOf(text);
    } else if (!this.beganInSilence(text)) {
      this.heardInSilence = [];
    }
    const stopsAgent = this.stopsAgent(words, agent);
    // What an earlier version of these words showed is not the user's, or out of date.
    if (words === "" || (this.deps.speaker.speaking && !stopsAgent && known === 0)) {
      this.dropInterim();
      return;
    }
    const interrupted = stopsAgent && this.bargeIn();
    this.reportActivity();
    const turn = this.turnWith(words, since);
    turn.holdsAgent ||= interrupted;
    turn.isUnsure = false;
    turn.isInSilence &&= this.isHeardInSilence(heardAt);
    if (turn.interim !== words) {
      turn.interim = words;
      turn.changedAt = now;
    }
    if (stopsAgent) {
      this.holdAgent(turn);
    }
    this.noteWords(turn, since);
    turn.line.setText(wordsOfTurn(turn));
  }

  final(
    result: string,
    heardAt: number | undefined,
    isInSilence = this.isHeardInSilence(heardAt),
  ): void {
    this.forgetLeftover(heardAt);
    // What follows words already sent was said after them, also when no interim result held it.
    const sentAt = (this.taken?.words ?? []).length === 0 ? undefined : this.taken?.at;
    if (sentAt === undefined) {
      this.heardSince = heardAt;
    }
    const text = this.withoutTaken(result, true);
    if (!this.deps.listening()) {
      return;
    }
    const agent = this.agentSpeech();
    const known = this.knownWords(text, agent);
    const words = wordsOfUser(text, known, agent);
    // The recognizer can end the words part by part: the next result goes on after this one.
    if (text !== "") {
      this.heardInSilence = this.beganInSilence(text)
        ? this.heardInSilence.slice(countWords(text))
        : [];
    }
    if (words === "") {
      this.dropInterim();
      return;
    }
    const isUnsure = this.canBeAgents(words, known, agent);
    const interrupted = !isUnsure && this.bargeIn();
    const turn = this.turnWith(words, this.heardSince ?? sentAt);
    turn.holdsAgent ||= interrupted;
    turn.isUnsure = isUnsure || (turn.isUnsure && !interrupted);
    turn.isInSilence &&= isInSilence;
    turn.final = join(turn.final, words);
    turn.interim = "";
    turn.changedAt = performance.now();
    if (turn.agent === undefined) {
      turn.agent = agent;
      turn.known = known;
    }
    this.noteWords(turn, heardAt);
    turn.line.setText(turn.final);
    if (isFull(turn)) {
      this.sendTurn(turn);
    } else {
      if (!turn.isUnsure) {
        this.holdAgent(turn);
      }
      if (performance.now() - (this.deps.lastSound() ?? -Infinity) >= DRAFT_AFTER_MS) {
        this.prepareDraft(turn);
      }
    }
  }

  /** The microphone can miss a quiet voice: then only the words tell that the user goes on. */
  private noteWords(turn: Turn, heardAt: number | undefined): void {
    const now = performance.now();
    const count = countWords(wordsOfTurn(turn));
    if (count > turn.count && now - (this.deps.lastSound() ?? -Infinity) > LATE_WORDS_MS) {
      turn.saidAt = now;
    }
    turn.count = count;
    const { draft } = turn;
    if (draft === undefined) {
      return;
    }
    const isQuiet = now - (this.deps.lastSound() ?? -Infinity) > LATE_WORDS_MS;
    const wentOn = isQuiet && count > draft.count;
    if (wentOn || (heardAt ?? 0) > draft.at) {
      // Its text ends before these words.
      turn.draft = undefined;
    }
  }

  /** The user cannot say more: what is final of their words goes on its way. */
  finishTurn(): void {
    this.dropInterim();
    if (this.turn !== undefined) {
      this.sendTurn(this.turn);
    }
  }

  /** A typed line. What was said before it goes first. */
  sendTyped(text: string): void {
    this.sendNow();
    this.deps.transcript.add("user", text);
    this.sendText(text, true);
  }

  /**
   * `notEcho`: the words are surely the user's, also when the agent said the same ones. `received`:
   * how many of the call's messages the page had when they were said, when that is not now.
   */
  private sendText(text: string, notEcho: boolean, received = this.deps.received()): void {
    // After another message the server no longer saves on the words before it.
    this.permitted = this.allowsSave(text);
    this.sentWithForm = this.isFormOpen;
    this.deps.send({ type: "user_text", text, received, ...(notEcho ? { notEcho } : {}) });
  }

  /**
   * Words are being said or written down that can take back an earlier "yes": the save on it must
   * not overtake them. Without such a "yes" the agent goes on, since the words can still turn out
   * to be its own. But the model may take for a "yes" what the page does not, so a refusal stops
   * the save after any message. Returns whether the agent was stopped.
   */
  private holdSave(words: string): boolean {
    const canRun = refuses(words) ? this.sentWithForm : this.permitted;
    if (canRun) {
      this.deps.send({ type: "interrupt", spoken: "", approximate: false });
    }
    return canRun;
  }

  /** Something the user does now comes after what they said: that goes first, as it is. */
  sendNow(): void {
    if (this.turn !== undefined) {
      this.sendTurn(this.turn, false);
    }
    for (const utterance of this.outgoing) {
      utterance.words ??= utterance.heard;
    }
    this.sendReady();
  }

  /** The turn these words belong to: the one that goes on, or a new one that began then. */
  private turnWith(words: string, since: number | undefined): Turn {
    if (this.turn === undefined) {
      const line = this.deps.transcript.add("user", words);
      line.setPending(true);
      this.turn = {
        line,
        final: "",
        interim: "",
        changedAt: performance.now(),
        count: 0,
        saidAt: -Infinity,
        from: this.recordingStart(since),
        received: this.deps.received(),
        lacksStart: since === undefined || since < this.utteranceEnd,
        agent: undefined,
        known: 0,
        holdsAgent: false,
        isUnsure: false,
        isInSilence: true,
        draft: undefined,
        drafts: 0,
      };
      this.ticking ??= setInterval(() => {
        this.tick();
      }, TICK_MS);
      this.reportWaiting();
    }
    return this.turn;
  }

  /**
   * Whether the user is done. The microphone tells it first: the recognizer can take seconds to
   * end a result. Without a recording, or in a noisy room, the end of the result counts.
   */
  private tick(): void {
    const { turn } = this;
    if (turn === undefined) {
      return;
    }
    const now = performance.now();
    const endMs = UNFINISHED.test(wordsOfTurn(turn)) ? UNFINISHED_TURN_END_MS : TURN_END_MS;
    const sound = this.deps.lastSound();
    // A microphone too quiet to be told from silence says nothing about the end.
    const quietMs =
      sound === undefined || sound < turn.from ? 0 : now - Math.max(sound, turn.saidAt);
    const settled = now - turn.changedAt >= WORDS_SETTLE_MS;
    if (
      isFull(turn) ||
      (settled && quietMs >= endMs) ||
      (turn.interim === "" && now - turn.changedAt >= endMs)
    ) {
      this.sendTurn(turn);
    } else if (quietMs >= DRAFT_AFTER_MS) {
      this.prepareDraft(turn);
    }
  }

  /** Not at every pause of a long story: each text is a request on the visitor's quota. */
  private prepareDraft(turn: Turn): void {
    if (turn.drafts < MAX_DRAFTS && !isShortAnswer(wordsOfTurn(turn))) {
      this.draft(turn)?.catch(() => undefined);
    }
  }

  /** The text of the recording so far, asked for once until the user makes another sound. */
  private draft(turn: Turn): Promise<string | undefined> | undefined {
    if (turn.lacksStart && !turn.isUnsure) {
      return undefined;
    }
    if (turn.draft === undefined || (this.deps.lastSound() ?? 0) > turn.draft.at) {
      turn.drafts += 1;
      turn.draft = {
        at: performance.now(),
        count: turn.count,
        text: this.deps.recordedText(turn.from, () => {
          // A single word was not enough to stop the agent, but it can be a correction. Over the
          // agent's voice its recording tells first.
          if (!turn.isUnsure && !this.isInterimUnsure(turn)) {
            this.holdAgent(turn);
          }
        }),
      };
    }
    return turn.draft.text;
  }

  /** Whether the words that may still change can be the agent's own, misheard. */
  private isInterimUnsure(turn: Turn): boolean {
    const { known, agent } = this.interimBegun(turn);
    return turn.interim !== "" && this.canBeAgents(turn.interim, known, agent);
  }

  private sendTurn(turn: Turn, record = true): void {
    this.endTurn();
    const agent = turn.agent ?? this.agentSpeech();
    const begun = this.interimBegun(turn);
    const known = turn.agent === undefined ? begun.known : turn.known;
    const isInterimUnsure = this.isInterimUnsure(turn);
    if (turn.interim !== "" && !isInterimUnsure && this.bargeIn()) {
      // It had begun to speak over words too few to stop it.
      turn.holdsAgent = true;
      turn.isUnsure = false;
    }
    const isUnsure = turn.isUnsure || isInterimUnsure;
    const heard = wordsOfTurn(turn);
    // Interim words can lack the end of what was said, so even a short answer is written down.
    const whole = turn.interim === "" && isShortAnswer(heard);
    const recorded = !record || whole || this.isUnrecorded ? undefined : this.draft(turn);
    // The recording can end before this moment: what was said since is not in its text.
    const until = (recorded && turn.draft?.at) ?? performance.now();
    const utterance: Utterance = {
      line: turn.line,
      heard,
      known,
      from: turn.from,
      received: turn.received,
      until,
      lead: "",
      late: [],
      words: undefined,
      isRecorded: false,
      isInterim: turn.interim !== "",
      waitsForEnd: false,
      isUnsure,
      heardWithoutEcho: turn.isInSilence && this.soundSinceAgent() ? countWords(heard) : 0,
    };
    if (recorded === undefined) {
      this.useHeard(utterance);
    }
    if (turn.interim !== "" || recorded !== undefined) {
      // None when the browser ended them all: the recording can still hold the start of the next.
      const words = turn.interim === "" ? [] : tokensOf(this.interimResult);
      const isBegun = begun.known > 0;
      this.taken = {
        words,
        // The words before them are the agent's, or were sent already.
        from: words.length - countWords(isBegun ? this.interimText : turn.interim),
        at: until,
        before: turn.final,
        begun: isBegun ? begun : undefined,
        echo: [],
        utterance,
        isLeftover: false,
        goesOn: false,
      };
    }
    if (turn.interim !== "") {
      this.heardSince = undefined;
      this.heardInSilence = [];
    }
    if (!whole) {
      this.utteranceEnd = until;
    }
    this.outgoing.push(utterance);
    recorded
      ?.then((better) => {
        if (better === undefined) {
          this.useHeard(utterance);
        } else if (utterance.words === undefined) {
          const text = isUnsure ? withoutNextSentences(better, this.saidSince(agent)) : better;
          const own = userWordsRecorded(text, utterance.heard, agent, utterance.known);
          // Without its start a recording only tells whose the words are.
          const isPart = turn.lacksStart && own !== "";
          utterance.words = join(utterance.lead, isPart ? utterance.heard : own);
          utterance.isRecorded = true;
        }
        this.checkLate(utterance);
        this.sendReady();
      })
      .catch(() => undefined);
    this.sendReady();
  }

  /**
   * The recording gave no text. An interim "save it" can lack the "but" that follows it, so it
   * waits for the browser to end the result.
   */
  private useHeard(utterance: Utterance): void {
    if (utterance.words !== undefined) {
      return;
    }
    if (!utterance.isInterim || !this.allowsSave(utterance.heard)) {
      utterance.words = utterance.heard;
      return;
    }
    utterance.waitsForEnd = true;
    setTimeout(() => {
      utterance.words ??= utterance.heard;
      this.sendReady();
    }, PERMISSION_END_MS);
  }

  private endTurn(): void {
    this.turn = undefined;
    clearInterval(this.ticking);
    this.ticking = undefined;
  }

  /** Without a time of their own the words are new when the microphone heard something since. */
  private forgetLeftover(heardAt = this.deps.lastSound() ?? 0): void {
    if (this.taken?.isLeftover === true && heardAt > this.taken.at) {
      this.taken = undefined;
    }
  }

  /** A result without the words that were sent before it became final. */
  private withoutTaken(result: string, isFinal: boolean): string {
    const { taken } = this;
    if (this.turn === undefined && result !== "") {
      // A new message begins.
      this.isUnrecorded = false;
    }
    if (taken === undefined || result === "") {
      return result;
    }
    const { utterance } = taken;
    const tokens = tokensOf(result);
    const { used, missing } = alignTaken(taken.words, tokens);
    const hasNoText = utterance.words !== undefined && !utterance.isRecorded;
    if (used < tokens.length && (hasNoText || utterance.waitsForEnd)) {
      this.isUnrecorded ||= isSoonAfter(taken.at);
    }
    const late = this.countLate(tokens.slice(used), taken, isFinal);
    const known = tokens.slice(0, used + late);
    const begins = alignTaken(taken.words.slice(0, taken.from), known).used;
    const found = taken.words.length - missing;
    const left = taken.words.slice(Math.max(found, taken.from));
    const all = [...known.slice(begins), ...left];
    const own = ownWords(all, taken.begun);
    // A later version of the same words, better if the recording gives no text.
    utterance.heard = join(taken.before, own.join(" "));
    if (utterance.words !== undefined && refuses(utterance.heard) && !refuses(utterance.words)) {
      // The words went out without their "don't".
      this.taken = undefined;
      return tokens.slice(begins).join(" ");
    }
    if (late > 0) {
      // After an echo only the last of them can be the user's.
      const isCut = own.length < all.length;
      const ownLate = isCut ? Math.max(0, own.length - (taken.begun?.known ?? 0)) : late;
      utterance.late.push(...known.slice(Math.max(used, known.length - ownLate)));
      this.taken = { ...taken, words: known, from: begins };
    }
    if (isFinal) {
      this.taken =
        missing === 0
          ? undefined
          : {
              ...taken,
              words: taken.words.slice(found),
              from: Math.max(0, taken.from - found),
              before: join(taken.before, ownWords(known.slice(begins), taken.begun).join(" ")),
              begun: taken.begun && {
                ...taken.begun,
                known: Math.max(0, taken.begun.known - (known.length - begins)),
              },
              echo: [],
              isLeftover: true,
            };
      utterance.isInterim = false;
      if (utterance.waitsForEnd || (missing === 0 && isShortAnswer(utterance.heard))) {
        utterance.words ??= utterance.heard;
        this.sendReady();
      }
    }
    const rest = tokens.slice(known.length);
    if (taken.begun === undefined) {
      return rest.join(" ");
    }
    if (!isSoonAfter(taken.at)) {
      // The browser can end the hidden echo much later. Any other words are the user's.
      const { echo } = taken;
      const isSame = rest.every((word, index) => word === (echo[index] ?? word));
      return (isSame ? rest.slice(echo.length) : rest).join(" ");
    }
    // The echo of the sentence that was stopped for these words can still go on.
    const added = ownWords([...all, ...rest], taken.begun).length - own.length;
    const echoEnd = rest.length - Math.min(rest.length, Math.max(0, added));
    if (this.taken !== undefined) {
      this.taken.echo = rest.slice(0, echoEnd);
    }
    return rest.slice(echoEnd).join(" ");
  }

  /**
   * How many of the words that follow the sent ones were recorded with them, and only recognized
   * now. The recording's text tells it; until that comes, the time and the microphone do.
   */
  private countLate(rest: string[], taken: Taken, isFinal: boolean): number {
    const { at, utterance } = taken;
    const words = rest.join(" ");
    const isInText = utterance.words === undefined || utterance.isRecorded;
    if (words === "" || !isInText || isShortAnswer(words) || refuses(words)) {
      return 0;
    }
    const isQuiet = this.isQuietSince(at);
    // One more word at the end can be a correction of the last one. A user who says a new one is
    // seen in an interim result first.
    const isCorrection =
      isQuiet &&
      isFinal &&
      !taken.goesOn &&
      taken.words.length > 0 &&
      rest.length === 1 &&
      this.turn === undefined;
    if (isCorrection) {
      return 1;
    }
    if (utterance.words === undefined) {
      return isSoonAfter(at) && (isQuiet || rest.length <= 2) ? rest.length : 0;
    }
    // Said aloud since: the text can hold a word the browser missed, but not these.
    return isQuiet ? countRecorded(utterance.words, tokensOf(utterance.heard), rest) : 0;
  }

  /** A microphone that tells nothing does not tell silence either. */
  private isQuietSince(at: number): boolean {
    return (this.deps.lastSound() ?? Infinity) <= at;
  }

  /** Words taken for recorded that the text does not hold after all are the user's next ones. */
  private checkLate(utterance: Utterance): void {
    const { late, words = "", isRecorded } = utterance;
    if (!isRecorded || late.length === 0) {
      return;
    }
    const heard = tokensOf(utterance.heard);
    const known = heard.slice(0, -late.length);
    const missed = late.slice(countRecorded(words, known, late));
    utterance.late = [];
    if (missed.length === 0) {
      return;
    }
    utterance.heard = heard.slice(0, -missed.length).join(" ");
    const next = this.outgoing[this.outgoing.indexOf(utterance) + 1];
    if (next === undefined) {
      this.recordFrom(utterance.until);
    }
    if (this.taken?.utterance === utterance) {
      // The next version of the result brings them.
      this.taken.words = this.taken.words.slice(0, -missed.length);
      this.taken.goesOn = true;
      this.heardSince = utterance.until;
    } else if (next !== undefined) {
      putBefore(next, missed.join(" "), utterance.until);
    } else if (this.turn === undefined) {
      // They belong to its result, which can have begun as an echo.
      const isInSilence = utterance.heardWithoutEcho > 0 && this.isHeardInSilence(utterance.until);
      this.final(missed.join(" "), utterance.until, isInSilence);
    } else {
      this.turn.final = join(missed.join(" "), this.turn.final);
      this.turn.isInSilence = false;
      this.turn.line.setText(wordsOfTurn(this.turn));
    }
  }

  /** The open turn has words said since then: its recording begins no later. */
  private recordFrom(at: number): void {
    if (this.turn !== undefined && (this.turn.lacksStart || this.turn.from > at)) {
      this.turn.from = at - SILENCE_MS;
      this.turn.lacksStart = false;
      this.turn.draft = undefined;
    }
  }

  /** Sends what is ready, up to the first utterance that still waits for its text. */
  private sendReady(): void {
    let sentAny = false;
    while (this.outgoing[0]?.words !== undefined) {
      const { line, words, received, isUnsure, heardWithoutEcho } = this.outgoing[0];
      this.outgoing.shift();
      if (words === "") {
        line.remove();
      } else {
        const sent = withinLimit(words);
        // The line shows what the agent receives, and that something is missing.
        line.setText(sent === words ? words : `${sent}…`);
        line.setPending(false);
        if (isUnsure) {
          this.bargeIn();
        }
        // A recording's text with more words than that can hold the agent's.
        this.sendText(sent, countWords(sent) <= heardWithoutEcho, received);
        sentAny = true;
      }
    }
    if (sentAny && (this.outgoing.length > 0 || this.turn !== undefined)) {
      this.holdSaveForNext();
    }
    this.reportWaiting();
  }

  /** Words that follow the message just sent stop a save on it too. */
  private holdSaveForNext(): void {
    const { turn } = this;
    const next = this.outgoing.filter(({ isUnsure }) => !isUnsure).map(({ heard }) => heard);
    if (turn !== undefined && !turn.isUnsure && !this.isInterimUnsure(turn)) {
      next.push(wordsOfTurn(turn));
    }
    const isStopped = this.holdSave(next.join(" "));
    if (turn !== undefined) {
      // A stop before that message says nothing about a save on it.
      turn.holdsAgent = isStopped;
    }
  }

  /** The server learns that words are on their way: it would go on without them. */
  private reportWaiting(): void {
    if (this.outgoing.length === 0 && this.turn === undefined) {
      clearInterval(this.waiting);
      this.waiting = undefined;
    } else {
      this.waiting ??= setInterval(() => {
        this.reportActivity();
      }, ACTIVITY_EVERY_MS);
    }
  }

  private reportActivity(): void {
    const now = performance.now();
    if (now - this.activityAt >= ACTIVITY_EVERY_MS) {
      this.activityAt = now;
      this.deps.send({ type: "activity" });
    }
  }

  /** Not before the end of the agent's last sentence when the user began after it. */
  private recordingStart(since: number | undefined): number {
    const heardAt = since ?? performance.now() - RECORDING_LEAD_MS;
    const agentEnd = this.ended.findLast((sentence) => sentence.at <= heardAt)?.at ?? 0;
    // One result can begin with seconds of the agent's voice: they are left out.
    const heardOwn = Math.max(heardAt, this.echoAt);
    return Math.max(heardOwn - RECORDING_LEAD_MS, this.utteranceEnd - SILENCE_MS, agentEnd);
  }

  /** The recognizer ended a run or was stopped: words that never became final are taken back. */
  runEnded(): void {
    this.heardSince = undefined;
    this.heardInSilence = [];
    this.taken = undefined;
    this.dropInterim();
  }

  private dropInterim(): void {
    const { turn } = this;
    if (turn === undefined || turn.interim === "") {
      return;
    }
    turn.interim = "";
    turn.changedAt = performance.now();
    if (turn.final === "") {
      turn.line.remove();
      this.endTurn();
      this.reportWaiting();
    } else {
      // What is final of the turn stays.
      turn.line.setText(turn.final);
    }
  }

  /** The server takes no more words: those that did not reach it are taken back. */
  dropAll(): void {
    this.turn?.line.remove();
    this.endTurn();
    this.taken = undefined;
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
    this.formIs("closed");
    this.heardSince = undefined;
    this.heardInSilence = [];
    this.ended = [];
    this.shownAfter = false;
  }

  /** Whether the text of a recording will tell the user's words from the agent's. */
  private canRecord(): boolean {
    return this.deps.lastSound() !== undefined && !this.isUnrecorded;
  }

  /**
   * Whether words that passed the guard can still be the agent's, misheard, so that the text of
   * their recording has to tell. Those that were shown before its voice cannot.
   */
  private canBeAgents(words: string, known: number, agent: AgentSpeech): boolean {
    return (
      known === 0 &&
      this.deps.speaker.speaking &&
      this.canRecord() &&
      !this.stopsAgent(words, agent) &&
      !isRequestOfUser(words, agent)
    );
  }

  /** The same count for words that may still change: the agent can have begun after them. */
  private interimBegun({ interim }: Turn): BegunInSilence {
    const agent = this.agentSpeech();
    return { known: interim === "" ? 0 : this.knownWords(this.interimText, agent), agent };
  }

  /** The server told which form the screen shows now. */
  formIs(state: FormState): void {
    this.isFormOpen = state !== "closed";
    if (state === "closed") {
      this.permitted = false;
      this.sentWithForm = false;
    }
    if (state !== "open") {
      // The warning was about the contact on the form before.
      this.knowsSimilar = false;
    }
  }

  /** The agent warned of a contact like the one on the form. */
  warnedOfSimilar(): void {
    this.knowsSimilar = true;
  }

  /** Whether a save is likely to follow these words. */
  private allowsSave(text: string): boolean {
    return this.isFormOpen && canSave(text, { knowsSimilar: this.knowsSimilar });
  }

  /**
   * With the agent taken out of the microphone, a sound in it is the user's, and one word over
   * the agent's voice is enough: the recognizer needs half a second or more for each.
   */
  private stopsAgent(words: string, agent: AgentSpeech): boolean {
    const sinceSound = performance.now() - (this.deps.lastSound() ?? -Infinity);
    const isClean =
      this.deps.speaker.speaking && this.deps.hearsOnlyUser() && sinceSound <= LATE_WORDS_MS;
    return interruptsAgent(words, agent, isClean);
  }

  /** Whether the agent was speaking and was stopped. */
  private bargeIn(): boolean {
    const { speaking } = this.deps.speaker;
    if (speaking) {
      this.deps.interrupt();
    }
    return speaking;
  }

  /** Stops a save once for each turn: at its first words, or at the first refusal in it. */
  private holdAgent(turn: Turn): void {
    turn.holdsAgent ||= this.holdSave(wordsOfTurn(turn));
  }

  /** The sentences the agent began after that. */
  private saidSince(agent: AgentSpeech): string[] {
    const known = new Set([agent.speaking, ...agent.ended.map(({ text, whole }) => whole ?? text)]);
    const { current } = this.deps.speaker;
    return [
      ...this.ended.map(({ whole }) => whole),
      ...(current === undefined ? [] : [current]),
    ].filter((sentence) => !known.has(sentence));
  }

  /**
   * Whether a result was first heard when no echo could arrive any more: the whole of it, since
   * the rest of an echo can follow words already sent. An unknown moment does not tell.
   */
  private isHeardInSilence(heardAt: number | undefined): boolean {
    return (
      heardAt !== undefined &&
      this.deps.speaker.current === undefined &&
      heardAt - this.agentEnd() > ECHO_TAIL_MS
    );
  }

  /** When the agent's voice last stopped. */
  private agentEnd(): number {
    return this.ended.at(-1)?.at ?? -Infinity;
  }

  /**
   * A slow recognizer can show an echo long after the voice. The microphone tells it from the user:
   * it heard nothing since. Without a recording only the time of the words tells.
   */
  private soundSinceAgent(): boolean {
    return (
      !this.deps.recording() ||
      (this.deps.lastSound() ?? -Infinity) - this.agentEnd() > ECHO_TAIL_MS
    );
  }

  /** Whether the result begins with words that were heard before the agent's voice. */
  private beganInSilence(result: string): boolean {
    const known = this.heardInSilence;
    const tokens = tokensOf(result);
    const goesOn = tokens.length > known.length;
    return (
      known.length >= (goesOn ? MIN_WORDS_BEFORE_ECHO : 1) &&
      tokens.length > 0 &&
      beginAlike(tokens, known)
    );
  }

  /**
   * How many words at the start of `text`, the result without those already taken, stay the
   * user's, whatever the agent says now.
   */
  private knownWords(text: string, agent: AgentSpeech): number {
    return isSilent(agent) || !this.beganInSilence(text) ? 0 : this.heardInSilence.length;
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
      knowsSimilar: this.knowsSimilar,
    };
  }
}

/** The user's own words in a result of which this many first ones are known to be theirs. */
function wordsOfUser(text: string, known: number, agent: AgentSpeech): string {
  return known === 0 ? userWords(text, agent) : userWordsBegunInSilence(text, known, agent);
}

/** The user's own words among those that were sent, or that the browser shows for them later. */
function ownWords(words: string[], begun: BegunInSilence | undefined): string[] {
  return begun === undefined
    ? words
    : tokensOf(wordsOfUser(words.join(" "), begun.known, begun.agent));
}

/** The browser can still be behind: words it shows now can have been said before that moment. */
function isSoonAfter(at: number): boolean {
  return performance.now() - at < LATE_WORDS_MS;
}

/** The missed words were said after `since`: a recording that began by then holds them. */
function putBefore(next: Utterance, missed: string, since: number): void {
  next.heard = join(missed, next.heard);
  const holdsThem = next.from <= since;
  if (next.words === undefined) {
    next.lead = holdsThem ? "" : missed;
  } else if (!holdsThem || !next.isRecorded) {
    next.words = join(missed, next.words);
  }
}
