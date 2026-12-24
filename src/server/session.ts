// One call: one WebSocket connection, one browser context, one agent. Nothing that costs
// anything (a browser, a login on the demo, a request to the model) starts before the page
// sent `start_call` and passed the checks.
import { randomUUID } from "node:crypto";

import type { RawData, WebSocket } from "ws";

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
import {
  parseClientMessage,
  type ClientMessage,
  type EndReason,
  type ServerMessage,
} from "./protocol.ts";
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

/** The messages an open call passes to its agent. */
type CallMessage = Exclude<ClientMessage, { type: "start_call" | "end_call" | "frame_ack" }>;

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "unknown";
}

export class CallSession {
  /** Settles once the connection is gone and everything the call opened is closed. */
  readonly ended: Promise<void>;
  private markEnded: () => void = () => undefined;
  private readonly id = randomUUID().slice(0, 8);
  private readonly socket: WebSocket;
  private readonly deps: SessionDeps;
  /** Where the page connects from, when that is known. */
  private readonly address: string | undefined;
  /** Cancels the session's requests (the key check) once the connection is gone. */
  private readonly closing = new AbortController();
  private state: "waiting" | "starting" | "open" | "ending" | "closed" = "waiting";
  /** The running `start`: what it opens is closed only once it has settled. */
  private starting: Promise<void> | undefined;
  private release: (() => void) | undefined;
  private crm: CrmCall | undefined;
  private screen: ScreenStream | undefined;
  /** The page confirmed a frame before the stream that sent it was handed to the session. */
  private frameAckedEarly = false;
  private invalidMessages = 0;
  private agent: CallAgent | undefined;
  private transcriber: Transcriber | undefined;
  private startTimer: NodeJS.Timeout | undefined;
  private idleTimer: NodeJS.Timeout | undefined;
  private durationTimer: NodeJS.Timeout | undefined;
  private heartbeat: NodeJS.Timeout | undefined;
  private closeTimer: NodeJS.Timeout | undefined;
  private answeredPing = true;

  constructor(socket: WebSocket, deps: SessionDeps, address?: string) {
    this.ended = new Promise((resolve) => {
      this.markEnded = resolve;
    });
    this.socket = socket;
    this.deps = deps;
    this.address = address;
    this.startTimer = setTimeout(() => {
      deps.log("connection_closed_without_call", { session: this.id, reason: "timeout" });
      this.closeSocket(POLICY_VIOLATION, "no start_call");
    }, deps.startCallTimeoutMs ?? START_CALL_TIMEOUT_MS);
    // A connection whose peer vanished without closing it (a dropped network) is found here,
    // instead of holding its browser until the idle limit.
    this.heartbeat = setInterval(() => {
      this.checkHeartbeat();
    }, deps.heartbeatMs ?? HEARTBEAT_MS);
    socket.on("pong", () => {
      this.answeredPing = true;
    });
    socket.on("message", (data, isBinary) => {
      this.onMessage(data, isBinary);
    });
    socket.on("close", () => {
      this.onClose();
    });
    // An oversized frame ends the connection here; "close" follows and does the cleanup.
    socket.on("error", (error) => {
      deps.log("socket_error", { session: this.id, error: error.name });
    });
  }

  private checkHeartbeat(): void {
    if (!this.answeredPing) {
      this.deps.log("connection_lost", { session: this.id });
      this.socket.terminate();
      return;
    }
    this.answeredPing = false;
    this.socket.ping();
  }

  private onMessage(data: RawData, isBinary: boolean): void {
    // `ws` still delivers messages while the closing handshake runs: a `start_call` in that
    // window would open a browser for a connection the server has already given up.
    if (this.socket.readyState !== this.socket.OPEN) {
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

  /** Only `start_call` may come first: anything else closes the connection. */
  private onFirstMessage(message: ClientMessage | undefined, invalidType: string): void {
    if (message?.type === "start_call") {
      const starting = this.start(message);
      this.starting = starting;
      starting.catch((error: unknown) => {
        this.deps.log("call_start_failed", { session: this.id, error: errorName(error) });
        this.refuse("error");
      });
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
    if (message.type === "start_call") {
      // One call per connection.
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
        agent.userText(message.text, message.notEcho === true);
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
    if (this.stopped()) {
      // The page left while its key was being checked: start no browser for it.
      return;
    }
    if (refusal !== undefined) {
      this.refuse(refusal);
      return;
    }
    this.send({ type: "call_started" });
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
   * before the next step, so a page that leaves in between gets it closed by `onClose`.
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
    if (this.stopped()) {
      return;
    }
    const agent = this.deps.createAgent({
      sessionId: this.id,
      driver: crm.driver,
      key,
      onVisitorKey,
      port: {
        say: (id, text) => {
          this.send({ type: "say", id, text });
        },
        action: (text) => {
          this.send({ type: "action", text });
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
    this.socket.close(code, reason);
    clearTimeout(this.closeTimer);
    this.closeTimer = setTimeout(() => {
      this.socket.terminate();
    }, this.deps.closeTimeoutMs ?? CLOSE_TIMEOUT_MS);
  }

  private onClose(): void {
    if (this.state === "closed") {
      return;
    }
    this.state = "closed";
    this.clearTimers();
    clearInterval(this.heartbeat);
    clearTimeout(this.closeTimer);
    this.deps.log("connection_closed", { session: this.id });
    this.closing.abort();
    this.transcriber?.close();
    // Aborts a running action at once; the browser context under it closes in `closeCall`.
    this.closeAgent();
    this.closeCall()
      .catch(() => undefined)
      .finally(() => {
        // Only now: until the browser is closed, the place under the cap is still taken.
        this.release?.();
        this.release = undefined;
        this.deps.log("call_closed", { session: this.id });
        this.markEnded();
      });
  }

  /** Waits for a start that is still opening the browser, then closes what it opened. */
  private async closeCall(): Promise<void> {
    await this.starting?.catch(() => undefined);
    const crm = this.crm;
    const screen = this.screen;
    this.crm = undefined;
    this.screen = undefined;
    // Together: a crashed or frozen page never answers the stop, and only closing its context
    // settles it. One after the other, such a call would keep its browser and its place.
    await Promise.all([screen?.stop(), crm?.close()]);
  }

  private closeAgent(): void {
    try {
      this.agent?.close();
    } catch (error) {
      this.deps.log("agent_failed", { session: this.id, error: errorName(error) });
    }
    this.agent = undefined;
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
  }

  private send(message: ServerMessage): void {
    if (this.socket.readyState !== this.socket.OPEN) {
      return;
    }
    if (this.socket.bufferedAmount > MAX_BUFFERED_BYTES) {
      this.deps.log("page_too_slow", { session: this.id });
      this.socket.terminate();
      return;
    }
    this.socket.send(JSON.stringify(message));
  }

  private sendFrame(frame: Buffer): boolean {
    if (
      this.socket.readyState !== this.socket.OPEN ||
      this.socket.bufferedAmount > MAX_BUFFERED_FRAME_BYTES
    ) {
      return false;
    }
    this.socket.send(frame, { binary: true });
    return true;
  }
}
