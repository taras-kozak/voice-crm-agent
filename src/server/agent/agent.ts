// The agent of one call. It sends the conversation to the model, runs the tools a reply asks
// for, speaks, and keeps the books when the user interrupts.
//
// The history only grows. A reply the user did not hear to its end is never added to it; a
// note in the next user message says what they heard instead.
import { setTimeout as sleep } from "node:timers/promises";

import { SAVE_QUESTION } from "../../shared/agent-wording.ts";
import type { EndReason, SentenceTopic } from "../../shared/protocol.ts";
import type { AgentContext, CallAgent, CreateAgent } from "../call-agent.ts";
import type { Config } from "../config.ts";
import type { ContactSnapshot, ContactSummary, SaveOutcome } from "../crm/types.ts";
import type { DailyBudget } from "../limits.ts";
import type { Logger } from "../log.ts";
import { PROVIDERS } from "../llm/providers.ts";
import { describeApiError, ModelApiError } from "../model-api.ts";
import { unheardDetails } from "./heard-details.ts";
import type {
  ContentBlock,
  HistoryMessage,
  Model,
  ModelFor,
  ModelReply,
  ModelRequest,
} from "./model.ts";
import {
  callStarted,
  CHANGE_FAILED,
  detailNotHeard,
  FORM_MAY_BE_STORED,
  FORM_NOT_SAVED,
  interruptionNote,
  lateResult,
  MAY_BE_STORED,
  replyDiscarded,
  saveNotHeard,
  STOPPED_PARTWAY,
  TEXT_NOT_SPOKEN,
  UNREPORTED,
  type Interruption,
} from "./notes.ts";
import {
  changesSentence,
  contactName,
  isEmptyForm,
  readBackSentence,
  savedRecordSentence,
  similarHeardEnough,
  similarSentence,
} from "./read-back.ts";
import { SaveGate, type Moment } from "./save-gate.ts";
import {
  CANNOT_ANSWER,
  COULD_NOT_FINISH,
  GREETING,
  keyRefused,
  LIMIT_SENTENCES,
  QUOTA_SPENT,
  WHAT_NEXT,
} from "./sentences.ts";
import { heardNothingOf, SpeechTrack, type Sentence } from "./speech.ts";
import {
  describeAccount,
  describeAccountNames,
  describeContacts,
  describeFill,
  describeFillFailure,
  describeForm,
  describeSave,
  failed,
  NOT_EXECUTED,
  type ToolOutcome,
} from "./tool-results.ts";
import {
  ASKING_TOOLS,
  CHANGES_VALUES,
  FORM_ACTIONS,
  parseToolCall,
  type ToolCall,
} from "./tools.ts";

/** What the page is told once the list of contacts, or an empty form, is on the screen. */
const LIST_OPENED = { action: "Opened Contacts", form: "closed" } as const;
const FORM_OPENED = { action: "Opened a new contact form", form: "new" } as const;

export interface AgentTiming {
  /** How long the next action waits at least for the page to report the previous sentence. */
  speechWaitMs: number;
  /**
   * A long sentence (a read-back) takes longer to speak: the wait grows by this much per
   * character of it. Together they are longer than the page itself waits for its voice
   * (`browser-speaker.ts`), so a missing report means that the page did not send one.
   */
  speechMsPerCharacter: number;
  /** After an interruption without words: how long until the agent asks whether to go on. */
  noWordsMs: number;
  /**
   * The user is still speaking for this long after the page last reported it. The page reports
   * every half a second or every second, so one report may come late.
   */
  stillSpeakingMs: number;
  /**
   * After an interruption: how long the agent waits for the interrupted action to report
   * before it goes on without that action's result.
   */
  actionReportMs: number;
  /** How long the closing sentence of a call may take. */
  goodbyeMs: number;
  /** How long the closing sentence waits for a save that was already clicked. */
  saveWaitMs: number;
  /**
   * How much longer the next request waits for each one in a row that was stopped before its
   * reply. The first one costs no wait: a user who adds a word is answered at once.
   */
  stoppedPauseMs: number;
}

const DEFAULT_TIMING: AgentTiming = {
  speechWaitMs: 6000,
  speechMsPerCharacter: 200,
  noWordsMs: 5000,
  stillSpeakingMs: 1500,
  actionReportMs: 5000,
  goodbyeMs: 10_000,
  saveWaitMs: 5000,
  stoppedPauseMs: 1000,
};

/** So many requests stopped in a row cost no wait. */
const FREE_STOPS = 1;
/** The wait does not grow after this many more. */
const MAX_PAUSED_STOPS = 3;

export interface AgentDeps {
  config: Config;
  log: Logger;
  budget: DailyBudget;
  modelFor: ModelFor;
  timing?: Partial<AgentTiming>;
}

type Phase = "idle" | "requesting" | "tools" | "speaking" | "ended";

interface FinalReply {
  message: HistoryMessage;
  sentence: Sentence | undefined;
  /** Nothing was said about the user's words before it. */
  isAnswer: boolean;
}

/** A reading of the form, or of what changed in it. */
interface Reading {
  /** The sentence with the form's values, or with those that changed. */
  values: Sentence;
  form: ContactSnapshot;
  /** The moment before those values were read. */
  before: Moment;
}

interface ToolUse {
  id: string;
  name: string;
  input: unknown;
}

interface TurnClock {
  startedAt: number;
  requestAt: number | undefined;
  firstSentenceAt: number | undefined;
}

function textBlock(text: string): ContentBlock {
  return { type: "text", text };
}

function toolUsesOf(content: readonly ContentBlock[]): ToolUse[] {
  return content
    .filter((block) => block.type === "tool_use")
    .map((block) => ({
      id: String(block["id"]),
      name: String(block["name"]),
      input: block["input"],
    }));
}

function textOf(content: readonly ContentBlock[]): string {
  return content
    .filter((block) => block.type === "text" && typeof block["text"] === "string")
    .map((block) => block["text"] as string)
    .join(" ")
    .trim();
}

type FieldValues = Readonly<Record<string, string | undefined>>;

/** The fields the model named, without the keys it left out. */
function definedOnly(fields: FieldValues): Record<string, string> {
  const named: Record<string, string> = {};
  for (const [name, value] of Object.entries(fields)) {
    if (value !== undefined) {
      named[name] = value;
    }
  }
  return named;
}

/** Goes with the save question, so the model reads it right before the user's answer. */
const WHAT_ALLOWS_A_SAVE =
  "Save only if their next message itself agrees or asks for the save. If it only asks why the contact is not saved yet, answer that instead.";

type SaveInput = Extract<ToolCall, { name: "save_contact" }>["input"];

class ContactAgent implements CallAgent {
  private readonly deps: AgentDeps;
  private readonly context: AgentContext;
  private readonly timing: AgentTiming;
  private readonly model: Model;
  private readonly speech: SpeechTrack;
  /** Committed messages: sent to the model before, and sent again unchanged. */
  private readonly history: HistoryMessage[] = [];
  /** Blocks for the next user message: tool results first, then notes and the user's words. */
  private pending: ContentBlock[] = [];
  private phase: Phase = "idle";
  private request: ModelRequest | undefined;
  /** Grows whenever the request in flight stops being the one whose reply counts. */
  private requestSerial = 0;
  /** Requests in a row that were stopped before their reply. */
  private stopsInARow = 0;
  private lastRequestAt = -Infinity;
  private requests = 0;
  private toolAbort: AbortController | undefined;
  private interruption: Interruption | undefined;
  private noWordsTimer: NodeJS.Timeout | undefined;
  private finalReply: FinalReply | undefined;
  /** What was said and changed so far, and whether that allows a save. */
  private readonly gate = new SaveGate();
  /** How many user messages came before the first one about the contact in progress. */
  private messagesBeforeContact = 0;
  /** The message that emptied the form: it ends the contact only if a new one is started next. */
  private emptiedBy: number | undefined;
  /** Email addresses and phone numbers accepted so far: given once, they are not made up. */
  private readonly acceptedDetails: string[] = [];
  /** Whether the user's last words are being answered, with nothing said about them yet. */
  private isAnswering = false;
  /** The answer that was stopped with nothing heard. The page may not have had it yet, and play it. */
  private unheard: Sentence | undefined;
  /** When the page last reported that the user speaks, about words that are not here yet. */
  private speakingAt = -Infinity;
  /** The form's values while they are read aloud. Cut off, they count as an interruption. */
  private reading: Sentence | undefined;
  /** The last time the form was read aloud. */
  private lastReading: Reading | undefined;
  /** The ids of the contacts like this one that the user has been told about. */
  private readonly knownSimilar = new Set<string>();
  /** The sentence about such contacts, until it is known whether the user heard which one. */
  private toldSimilar:
    | { sentence: Sentence; heardEnough: string; existing: readonly ContactSummary[] }
    | undefined;
  /** The question whether to save, asked last. */
  private saveQuestion: Sentence | undefined;
  /** The form as the user last heard it to the end. */
  private heardForm: ContactSnapshot | undefined;
  private savedName: string | undefined;
  /** The sentence that the contact is saved, while it is not known whether the user heard it. */
  private savedNotice: Sentence | undefined;
  private unsavedForm = false;
  /** A save in progress: past its click it finishes even when the call stops. */
  private saving: Promise<unknown> | undefined;
  /** Save was clicked and nothing confirmed it: the contact may exist. */
  private saveUnconfirmed = false;
  /** The same for a contact whose form was left for a new one since. */
  private earlierUnconfirmed = false;
  /** Actions that did not report in time and may still drive the browser. */
  private stalledTools: Promise<void> | undefined;
  /** Results of those actions, for the next user message. */
  private lateNotes: ContentBlock[] = [];
  private turn: TurnClock | undefined;

  constructor(deps: AgentDeps, context: AgentContext) {
    this.deps = deps;
    this.context = context;
    this.timing = { ...DEFAULT_TIMING, ...deps.timing };
    this.model = deps.modelFor(context.key);
    this.speech = new SpeechTrack((id, text, about) => {
      context.port.say(id, text, about);
    });
  }

  start(): void {
    this.speech.say(GREETING);
    this.pending.push(textBlock(callStarted(GREETING)));
  }

  userText(text: string, notEcho: boolean, behind: boolean): void {
    if (this.phase === "ended") {
      return;
    }
    // The page reports what was heard of a sentence before the words that cut it off.
    this.learnSimilar();
    this.gate.userSaid(text, { notEcho, behind });
    this.speakingAt = -Infinity;
    this.unheard = undefined;
    this.turn = { startedAt: Date.now(), requestAt: undefined, firstSentenceAt: undefined };
    if (this.phase === "tools") {
      // The action stops at its next safe point; the request follows its report.
      this.interrupted(undefined, false).words.push(text);
      this.toolAbort?.abort();
      return;
    }
    if (this.phase === "requesting") {
      this.abortRequest();
      this.interrupted(undefined, false);
    }
    if (this.phase === "speaking") {
      if (this.finalReply !== undefined && this.finalReply.sentence === undefined) {
        // The reply still waited for the previous sentence: the user never heard any of it.
        this.finalReply = undefined;
        this.phase = "idle";
        this.interrupted(undefined, false);
      } else {
        // Typed over the reply or the save question without an interrupt: it counts as delivered.
        this.commitFinalReply();
      }
    }
    if (this.interruption === undefined) {
      this.pending.push(textBlock(text));
    } else {
      this.interruption.words.push(text);
      this.flushInterruption();
    }
    this.isAnswering = true;
    this.run(this.sendRequest());
  }

  interrupt(spoken: string, approximate: boolean): void {
    if (this.phase === "ended" || this.phase === "idle") {
      return;
    }
    const heard = spoken.trim();
    if (heard === "" && this.finalReply?.isAnswer === true) {
      // Stopped before its first word: the user's words are still not answered.
      this.isAnswering = true;
      this.unheard = this.finalReply.sentence;
    }
    this.interrupted(heard === "" ? undefined : heard, approximate);
    this.gate.userStopped();
    if (this.phase === "tools") {
      this.toolAbort?.abort();
    } else {
      // A reply being streamed or spoken is dropped: the note says what the user heard of it.
      this.abortRequest();
      this.finalReply = undefined;
      this.phase = "idle";
    }
    this.armNoWordsTimer();
  }

  activity(): void {
    this.speakingAt = performance.now();
    if (this.interruption?.expired === false && this.interruption.words.length === 0) {
      this.armNoWordsTimer();
    }
  }

  speechDone(id: string, complete: boolean, spoken: string, approximate: boolean): void {
    const sentence = this.speech.report(id, { complete, spoken, approximate });
    if (sentence === undefined) {
      return;
    }
    if (this.unheard === sentence && !heardNothingOf(sentence)) {
      this.isAnswering = false;
      if (this.finalReply !== undefined) {
        this.finalReply.isAnswer = false;
      }
      if (this.interruption !== undefined) {
        this.interrupted(complete ? sentence.text : spoken, approximate).isGoingOn = false;
      }
    }
    if (this.lastReading?.values === sentence) {
      this.valuesEnded(this.lastReading);
    }
    if (this.reading === sentence && !complete) {
      this.interrupt(spoken, approximate);
      return;
    }
    // While speaking without a final reply, the agent waits on its save question.
    const awaited = this.finalReply === undefined ? this.saveQuestion : this.finalReply.sentence;
    if (this.phase === "speaking" && awaited === sentence) {
      if (complete) {
        this.commitFinalReply();
      } else {
        this.interrupt(spoken, approximate);
      }
    }
  }

  /** The user heard the values, or a part of them. */
  private valuesEnded({ values, form, before }: Reading): void {
    if (heardNothingOf(values)) {
      return;
    }
    this.gate.userKnowsForm(before);
    if (values.end?.complete === true) {
      this.heardForm = form;
    }
  }

  async end(reason: EndReason): Promise<void> {
    if (this.phase === "ended") {
      return;
    }
    this.stop();
    const limit = LIMIT_SENTENCES[reason];
    if (limit === undefined) {
      return;
    }
    await this.saveSettled();
    const sentence = this.speech.say(`${limit} ${this.savedSentence()}`);
    await this.speech.ended(this.timing.goodbyeMs, undefined, sentence);
  }

  async close(): Promise<void> {
    this.stop();
    // `save` logs the outcome before this goes on: it waits for the same promise since earlier.
    await this.saving;
  }

  private isEnded(): boolean {
    return this.phase === "ended";
  }

  private stop(): void {
    this.phase = "ended";
    this.abortRequest();
    this.toolAbort?.abort();
    clearTimeout(this.noWordsTimer);
    this.finalReply = undefined;
  }

  /** Waits a bounded time for a save in progress, so the closing sentence tells its outcome. */
  private async saveSettled(): Promise<void> {
    if (this.saving === undefined) {
      return;
    }
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, this.timing.saveWaitMs);
    });
    const settled = this.saving.then(
      () => undefined,
      () => undefined,
    );
    await Promise.race([settled, timeout]);
    clearTimeout(timer);
  }

  /** Whether the contact was saved, for the sentence that ends a call at a limit. */
  private savedSentence(): string {
    const earlier = this.savedName === undefined ? "" : ` ${this.savedName} was saved earlier.`;
    // A save still running when the wait ran out may yet store the contact.
    if (this.saveUnconfirmed || this.saving !== undefined) {
      return `I could not confirm whether the contact was saved.${earlier}`;
    }
    const unconfirmed = this.earlierUnconfirmed
      ? " I could not confirm whether an earlier contact was saved."
      : "";
    if (this.unsavedForm) {
      return `The contact on the form was not saved.${earlier}${unconfirmed}`;
    }
    if (this.savedName !== undefined) {
      return `The contact ${this.savedName} is saved.${unconfirmed}`;
    }
    return this.earlierUnconfirmed ? unconfirmed.trim() : "No contact was saved.";
  }

  /** Unexpected failures end the call instead of leaving it silent. */
  private run(work: Promise<void>): void {
    work.catch((error: unknown) => {
      this.deps.log("agent_error", {
        session: this.context.sessionId,
        error: error instanceof Error ? error.name : "unknown",
      });
      this.context.requestEnd("error");
    });
  }

  private interrupted(heard: string | undefined, approximate: boolean): Interruption {
    if (this.interruption === undefined) {
      const isGoingOn = this.isAnswering;
      this.interruption = { heard, approximate, words: [], isGoingOn, expired: false };
    } else if (this.interruption.heard === undefined && heard !== undefined) {
      // The page sends the interruption first, but the words may come first too.
      this.interruption.heard = heard;
      this.interruption.approximate = approximate;
    }
    return this.interruption;
  }

  private armNoWordsTimer(): void {
    clearTimeout(this.noWordsTimer);
    this.noWordsTimer = setTimeout(() => {
      if (this.interruption === undefined || this.isEnded()) {
        return;
      }
      this.interruption.expired = true;
      if (this.phase === "idle") {
        this.flushInterruption();
        this.run(this.sendRequest());
      }
    }, this.timing.noWordsMs);
  }

  /** Moves the interruption into the next user message: the note, then the user's words. */
  private flushInterruption(): void {
    if (this.interruption === undefined) {
      return;
    }
    clearTimeout(this.noWordsTimer);
    this.pending.push(textBlock(interruptionNote(this.interruption)));
    this.interruption = undefined;
  }

  /**
   * The result of the save says that the user was told. The sentence is short and names the contact
   * at its end, so one that was cut off may not have told them.
   */
  private noteUnheardSave(): void {
    const notice = this.savedNotice;
    if (notice?.end === undefined) {
      return;
    }
    this.savedNotice = undefined;
    if (!notice.end.complete) {
      this.lateNotes.push(textBlock(saveNotHeard(notice.text)));
    }
  }

  private abortRequest(): void {
    this.requestSerial += 1;
    if (this.request !== undefined) {
      this.request.abort();
      this.stopsInARow += 1;
    }
    this.request = undefined;
  }

  private commitFinalReply(): void {
    if (this.finalReply !== undefined) {
      this.history.push(this.finalReply.message);
      this.finalReply = undefined;
    }
    if (this.phase === "speaking") {
      this.phase = "idle";
    }
  }

  /** Usage on the server's key counts against the day's budget; a visitor's does not. */
  private countTokens(tokens: number): void {
    if (!this.context.onVisitorKey) {
      this.deps.budget.add(tokens);
    }
  }

  private say(text: string, about?: SentenceTopic): Sentence {
    this.isAnswering = false;
    if (this.turn !== undefined) {
      this.turn.firstSentenceAt ??= Date.now();
    }
    this.gate.agentSaid(text);
    return this.speech.say(text, about);
  }

  private logTurn(): void {
    const turn = this.turn;
    if (turn === undefined) {
      return;
    }
    this.turn = undefined;
    const now = Date.now();
    this.deps.log("turn_timing", {
      session: this.context.sessionId,
      toRequestMs: (turn.requestAt ?? now) - turn.startedAt,
      toFirstSentenceMs: (turn.firstSentenceAt ?? now) - turn.startedAt,
      toEndMs: now - turn.startedAt,
    });
  }

  /** Whether a limit stops the next request. The session then ends the call. */
  private limitReached(): EndReason | undefined {
    if (this.requests >= this.deps.config.maxTurns) {
      return "turns";
    }
    return this.budgetSpent() ? "budget" : undefined;
  }

  private budgetSpent(): boolean {
    return !this.context.onVisitorKey && this.deps.budget.spent();
  }

  private async sendRequest(): Promise<void> {
    if (this.phase === "ended") {
      return;
    }
    const limit = this.limitReached();
    if (limit !== undefined) {
      this.context.requestEnd(limit);
      return;
    }
    this.noteUnheardSave();
    // Tool results first, as the API wants them, then the server's notes, then the user's words.
    const results = this.pending.filter((block) => block.type === "tool_result");
    const rest = this.pending.filter((block) => block.type !== "tool_result");
    this.history.push({ role: "user", content: [...results, ...this.lateNotes, ...rest] });
    this.pending = [];
    this.lateNotes = [];
    this.phase = "requesting";
    this.requests += 1;
    this.requestSerial += 1;
    const serial = this.requestSerial;
    const pauseMs = this.pauseAfterStops();
    if (pauseMs > 0) {
      await sleep(pauseMs);
      if (serial !== this.requestSerial) {
        return;
      }
      // Other calls, and this one's stopped requests, go on counting meanwhile.
      if (this.budgetSpent()) {
        this.context.requestEnd("budget");
        return;
      }
    }
    this.lastRequestAt = performance.now();
    const requestedAt = Date.now();
    if (this.turn !== undefined) {
      this.turn.requestAt ??= requestedAt;
    }
    const request = this.model.request(this.history);
    this.request = request;
    let reply: ModelReply;
    try {
      reply = await request.reply;
    } catch (error) {
      // Stopped by an interruption or failed: what it used before that is billed all the same.
      this.countTokens(request.tokensSoFar());
      this.logRequest(request, requestedAt, serial === this.requestSerial ? "failed" : "stopped");
      if (serial === this.requestSerial) {
        this.request = undefined;
        this.failTurn(error);
      }
      return;
    }
    this.countTokens(reply.tokens);
    this.logRequest(request, requestedAt, "replied");
    if (serial !== this.requestSerial) {
      return;
    }
    // Answered: words that drop the reply from here on stop no request.
    this.request = undefined;
    this.stopsInARow = 0;
    await this.userDone(() => serial === this.requestSerial);
    if (serial !== this.requestSerial) {
      return;
    }
    await this.handleReply(reply);
  }

  /**
   * Requests that are stopped one after another are billed and answer nobody, so they get further
   * apart. The wait counts from the last request: words that come later than that wait for nothing.
   */
  private pauseAfterStops(): number {
    const paused = Math.min(this.stopsInARow - FREE_STOPS, MAX_PAUSED_STOPS);
    if (paused <= 0) {
      return 0;
    }
    return this.lastRequestAt + paused * this.timing.stoppedPauseMs - performance.now();
  }

  /**
   * A reply that comes while the user goes on speaking waits for their words: they can take back
   * what it answers. New words drop it; without any, it goes on once the page is quiet.
   */
  private async userDone(isAwaited: () => boolean): Promise<void> {
    let leftMs = this.speakingAt + this.timing.stillSpeakingMs - performance.now();
    while (leftMs > 0 && isAwaited()) {
      await sleep(leftMs);
      leftMs = this.speakingAt + this.timing.stillSpeakingMs - performance.now();
    }
  }

  /** How long the user waited for the model, also when no reply came of it. */
  private logRequest(
    request: ModelRequest,
    requestedAt: number,
    outcome: "replied" | "failed" | "stopped",
  ): void {
    const { retries, thinkingTokens, copy, copyTier } = request.effortSoFar();
    this.deps.log("model_request", {
      session: this.context.sessionId,
      outcome,
      ms: Date.now() - requestedAt,
      retries,
      ...(thinkingTokens === undefined ? {} : { thinkingTokens }),
      ...(copy === undefined ? {} : { copy }),
      ...(copyTier === undefined ? {} : { copyTier }),
    });
  }

  /** The API failed. The user hears a short sentence; the details stay in the log. */
  private failTurn(error: unknown): void {
    this.deps.log("model_error", { session: this.context.sessionId, ...describeApiError(error) });
    this.phase = "idle";
    this.say(this.failureSentence(error));
    this.logTurn();
  }

  /** Trying again in a moment helps with a fault of the API, not with one of the visitor's key. */
  private failureSentence(error: unknown): string {
    if (!this.context.onVisitorKey || !(error instanceof ModelApiError)) {
      return CANNOT_ANSWER;
    }
    if (error.kind === "quota") {
      return QUOTA_SPENT;
    }
    return error.kind === "key"
      ? keyRefused(PROVIDERS[this.deps.config.agentModel.provider].name)
      : CANNOT_ANSWER;
  }

  private async handleReply(reply: ModelReply): Promise<void> {
    const message: HistoryMessage = { role: "assistant", content: reply.content };
    if (reply.stopReason === "tool_use") {
      this.history.push(message);
      this.noteUnspokenText(textOf(reply.content));
      await this.runTools(toolUsesOf(reply.content));
      return;
    }
    if (reply.stopReason !== "end_turn") {
      this.discardReply(reply.stopReason);
      return;
    }
    const text = textOf(reply.content);
    if (text === "") {
      // Kept out of the history: the API refuses an assistant message without content.
      this.discardReply("no text", WHAT_NEXT);
      return;
    }
    // The reply is added to the history only once the user heard it to its end.
    const final: FinalReply = { message, sentence: undefined, isAnswer: this.isAnswering };
    this.finalReply = final;
    this.phase = "speaking";
    await this.previousSentenceEnded();
    if (this.finalReply !== final) {
      return;
    }
    final.sentence = this.say(text);
    this.logTurn();
  }

  /**
   * Only the sentences of the actions are spoken, so voice and screen stay together. Text beside
   * them stays in the history, where the model would take it for something the user heard.
   */
  private noteUnspokenText(text: string): void {
    if (text === "") {
      return;
    }
    this.deps.log("text_not_spoken", {
      session: this.context.sessionId,
      characters: text.length,
    });
    this.pending.push(textBlock(TEXT_NOT_SPOKEN));
  }

  /** A refusal, a reply cut at the token limit or one without text: nothing of it is spoken or run. */
  private discardReply(stopReason: string, sentence = COULD_NOT_FINISH): void {
    this.deps.log("reply_discarded", {
      session: this.context.sessionId,
      stopReason,
    });
    this.pending.push(textBlock(replyDiscarded(stopReason)));
    this.phase = "idle";
    this.say(sentence);
    this.logTurn();
  }

  private async previousSentenceEnded(signal?: AbortSignal): Promise<void> {
    const characters = this.speech.lastSaid?.text.length ?? 0;
    const waitMs = this.timing.speechWaitMs + characters * this.timing.speechMsPerCharacter;
    const outcome = await this.speech.ended(waitMs, signal);
    if (outcome === "timeout") {
      this.deps.log("speech_report_missing", { session: this.context.sessionId });
    }
  }

  private async runTools(uses: ToolUse[]): Promise<void> {
    this.phase = "tools";
    const askedBefore = this.saveQuestion;
    const abort = new AbortController();
    this.toolAbort = abort;
    const results: ContentBlock[] = [];
    const started = new Set<string>();
    const ran = this.runEach(uses, abort.signal, results, started);
    const reported = await this.reportedInTime(ran, abort.signal);
    if (this.toolAbort === abort) {
      this.toolAbort = undefined;
    }
    if (this.isEnded()) {
      return;
    }
    this.pending.push(...(reported ? results : this.withUnreported(uses, results, started, ran)));
    if (this.interruption === undefined) {
      const asked = this.saveQuestion !== askedBefore ? this.saveQuestion : undefined;
      // Only while the question is the last thing said: a later read-back may have failed.
      if (
        asked !== undefined &&
        this.speech.lastSaid === asked &&
        ASKING_TOOLS.has(uses.at(-1)?.name ?? "")
      ) {
        // The user has a question to answer: the results go to the model with that answer.
        this.phase = "speaking";
        this.logTurn();
        return;
      }
      await this.sendRequest();
      return;
    }
    if (this.interruption.words.length > 0 || this.interruption.expired) {
      // Words said meanwhile are the ones to answer now.
      this.isAnswering ||= this.interruption.words.length > 0;
      this.flushInterruption();
      await this.sendRequest();
      return;
    }
    // The action reported; the user's words are still on their way.
    this.phase = "idle";
  }

  private async runEach(
    uses: ToolUse[],
    signal: AbortSignal,
    results: ContentBlock[],
    started: Set<string>,
  ): Promise<void> {
    // An action that did not report earlier may still drive the browser: wait for it first.
    await this.stalledTools;
    let changeFailed = false;
    let notStarted = false;
    for (const use of uses) {
      started.add(use.id);
      const { name } = use;
      // The user would hear or save the old values. While a new contact was not started, a change
      // meant for it would also go to the contact still on the form.
      const isPointless =
        (changeFailed && ASKING_TOOLS.has(name)) ||
        (notStarted && name !== "start_new_contact" && CHANGES_VALUES.has(name));
      const outcome: ToolOutcome =
        isPointless && !signal.aborted
          ? { text: CHANGE_FAILED, isError: true }
          : await this.runTool(use, signal);
      const isError = outcome.isError === true;
      changeFailed ||= CHANGES_VALUES.has(name) && (isError || outcome.isPartial === true);
      if (name === "start_new_contact") {
        notStarted = isError;
      }
      results.push({
        type: "tool_result",
        tool_use_id: use.id,
        content: outcome.text,
        ...(outcome.isError === true ? { is_error: true } : {}),
      });
      if (outcome.action !== undefined) {
        this.context.port.action(outcome.action, outcome.form);
      }
    }
  }

  /**
   * True once every tool reported. False when an interruption came and the action in
   * progress did not report within `actionReportMs` after it: the call goes on without it.
   */
  private reportedInTime(ran: Promise<void>, signal: AbortSignal): Promise<boolean> {
    return new Promise((resolve, reject) => {
      let timer: NodeJS.Timeout | undefined;
      const onAbort = () => {
        timer = setTimeout(() => {
          resolve(false);
        }, this.timing.actionReportMs);
      };
      const settle = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
      };
      signal.addEventListener("abort", onAbort, { once: true });
      if (signal.aborted) {
        onAbort();
      }
      ran.then(
        () => {
          settle();
          resolve(true);
        },
        (error: unknown) => {
          settle();
          reject(error instanceof Error ? error : new Error("A tool run failed."));
        },
      );
    });
  }

  /**
   * The results to send when the interrupted action did not report: one for each tool, the
   * stalled one saying its outcome is not known. Its real result follows as a note.
   */
  private withUnreported(
    uses: ToolUse[],
    results: ContentBlock[],
    started: Set<string>,
    ran: Promise<void>,
  ): ContentBlock[] {
    const answered = new Set(results.map((result) => result["tool_use_id"]));
    const missing = uses.filter((use) => !answered.has(use.id));
    const stalled = new Set(missing.filter((use) => started.has(use.id)).map((use) => use.id));
    this.deps.log("action_report_missing", {
      session: this.context.sessionId,
      tools: missing
        .filter((use) => stalled.has(use.id))
        .map((use) => use.name)
        .join(","),
    });
    const delivered: ContentBlock[] = [
      ...results,
      ...missing.map((use) => ({
        type: "tool_result",
        tool_use_id: use.id,
        content: stalled.has(use.id) ? UNREPORTED : NOT_EXECUTED,
        ...(stalled.has(use.id) ? { is_error: true } : {}),
      })),
    ];
    const settled = () => {
      this.stalledTools = undefined;
    };
    this.stalledTools = ran.then(() => {
      for (const late of results.filter((result) => stalled.has(result["tool_use_id"] as string))) {
        this.lateNotes.push(textBlock(lateResult(String(late["content"]))));
      }
      settled();
    }, settled);
    return delivered;
  }

  private async runTool(use: ToolUse, signal: AbortSignal): Promise<ToolOutcome> {
    if (signal.aborted) {
      if (FORM_ACTIONS.has(use.name)) {
        this.leftUndone();
      }
      return { text: NOT_EXECUTED };
    }
    const parsed = parseToolCall(use.name, use.input);
    if (!parsed.ok) {
      return { text: parsed.error, isError: true };
    }
    try {
      return await this.execute(parsed.call, signal);
    } catch (error) {
      this.deps.log("tool_failed", {
        session: this.context.sessionId,
        tool: parsed.call.name,
        error: error instanceof Error ? error.name : "unknown",
      });
      return {
        text: "The action failed unexpectedly. Tell the user, and ask whether to try again.",
        isError: true,
      };
    }
  }

  /** Speaks the action's sentence once the previous one has ended. False when interrupted. */
  private async narrate(sentence: string, signal: AbortSignal): Promise<boolean> {
    await this.previousSentenceEnded(signal);
    if (signal.aborted) {
      return false;
    }
    this.say(sentence);
    return true;
  }

  /** The form may hold something new; `unsaved` tells whether it holds values not saved yet. */
  private formChanged(unsaved: boolean): void {
    this.gate.formChanged();
    this.unsavedForm = unsaved;
    if (unsaved && !this.gate.questionIsOpen) {
      // The user sees the new values from now on, and may ask for the save at once. Unless the
      // question about the old ones is still open: their next words can be the answer to it.
      const now = this.gate.now();
      const sentences = this.lastReading?.before.sentences ?? Math.max(0, now.sentences - 1);
      this.gate.userKnowsForm({ ...now, sentences });
    }
  }

  /** A change the user asked for was not made: they have to hear the form before a save. */
  private leftUndone(): void {
    this.gate.formChanged();
  }

  private async execute(call: ToolCall, signal: AbortSignal): Promise<ToolOutcome> {
    if (call.name === "list_accounts") {
      const listed = await this.context.driver.listAccounts();
      return listed.ok ? describeAccountNames(listed.names, listed.total) : failed(listed);
    }
    if (call.name === "read_back") {
      return this.readBack(call.input.whole_form_again === true, signal);
    }
    if (call.name === "save_contact") {
      return this.save(call.input, signal);
    }
    // Before the sentence, which would tell the user that another contact is being created.
    if (call.name === "start_new_contact" && (await this.holdsUnsaved())) {
      return { text: this.saveUnconfirmed ? FORM_MAY_BE_STORED : FORM_NOT_SAVED, isError: true };
    }
    if (call.name === "start_new_contact" && this.emptiedBy !== undefined) {
      this.contactLeft(this.emptiedBy);
    }
    if (call.name === "fill_form" || call.name === "start_new_contact") {
      const unheard = this.unheardIn(call.input.fields ?? {});
      if (unheard.length > 0) {
        this.deps.log("detail_not_heard", { session: this.context.sessionId });
        return {
          text: detailNotHeard(unheard, call.name),
          isError: true,
        };
      }
    }
    if (!(await this.narrate(call.input.say, signal))) {
      if (FORM_ACTIONS.has(call.name)) {
        this.leftUndone();
      }
      return { text: NOT_EXECUTED };
    }
    if (FORM_ACTIONS.has(call.name)) {
      // Before the driver runs: a failure partway can leave the form changed.
      this.gate.formChanged();
      if (call.name === "start_new_contact" || call.name === "cancel_form") {
        // What the user heard was about the contact they leave.
        this.heardForm = undefined;
        this.knownSimilar.clear();
        this.toldSimilar = undefined;
        this.lastReading = undefined;
      }
    }
    const latestMessage = this.gate.userMessages.length - 1;
    const wasUnsaved = this.unsavedForm;
    const outcome = await this.act(call, signal);
    if (wasUnsaved && !this.unsavedForm) {
      if (call.name === "fill_form" || call.name === "clear_account") {
        this.emptiedBy = latestMessage;
      } else {
        this.contactLeft(latestMessage);
      }
    }
    // The action had started, so a failure after the interruption says nothing of what it did.
    return outcome.isError === true && signal.aborted
      ? { text: STOPPED_PARTWAY, isError: true }
      : outcome;
  }

  /** The email address and phone number among these values that the user did not give. */
  private unheardIn({ emailAddress = "", phoneNumber = "" }: FieldValues): string[] {
    const { userMessages } = this.gate;
    const unheard = unheardDetails(
      { emailAddress, phoneNumber },
      {
        current: userMessages.slice(this.messagesBeforeContact),
        earlier: [...userMessages.slice(0, this.messagesBeforeContact), ...this.acceptedDetails],
      },
    );
    if (unheard.length === 0) {
      this.acceptedDetails.push(...[emailAddress, phoneNumber].filter((value) => value !== ""));
    }
    return unheard;
  }

  /**
   * The contact was saved or dropped. The message that asked for it can already be about the next
   * one: "Yes, and then add Olha, olha at example dot com."
   */
  private contactLeft(latestMessage: number): void {
    this.messagesBeforeContact = Math.max(0, latestMessage);
    this.emptiedBy = undefined;
  }

  /**
   * Whether opening a new form would drop values. The page tells: an action that failed or was
   * interrupted can leave the form with more or less than the agent counted.
   */
  private async holdsUnsaved(): Promise<boolean> {
    const read = await this.context.driver.readForm();
    return read.ok ? !isEmptyForm(read.form) : this.unsavedForm;
  }

  /**
   * The list, the form and what the user said so far, without asking the model in between: each
   * request to it is a wait in silence.
   */
  private async startContact(
    fields: FieldValues | undefined,
    signal: AbortSignal,
  ): Promise<ToolOutcome> {
    const { driver, port } = this.context;
    const opened = await driver.openContacts(signal);
    if (!opened.ok) {
      return failed(opened);
    }
    this.unsavedForm = false;
    if (signal.aborted) {
      return {
        ...LIST_OPENED,
        text: "The Contacts list is open, but no form was opened: the user interrupted.",
      };
    }
    const started = await driver.startNewContact(signal);
    if (!started.ok) {
      // The click can open the form before the step fails. Told here: after an interruption the
      // failure is reported to the model in other words, without the action.
      const { action, form } = driver.isFormOpen() ? FORM_OPENED : LIST_OPENED;
      port.action(action, form);
      return failed(started);
    }
    this.formChanged(false);
    this.earlierUnconfirmed ||= this.saveUnconfirmed;
    this.saveUnconfirmed = false;
    // The names come as empty strings when the user has not said them.
    const given = Object.fromEntries(Object.entries(fields ?? {}).filter(([, value]) => value));
    if (Object.keys(given).length === 0) {
      return { ...FORM_OPENED, text: "An empty form for a new contact is open." };
    }
    port.action(FORM_OPENED.action, FORM_OPENED.form);
    return this.fill(given, signal);
  }

  private async fill(fields: FieldValues, signal: AbortSignal): Promise<ToolOutcome> {
    const filled = await this.context.driver.fillForm(definedOnly(fields), signal);
    if (!filled.ok) {
      const holdsValues =
        filled.form === null ? Object.keys(filled.filled).length > 0 : !isEmptyForm(filled.form);
      this.unsavedForm ||= holdsValues;
      return describeFillFailure(filled);
    }
    this.formChanged(!isEmptyForm(filled.form));
    if (filled.interrupted && filled.notFilled.length > 0) {
      this.leftUndone();
    }
    return describeFill(filled);
  }

  private async act(
    call: Exclude<ToolCall, { name: "list_accounts" | "read_back" | "save_contact" }>,
    signal: AbortSignal,
  ): Promise<ToolOutcome> {
    const { driver } = this.context;
    switch (call.name) {
      case "open_contacts": {
        const opened = await driver.openContacts(signal);
        if (!opened.ok) {
          return failed(opened);
        }
        this.unsavedForm = false;
        return { ...LIST_OPENED, text: "The Contacts list is open." };
      }
      case "start_new_contact": {
        return this.startContact(call.input.fields, signal);
      }
      case "fill_form": {
        return this.fill(call.input.fields, signal);
      }
      case "select_account": {
        const selected = await driver.selectAccount(call.input.name, signal);
        if (!selected.ok) {
          return failed(selected);
        }
        // Without a match nothing was typed that stays, so an empty form is still empty.
        this.formChanged(this.unsavedForm || selected.linked !== null);
        return describeAccount(selected);
      }
      case "clear_account": {
        const cleared = await driver.clearAccount(signal);
        if (!cleared.ok) {
          return failed(cleared);
        }
        // The account can be the last thing the form held.
        this.formChanged(await this.holdsUnsaved());
        return { text: "No account is linked now.", action: "Removed the account", form: "open" };
      }
      case "cancel_form": {
        const cancelled = await driver.cancel(signal);
        if (!cancelled.ok) {
          return failed(cancelled);
        }
        this.formChanged(false);
        return {
          text: "The form was closed without saving.",
          action: "Closed the form without saving",
          form: "closed",
        };
      }
      case "find_contacts": {
        const found = await driver.findContacts(call.input.query, signal);
        return found.ok ? describeContacts(found.contacts, found.total) : failed(found);
      }
      case "open_record": {
        const record = await driver.openRecord(call.input.id, signal);
        if (!record.ok) {
          return failed(record);
        }
        this.unsavedForm = false;
        return {
          ...describeForm("The record is open. It holds:", record.record),
          action: "Opened the record",
          form: "closed",
        };
      }
      case "highlight": {
        const shown = await driver.highlight(call.input.target, signal);
        return shown.ok ? { text: "Highlighted." } : failed(shown);
      }
    }
  }

  /**
   * Reads the form, speaks its values and, once they were heard, asks whether to save. A form the
   * user already knows is not read again, unless they ask for it: they only hear the question.
   */
  private async readBack(wholeAgain: boolean, signal: AbortSignal): Promise<ToolOutcome> {
    await this.previousSentenceEnded(signal);
    if (signal.aborted) {
      return { text: NOT_EXECUTED };
    }
    const read = await this.context.driver.readForm();
    if (signal.aborted) {
      return { text: NOT_EXECUTED };
    }
    if (!read.ok) {
      return failed(read);
    }
    const { form } = read;
    if (!wholeAgain && this.hasBeenRead()) {
      this.askAgain();
      return describeForm(
        `The user already knows this form, so they were only asked "${SAVE_QUESTION}" again. ${WHAT_ALLOWS_A_SAVE} The form holds:`,
        form,
      );
    }
    const changes =
      wholeAgain || this.heardForm === undefined
        ? undefined
        : changesSentence(form, this.heardForm);
    const before = this.gate.now();
    const values = this.say(changes ?? readBackSentence(form));
    if (isEmptyForm(form)) {
      return { text: "The form is empty, and the user was told so. There is nothing to save yet." };
    }
    this.lastReading = { values, form, before };
    this.reading = values;
    await this.previousSentenceEnded(signal);
    this.reading = undefined;
    if (signal.aborted) {
      return describeForm(
        "The user interrupted while the form was being read aloud, and was not asked whether to save. If those words themselves agree to the contact or ask for it, however they put it, call save_contact now with them. Otherwise deal with what they said first: what they asked for before no longer counts. The form holds:",
        form,
      );
    }
    this.askToSave();
    return describeForm(
      `${changes === undefined ? "The form was" : "What changed in the form was"} read aloud to the user, and then they were asked "${SAVE_QUESTION}". ${WHAT_ALLOWS_A_SAVE} The form holds:`,
      form,
    );
  }

  /**
   * Whether the form was read to the user as it is now, also when they cut it off: they see it on
   * the screen, and hearing it from the start each time they speak is what they stopped.
   */
  private hasBeenRead(): boolean {
    const { before, values } = this.lastReading ?? {};
    return (
      before?.formVersion === this.gate.now().formVersion &&
      values?.end !== undefined &&
      !heardNothingOf(values)
    );
  }

  private askToSave(): void {
    this.saveQuestion = this.say(SAVE_QUESTION);
    this.gate.asked();
  }

  /**
   * Asks about a form the user knows. An answer can hold the echo of the question, and of what
   * the agent said right before it: since the user's latest message, or since the sentence given.
   */
  private askAgain(sentences = this.gate.sentencesBeforeLatest): void {
    this.gate.userKnowsForm({ ...this.gate.now(), sentences });
    this.askToSave();
  }

  private async save(input: SaveInput, signal: AbortSignal): Promise<ToolOutcome> {
    if (this.saveUnconfirmed) {
      this.deps.log("save_refused", { session: this.context.sessionId, reason: "unconfirmed" });
      return { text: MAY_BE_STORED, isError: true };
    }
    const decision = this.gate.check({
      quote: input.user_confirmation,
      agrees: input.latest_message === "agrees_or_asks_to_save",
    });
    if (!decision.allowed) {
      this.deps.log("save_refused", { session: this.context.sessionId, reason: decision.reason });
      return { text: decision.message, isError: true };
    }
    if (!(await this.narrate(input.say, signal))) {
      return { text: "Not saved: the user interrupted." };
    }
    this.gate.consentUsed();
    const consent = this.gate.userMessages.length - 1;
    const saving = this.clickSave(signal);
    this.saving = saving;
    const outcome = await saving;
    this.saving = undefined;
    if (outcome.ok || outcome.reason === "unknown") {
      this.contactLeft(consent);
    }
    if (outcome.ok) {
      this.deps.log("contact_saved", { session: this.context.sessionId, id: outcome.id });
      this.savedName = contactName(outcome.stored) || "you gave me";
      this.formChanged(false);
      // At once: the next sentence still waits for the end of the one before the save.
      this.context.port.action("Saved the contact", "closed");
      const told = await this.narrate(savedRecordSentence(outcome.stored), signal);
      this.savedNotice = told ? this.speech.lastSaid : undefined;
      return describeSave(outcome, { told, late: this.stalledTools !== undefined });
    }
    if (outcome.reason === "unknown") {
      this.saveUnconfirmed = true;
      // With an id the browser shows the new record: the form is gone.
      this.unsavedForm &&= outcome.id === undefined;
      this.deps.log("save_unconfirmed", {
        session: this.context.sessionId,
        ...(outcome.id === undefined ? {} : { id: outcome.id }),
      });
      return describeSave(outcome, { late: this.stalledTools !== undefined });
    }
    this.deps.log("save_failed", { session: this.context.sessionId, reason: outcome.reason });
    if (outcome.reason === "duplicate") {
      const told = await this.askAboutSimilar(outcome.existing ?? [], signal);
      return describeSave(outcome, { told });
    }
    // Set only while an action runs on after the call went on without its result.
    return describeSave(outcome, { late: this.stalledTools !== undefined });
  }

  /** Whether the user was told that the CRM has contacts like this one, and asked what to do. */
  private async askAboutSimilar(
    listed: readonly ContactSummary[],
    signal: AbortSignal,
  ): Promise<boolean> {
    await this.previousSentenceEnded(signal);
    // Naming one the user knows would hide the new one behind "1 more".
    const existing = listed.filter(({ id }) => !this.knownSimilar.has(id));
    if (existing.length === 0 || signal.aborted) {
      return false;
    }
    const { sentences } = this.gate.now();
    const knowsOthers = this.knownSimilar.size > 0;
    const told = this.say(similarSentence(existing, knowsOthers), "similar_contact");
    this.toldSimilar = {
      sentence: told,
      heardEnough: similarHeardEnough(existing, knowsOthers),
      existing,
    };
    this.reading = told;
    await this.previousSentenceEnded(signal);
    this.reading = undefined;
    if (signal.aborted) {
      // What was heard of it is reported after the interruption: `learnSimilar` looks then.
      return false;
    }
    // Without a report of its end the user may not have heard it.
    this.learnSimilar();
    // The name in it can come back as an answer: "Wright" as "right".
    this.askAgain(sentences);
    return true;
  }

  /** Cut off by "yes, create it" once enough was heard: the user knows, and must not be told again. */
  private learnSimilar(): void {
    const told = this.toldSimilar;
    const end = told?.sentence.end;
    if (told === undefined || end === undefined) {
      return;
    }
    if (end.complete || end.spoken.startsWith(told.heardEnough)) {
      this.knowSimilar(told.existing);
    }
  }

  private knowSimilar(existing: readonly ContactSummary[]): void {
    for (const { id } of existing) {
      this.knownSimilar.add(id);
    }
    this.toldSimilar = undefined;
  }

  /** A save that throws may have clicked already, so its outcome is not known. */
  private async clickSave(signal: AbortSignal): Promise<SaveOutcome> {
    try {
      return await this.context.driver.save(signal, this.knownSimilar);
    } catch (error) {
      this.deps.log("tool_failed", {
        session: this.context.sessionId,
        tool: "save_contact",
        error: error instanceof Error ? error.name : "unknown",
      });
      return { ok: false, reason: "unknown", error: "The save did not finish." };
    }
  }
}

/** Makes the agent for each call. */
export function createContactAgent(deps: AgentDeps): CreateAgent {
  return (context) => new ContactAgent(deps, context);
}
