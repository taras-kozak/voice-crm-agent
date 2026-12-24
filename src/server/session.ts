// One call: one browser context, one agent, and one WebSocket connection at a time. Nothing that
// costs anything (a browser, a login on the demo, a request to the model) starts before the page
// sent `start_call` and passed the checks. When the connection is cut, the call is kept for a while
// and goes on over the connection the page returns on (`../shared/resume.ts`).
import { randomBytes, randomUUID } from "node:crypto";

import { WebSocket, type RawData } from "ws";

import {
  parseClientMessage,
  type ClientMessage,
  type EndReason,
  type ServerMessage,
} from "../shared/protocol.ts";
import { CUT_CODE, isCounted, RESUME_MS, RETURNING_CODE } from "../shared/resume.ts";
import type { CallAgent, CreateAgent } from "./call-agent.ts";
import type { Config } from "./config.ts";
import type { CrmCall, OpenCrm } from "./crm/call.ts";
import {
  type AddressCalls,
  type AddressRefusal,
  codeMatches,
  type CallSlots,
  type DailyBudget,
} from "./limits.ts";
import type { Logger } from "./log.ts";
import { messageBytes, messageText } from "./message-text.ts";
import type { CheckKey } from "./model-api.ts";
import type { ScreenStream } from "./screencast.ts";
import { Transcriber, type Transcribe } from "./transcriber.ts";

/** A connection that has not started a call after this long is closed. */
const START_CALL_TIMEOUT_MS = 10_000;
/** How long a closing sentence may take before the call is closed anyway. */
const GOODBYE_TIMEOUT_MS = 12_000;
/** How long the page may take to answer a close before its connection is cut. */
const CLOSE_TIMEOUT_MS = 5_000;
/** The page is pinged this often; a connection that misses one pong is closed. */
const HEARTBEAT_MS = 20_000;
/** How long a clicked save may take to report before the browser under it is closed anyway. */
const CLICKED_SAVE_MS = 15_000;
/**
 * Messages kept for a page that may return. Only a page that asks for answers without end gets this
 * many; its call can then no longer be resumed.
 */
const MAX_KEPT_MESSAGES = 5_000;
/**
 * No frame is sent while this much is still waiting in the socket. A page that confirms frames
 * it has not received would otherwise make them pile up in the server's memory.
 */
const MAX_BUFFERED_FRAME_BYTES = 1024 * 1024;

/**
 * Text is never dropped, so a page that leaves this much of it unread is cut off instead. Above
 * the frame limit, so frames alone never reach it.
 */
const MAX_BUFFERED_BYTES = 4 * 1024 * 1024;

const POLICY_VIOLATION = 1008;
const NORMAL_CLOSURE = 1000;

export interface SessionDeps {
  config: Config;
  log: Logger;
  slots: CallSlots;
  addressCalls: AddressCalls;
  budget: DailyBudget;
  checkKey: CheckKey;
  /**
   * Writes speech down on the key the call runs on. Undefined when no model does: the page then
   * uses its own words.
   */
  transcribe: Transcribe | undefined;
  openCrm: OpenCrm;
  createAgent: CreateAgent;
  startCallTimeoutMs?: number;
  heartbeatMs?: number;
  goodbyeTimeoutMs?: number;
  closeTimeoutMs?: number;
  resumeMs?: number;
  clickedSaveMs?: number;
}

type Refusal = Extract<
  ServerMessage["type"],
  | "denied"
  | "busy"
  | "address_open"
  | "address_time"
  | "key_required"
  | "key_rejected"
  | "budget_spent"
  | "error"
>;

/** The page sends none, so whoever sends this many is not the page. Each one is a line in the log. */
const MAX_INVALID_MESSAGES = 20;

type StartCall = Extract<ClientMessage, { type: "start_call" }>;
type ResumeCall = Extract<ClientMessage, { type: "resume_call" }>;

/** The calls a page can return to, under the secret each page was given. */
export type KeptCalls = Map<string, CallSession>;

/** The messages an open call passes to its agent. */
type CallMessage = Exclude<
  ClientMessage,
  { type: "start_call" | "resume_call" | "ping" | "end_call" | "frame_ack" }
>;

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "unknown";
}

export class CallSession {
  /** Settles once the call is over and everything it opened is closed. */
  readonly ended: Promise<void>;
  private markEnded: () => void = () => undefined;
  private readonly id = randomUUID().slice(0, 8);
  /** Undefined while the call waits for its page to return. */
  private socket: WebSocket | undefined;
  private readonly deps: SessionDeps;
  /** Where the page connects from, when that is known. */
  private readonly address: string | undefined;
  private readonly calls: KeptCalls;
  /** Gives the call back to its page. Never logged: whoever has it gets the call. */
  private secret: string | undefined;
  /** What was sent to the page in this call, to repeat what a cut connection lost. */
  private readonly sent: string[] = [];
  /** How many messages of the page arrived in this call. */
  private received = 0;
  /**
   * How many messages the page needs to have for the user to know where the call is: all that were
   * sent when it last returned. Words it repeats can be older than what it had by then.
   */
  private neededToKnow = 0;
  /** Cancels the session's requests (the key check) once the call is over. */
  private readonly closing = new AbortController();
  private state: "waiting" | "starting" | "open" | "ending" | "closed" = "waiting";
  /** The running `start`: what it opens is closed only once it has settled. */
  private starting: Promise<void> | undefined;
  private release: (() => void) | undefined;
  private crm: CrmCall | undefined;
  private screen: ScreenStream | undefined;
  /** The page confirmed a frame before the stream that sent it was handed to the session. */
  private frameAckedEarly = false;
  /** The page returned before that stream was handed over, maybe without the frame it sent. */
  private refreshLater = false;
  private invalidMessages = 0;
  private agent: CallAgent | undefined;
  private transcriber: Transcriber | undefined;
  private startTimer: NodeJS.Timeout | undefined;
  private idleTimer: NodeJS.Timeout | undefined;
  private durationTimer: NodeJS.Timeout | undefined;
  private heartbeat: NodeJS.Timeout | undefined;
  private closeTimer: NodeJS.Timeout | undefined;
  private returnTimer: NodeJS.Timeout | undefined;
  private answeredPing = true;

  constructor(socket: WebSocket, deps: SessionDeps, calls: KeptCalls, address?: string) {
    this.ended = new Promise((resolve) => {
      this.markEnded = resolve;
    });
    this.deps = deps;
    this.calls = calls;
    this.address = address;
    this.connect(socket);
    this.startTimer = setTimeout(() => {
      deps.log("connection_closed_without_call", { session: this.id, reason: "timeout" });
      this.closeSocket(POLICY_VIOLATION, "no start_call");
    }, deps.startCallTimeoutMs ?? START_CALL_TIMEOUT_MS);
  }

  /** Ends the call now, without keeping it for its page: the server stops. */
  stop(): void {
    this.forgetSecret();
    if (this.socket === undefined) {
      this.dispose();
    } else {
      this.socket.terminate();
    }
  }

  /**
   * Makes this the call's connection. The listeners stay on the socket, so each acts only while its
   * socket is the current one: a call can move to another, and a socket to another call.
   */
  private connect(socket: WebSocket): void {
    this.socket = socket;
    this.answeredPing = true;
    clearInterval(this.heartbeat);
    // A connection whose peer vanished without closing it (a dropped network) is found here,
    // instead of holding its browser until the idle limit.
    this.heartbeat = setInterval(() => {
      this.checkHeartbeat(socket);
    }, this.deps.heartbeatMs ?? HEARTBEAT_MS);
    socket.on("pong", () => {
      if (this.socket === socket) {
        this.answeredPing = true;
      }
    });
    socket.on("message", (data, isBinary) => {
      if (this.socket === socket) {
        this.onMessage(data, isBinary);
      }
    });
    socket.on("close", (code) => {
      if (this.socket === socket) {
        this.onClose(code);
      }
    });
    // A frame that breaks the rules, such as an oversized one: `ws` closes the connection, and
    // "close" follows with the code of a cut one. The server ended it, so the call is not kept.
    socket.on("error", (error) => {
      if (this.socket === socket) {
        this.deps.log("socket_error", { session: this.id, error: error.name });
        this.forgetSecret();
      }
    });
  }

  private checkHeartbeat(socket: WebSocket): void {
    if (!this.answeredPing) {
      this.deps.log("connection_lost", { session: this.id });
      socket.terminate();
      return;
    }
    this.answeredPing = false;
    socket.ping();
  }

  /** Gives this connection to the call the page returns to. This session has then done its part. */
  private handOver({ call, received }: ResumeCall): void {
    const kept = this.calls.get(call);
    const socket = this.socket;
    if (socket === undefined || kept === undefined || received > kept.sent.length) {
      this.deps.log("resume_refused", { session: this.id });
      this.send({ type: "call_gone" });
      this.closeSocket(POLICY_VIOLATION, "no such call");
      return;
    }
    this.state = "closed";
    this.socket = undefined;
    this.clearTimers();
    clearInterval(this.heartbeat);
    kept.resume(socket, received);
    this.markEnded();
  }

  /**
   * The page is back: the call goes on over this connection, from where the page's messages end.
   * Called by the session this connection came to.
   */
  resume(socket: WebSocket, received: number): void {
    const old = this.socket;
    clearTimeout(this.returnTimer);
    this.connect(socket);
    // The server may not have noticed yet that this one is dead.
    old?.terminate();
    this.transcriber?.dropAudio();
    this.neededToKnow = this.sent.length;
    if (this.state === "open") {
      // The user could not be heard meanwhile: the silence was not theirs.
      this.armIdleTimer();
    }
    this.deps.log("call_resumed", {
      session: this.id,
      repeated: this.sent.length - received,
    });
    this.send({ type: "call_resumed", received: this.received });
    for (const text of this.sent.slice(received)) {
      this.transmit(text);
    }
    this.refreshLater = this.screen === undefined;
    this.screen?.refresh();
  }

  /** From here no page can return to the call. */
  private forgetSecret(): void {
    if (this.secret !== undefined) {
      this.calls.delete(this.secret);
    }
  }

  private isKept(): boolean {
    return this.secret !== undefined && this.calls.has(this.secret);
  }

  private onMessage(data: RawData, isBinary: boolean): void {
    // `ws` still delivers messages while the closing handshake runs: a `start_call` in that
    // window would open a browser for a connection the server has already given up.
    if (this.socket?.readyState !== WebSocket.OPEN) {
      return;
    }
    if (isBinary && this.state !== "waiting") {
      // Speech from before the call listens, or from during the goodbye, goes nowhere.
      if (this.state === "open") {
        this.transcriber?.audio(messageBytes(data));
      }
      return;
    }
    const parsed = isBinary
      ? ({ ok: false, type: "binary" } as const)
      : parseClientMessage(messageText(data));
    if (!isBinary && this.secret !== undefined) {
      // Also one that does not parse: the page counted it when it sent it.
      this.received += isCounted(parsed.ok ? parsed.message.type : parsed.type) ? 1 : 0;
    }
    if (this.state === "waiting") {
      this.onFirstMessage(parsed.ok ? parsed.message : undefined, parsed.ok ? "" : parsed.type);
      return;
    }
    if (!parsed.ok) {
      this.onInvalidMessage(parsed.type);
      return;
    }
    this.dispatch(parsed.message);
  }

  private onInvalidMessage(type: string): void {
    this.deps.log("message_ignored", { session: this.id, type });
    this.invalidMessages += 1;
    if (this.invalidMessages >= MAX_INVALID_MESSAGES) {
      this.closeSocket(POLICY_VIOLATION, "too many invalid messages");
    }
  }

  /** Only `start_call` or `resume_call` may come first: anything else closes the connection. */
  private onFirstMessage(message: ClientMessage | undefined, invalidType: string): void {
    if (message?.type === "start_call") {
      const starting = this.start(message);
      this.starting = starting;
      starting.catch((error: unknown) => {
        if (this.stopped()) {
          // The call is over already. Its CRM page was closed or lost, which made the start fail.
          return;
        }
        this.deps.log("call_start_failed", { session: this.id, error: errorName(error) });
        this.refuse("error");
      });
      return;
    }
    if (message?.type === "resume_call") {
      this.handOver(message);
      return;
    }
    this.deps.log("connection_closed_without_call", {
      session: this.id,
      reason: "unexpected message",
      type: message?.type ?? invalidType,
    });
    this.closeSocket(POLICY_VIOLATION, "start_call expected");
  }

  private dispatch(message: ClientMessage): void {
    if (message.type === "start_call" || message.type === "resume_call") {
      // One call per connection.
      return;
    }
    if (message.type === "ping") {
      this.send({ type: "pong" });
      return;
    }
    if (message.type === "end_call") {
      // Also while the browser starts: the start then stops at its next step.
      this.finish("user");
      return;
    }
    if (message.type === "frame_ack") {
      // Also while the call starts (the first frame can arrive first) and during the goodbye.
      this.ackFrame();
      return;
    }
    const agent = this.agent;
    if (agent === undefined) {
      return;
    }
    // During the goodbye the page still reports speech; it no longer talks.
    if (this.state === "ending" && message.type !== "speech_done") {
      return;
    }
    this.toAgent(() => {
      this.route(message, agent);
    });
  }

  private ackFrame(): void {
    if (this.screen === undefined) {
      this.frameAckedEarly = true;
    } else {
      this.screen.ack();
    }
  }

  private route(message: CallMessage, agent: CallAgent): void {
    switch (message.type) {
      case "user_text":
        this.armIdleTimer();
        agent.userText(
          message.text,
          message.notEcho === true,
          (message.received ?? 0) < this.neededToKnow,
        );
        break;
      case "interrupt":
        this.armIdleTimer();
        agent.interrupt(message.spoken, message.approximate);
        break;
      case "activity":
        this.armIdleTimer();
        agent.activity();
        break;
      case "transcribe":
        this.armIdleTimer();
        this.transcriber?.finish(message.id);
        break;
      case "speech_done":
        agent.speechDone(message.id, message.complete, message.spoken, message.approximate);
        break;
    }
  }

  /** Runs one call into the agent: a throw ends this call, not the process. */
  private toAgent(action: () => void): void {
    try {
      action();
    } catch (error) {
      this.deps.log("agent_failed", { session: this.id, error: errorName(error) });
      this.finish("error");
    }
  }

  private async start(message: StartCall): Promise<void> {
    const { config, log } = this.deps;
    this.state = "starting";
    clearTimeout(this.startTimer);
    // The code decides who may use the machine, whoever pays for the model.
    if (config.accessCode !== undefined && !codeMatches(config.accessCode, message.code)) {
      this.refuse("denied");
      return;
    }
    const noPlace = this.takePlace();
    if (noPlace !== undefined) {
      this.refuse(noPlace);
      return;
    }
    const onVisitorKey = message.key !== undefined;
    const key = message.key ?? config.modelKeys[config.agentModel.provider];
    if (key === undefined) {
      this.refuse("key_required");
      return;
    }
    const refusal = await this.keyRefusal(key, onVisitorKey);
    if (this.stopped() || this.socket?.readyState !== WebSocket.OPEN) {
      // The page left while its key was being checked, or the server stops: start no browser.
      return;
    }
    if (refusal !== undefined) {
      this.refuse(refusal);
      return;
    }
    this.secret = randomBytes(24).toString("base64url");
    this.calls.set(this.secret, this);
    this.send({ type: "call_started", resume: this.secret });
    log("call_started", {
      session: this.id,
      credential: onVisitorKey ? "visitor" : "server",
      // Without it the limits per address do not hold: the network hides the visitors.
      addressKnown: this.address !== undefined,
    });
    await this.openCall(key, onVisitorKey);
  }

  /** Takes a place for the call, or returns why there is none. */
  private takePlace(): "busy" | AddressRefusal | undefined {
    const releaseSlot = this.deps.slots.acquire();
    if (releaseSlot === undefined) {
      return "busy";
    }
    const endForAddress = this.deps.addressCalls.start(this.address);
    if (typeof endForAddress === "string") {
      releaseSlot();
      return endForAddress;
    }
    this.release = () => {
      releaseSlot();
      endForAddress();
    };
    return undefined;
  }

  /**
   * Opens the browser, the screen and the agent. Whatever is opened is kept on the session
   * before the next step, so a page that leaves in between gets it closed by `dispose`.
   */
  private async openCall(key: string, onVisitorKey: boolean): Promise<void> {
    const opened = await this.deps.openCrm();
    if (!opened.ok) {
      this.deps.log("crm_unreachable", { session: this.id, error: opened.error });
      this.finish("crm_unreachable");
      return;
    }
    const crm = opened.call;
    this.crm = crm;
    if (this.stopped()) {
      return;
    }
    crm.onLost(() => {
      this.deps.log("crm_lost", { session: this.id });
      this.finish("crm_unreachable");
    });
    this.screen = await crm.startScreen((frame) => this.sendFrame(frame));
    if (this.frameAckedEarly) {
      this.frameAckedEarly = false;
      this.screen.ack();
    }
    if (this.refreshLater) {
      this.refreshLater = false;
      this.screen.refresh();
    }
    if (this.stopped()) {
      return;
    }
    const agent = this.deps.createAgent({
      sessionId: this.id,
      driver: crm.driver,
      key,
      onVisitorKey,
      port: {
        say: (id, text, about) => {
          this.send({ type: "say", id, text, about });
        },
        action: (text, form) => {
          this.send({ type: "action", text, form });
        },
      },
      requestEnd: (reason) => {
        this.finish(reason);
      },
    });
    this.agent = agent;
    if (this.stopped()) {
      // The agent asked for the end while it was being created.
      return;
    }
    this.transcriber = new Transcriber({
      transcribe: this.deps.transcribe,
      key,
      budget: onVisitorKey ? undefined : this.deps.budget,
      log: this.deps.log,
      sessionId: this.id,
      answer: (id, text) => {
        this.send(
          text === undefined ? { type: "transcribed", id } : { type: "transcribed", id, text },
        );
      },
    });
    this.state = "open";
    this.send({ type: "call_open" });
    this.armIdleTimer();
    this.durationTimer = setTimeout(() => {
      this.finish("duration");
    }, this.deps.config.maxCallMs);
    this.toAgent(() => {
      agent.start();
    });
  }

  /** The page may have gone away, or ended the call, while the browser was starting. */
  private stopped(): boolean {
    return this.state === "closed" || this.state === "ending";
  }

  /**
   * Why the call cannot start on this key. The key is checked with a free request before the
   * browser starts, so a mistyped one fails in a second. The server's own key can be revoked
   * while it runs: a visitor may then still bring theirs.
   */
  private async keyRefusal(key: string, onVisitorKey: boolean): Promise<Refusal | undefined> {
    const { checkKey, budget, log } = this.deps;
    if (!onVisitorKey && budget.spent()) {
      // Before the check: with the budget spent, no request carries the server's key.
      return "budget_spent";
    }
    const check = await checkKey(key, this.closing.signal);
    if (check === "unreachable") {
      return "error";
    }
    if (onVisitorKey) {
      return check === "rejected" ? "key_rejected" : undefined;
    }
    if (check === "rejected") {
      log("server_key_rejected", { session: this.id });
      return "key_required";
    }
    return undefined;
  }

  private refuse(type: Refusal): void {
    // The reason is logged, the code or key that was sent never is.
    this.deps.log("call_refused", { session: this.id, reason: type });
    if (type === "budget_spent") {
      const videoUrl = this.deps.config.videoUrl;
      this.send(videoUrl === undefined ? { type } : { type, videoUrl });
    } else if (type === "error") {
      this.send({ type, message: "The call could not be started. Please try again." });
    } else {
      this.send({ type });
    }
    this.closeSocket(POLICY_VIOLATION, type);
  }

  /** Ends the call from the server's side: the agent may say why, then the socket closes. */
  private finish(reason: EndReason): void {
    if (this.stopped()) {
      return;
    }
    this.state = "ending";
    this.transcriber?.close();
    this.clearTimers();
    this.deps.log("call_ending", { session: this.id, reason });
    if (this.agent !== undefined) {
      // From here `dispatch` drops what the user says: the page stops offering it first.
      this.send({ type: "call_ending" });
    }
    let goodbye: Promise<void> = Promise.resolve();
    try {
      goodbye = this.agent?.end(reason) ?? goodbye;
    } catch (error) {
      this.deps.log("agent_failed", { session: this.id, error: errorName(error) });
    }
    let timeout: NodeJS.Timeout | undefined;
    const limit = new Promise<void>((resolve) => {
      timeout = setTimeout(resolve, this.deps.goodbyeTimeoutMs ?? GOODBYE_TIMEOUT_MS);
    });
    Promise.race([goodbye, limit])
      .catch(() => undefined)
      .finally(() => {
        clearTimeout(timeout);
        this.send({ type: "call_ended", reason });
        this.closeSocket(NORMAL_CLOSURE, reason);
      });
  }

  /**
   * The browser and the call's place are given back once the connection is closed, so a page
   * that never answers the close may not hold them: it is cut off.
   */
  private closeSocket(code: number, reason: string): void {
    this.forgetSecret();
    const { socket } = this;
    if (socket === undefined) {
      // The call ended while it waited for its page.
      this.dispose();
      return;
    }
    socket.close(code, reason);
    clearTimeout(this.closeTimer);
    this.closeTimer = setTimeout(() => {
      socket.terminate();
    }, this.deps.closeTimeoutMs ?? CLOSE_TIMEOUT_MS);
  }

  /** A cut connection leaves the call waiting for its page; any other end is the end of the call. */
  private onClose(code: number): void {
    this.socket = undefined;
    clearInterval(this.heartbeat);
    clearTimeout(this.closeTimer);
    this.deps.log("connection_closed", { session: this.id });
    if (!this.isKept() || (code !== CUT_CODE && code !== RETURNING_CODE)) {
      this.dispose();
      return;
    }
    this.deps.log("call_kept", { session: this.id });
    this.returnTimer = setTimeout(() => {
      this.deps.log("page_did_not_return", { session: this.id });
      this.dispose();
    }, this.deps.resumeMs ?? RESUME_MS);
  }

  /** The call is over: closes everything it opened. */
  private dispose(): void {
    if (this.state === "closed") {
      return;
    }
    this.state = "closed";
    this.forgetSecret();
    this.clearTimers();
    this.closing.abort();
    this.transcriber?.close();
    // Aborts a running action at once; the browser context under it closes in `closeCall`.
    const saved = this.closeAgent();
    this.closeCall(saved)
      .catch(() => undefined)
      .finally(() => {
        // Only now: until the browser is closed, the place under the cap is still taken.
        this.release?.();
        this.release = undefined;
        this.deps.log("call_closed", { session: this.id });
        this.markEnded();
      });
  }

  /** Closes what the call opened, once a save that was clicked has finished. */
  private async closeCall(saved: Promise<void>): Promise<void> {
    if (this.crm === undefined) {
      // The start may still open a CRM page: wait for it, to close that page too.
      await this.startSettled();
    }
    await this.settled(saved);
    // The CRM page goes before its stream. On a frozen page the stream never starts and never stops,
    // and only closing the page ends those waits: waiting for the stream first could take for ever.
    const crmPageClosed = this.crm?.close();
    this.crm = undefined;
    // The stream may have started meanwhile: then it has to be stopped too.
    await this.startSettled();
    const screenStopped = this.screen?.stop();
    this.screen = undefined;
    await Promise.all([crmPageClosed, screenStopped]);
  }

  /** Waits until the start of the call is over, well or not. */
  private async startSettled(): Promise<void> {
    await this.starting?.catch(() => undefined);
  }

  private async closeAgent(): Promise<void> {
    const agent = this.agent;
    this.agent = undefined;
    try {
      await agent?.close();
    } catch (error) {
      this.deps.log("agent_failed", { session: this.id, error: errorName(error) });
    }
  }

  /** Waits for a clicked save, but not for longer than one can take. */
  private async settled(saved: Promise<void>): Promise<void> {
    let timeout: NodeJS.Timeout | undefined;
    const limit = new Promise<void>((resolve) => {
      timeout = setTimeout(resolve, this.deps.clickedSaveMs ?? CLICKED_SAVE_MS);
    });
    await Promise.race([saved, limit]);
    clearTimeout(timeout);
  }

  private armIdleTimer(): void {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      this.finish("idle");
    }, this.deps.config.idleMs);
  }

  private clearTimers(): void {
    clearTimeout(this.startTimer);
    clearTimeout(this.idleTimer);
    clearTimeout(this.durationTimer);
    clearTimeout(this.returnTimer);
  }

  private send(message: ServerMessage): void {
    const text = JSON.stringify(message);
    if (this.isKept() && isCounted(message.type)) {
      this.sent.push(text);
      if (this.sent.length > MAX_KEPT_MESSAGES) {
        this.forgetSecret();
      }
    }
    this.transmit(text);
  }

  private transmit(text: string): void {
    const { socket } = this;
    if (socket?.readyState !== WebSocket.OPEN) {
      return;
    }
    if (socket.bufferedAmount > MAX_BUFFERED_BYTES) {
      this.deps.log("page_too_slow", { session: this.id });
      // The server ends it, so the call is not kept for a return.
      this.forgetSecret();
      socket.terminate();
      return;
    }
    socket.send(text);
  }

  private sendFrame(frame: Buffer): boolean {
    const { socket } = this;
    if (socket?.readyState !== WebSocket.OPEN || socket.bufferedAmount > MAX_BUFFERED_FRAME_BYTES) {
      return false;
    }
    socket.send(frame, { binary: true });
    return true;
  }
}
