// One call: one WebSocket connection, one browser context, one agent. Nothing that costs
// anything (a browser, a login on the demo, a request to the model) starts before the page
// sent `start_call` and passed the checks.
import { randomUUID } from "node:crypto";

import type { RawData, WebSocket } from "ws";

import type { CallAgent, CreateAgent } from "./call-agent.ts";
import type { ClaudeAccess } from "./claude.ts";
import type { Config } from "./config.ts";
import type { CrmCall, OpenCrm } from "./crm/call.ts";
import { codeMatches, type CallSlots, type DailyBudget } from "./limits.ts";
import type { Logger } from "./log.ts";
import { messageText } from "./message-text.ts";
import {
  parseClientMessage,
  type ClientMessage,
  type EndReason,
  type ServerMessage,
} from "./protocol.ts";
import type { ScreenStream } from "./screencast.ts";

/** A connection that has not started a call after this long is closed. */
const START_CALL_TIMEOUT_MS = 10_000;
/** How long a closing sentence may take before the call is closed anyway. */
const GOODBYE_TIMEOUT_MS = 12_000;

const POLICY_VIOLATION = 1008;
const NORMAL_CLOSURE = 1000;

export interface SessionDeps {
  config: Config;
  log: Logger;
  slots: CallSlots;
  budget: DailyBudget;
  claude: ClaudeAccess;
  openCrm: OpenCrm;
  createAgent: CreateAgent;
  startCallTimeoutMs?: number;
}

type Refusal = Extract<
  ServerMessage["type"],
  "denied" | "busy" | "key_required" | "key_rejected" | "budget_spent" | "error"
>;

type StartCall = Extract<ClientMessage, { type: "start_call" }>;

export class CallSession {
  private readonly id = randomUUID().slice(0, 8);
  private readonly socket: WebSocket;
  private readonly deps: SessionDeps;
  private state: "waiting" | "starting" | "open" | "ending" | "closed" = "waiting";
  private release: (() => void) | undefined;
  private crm: CrmCall | undefined;
  private screen: ScreenStream | undefined;
  private agent: CallAgent | undefined;
  private startTimer: NodeJS.Timeout | undefined;
  private idleTimer: NodeJS.Timeout | undefined;
  private durationTimer: NodeJS.Timeout | undefined;

  constructor(socket: WebSocket, deps: SessionDeps) {
    this.socket = socket;
    this.deps = deps;
    this.startTimer = setTimeout(() => {
      deps.log("connection_closed_without_call", { session: this.id });
      socket.close(POLICY_VIOLATION, "no start_call");
    }, deps.startCallTimeoutMs ?? START_CALL_TIMEOUT_MS);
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

  private onMessage(data: RawData, isBinary: boolean): void {
    const parsed = isBinary
      ? ({ ok: false, type: "binary" } as const)
      : parseClientMessage(messageText(data));
    if (!parsed.ok) {
      this.deps.log("message_ignored", { session: this.id, type: parsed.type });
      return;
    }
    const message = parsed.message;
    if (message.type === "start_call") {
      if (this.state === "waiting") {
        this.start(message).catch(() => {
          this.refuse("error");
        });
      }
      return;
    }
    if (this.state === "open" && this.agent !== undefined) {
      this.route(message, this.agent);
    }
  }

  private route(message: Exclude<ClientMessage, StartCall>, agent: CallAgent): void {
    switch (message.type) {
      case "user_text":
        this.armIdleTimer();
        agent.userText(message.text);
        break;
      case "interrupt":
        this.armIdleTimer();
        agent.interrupt(message.spoken, message.approximate);
        break;
      case "activity":
        this.armIdleTimer();
        agent.activity();
        break;
      case "speech_done":
        agent.speechDone(message.id, message.complete, message.spoken, message.approximate);
        break;
      case "frame_ack":
        this.screen?.ack();
        break;
      case "end_call":
        this.finish("user");
        break;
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
    this.release = this.deps.slots.acquire();
    if (this.release === undefined) {
      this.refuse("busy");
      return;
    }
    const refusal = await this.credentialRefusal(message.key);
    if (refusal !== undefined) {
      this.refuse(refusal);
      return;
    }
    if (this.stopped()) {
      // The page left while its key was being checked: start no browser for it.
      return;
    }
    this.send({ type: "call_started" });
    log("call_started", {
      session: this.id,
      credential: message.key === undefined ? "server" : "visitor",
    });
    const opened = await this.deps.openCrm();
    if (!opened.ok) {
      log("crm_unreachable", { session: this.id, error: opened.error });
      this.finish("crm_unreachable");
      return;
    }
    if (this.stopped()) {
      await opened.call.close();
      return;
    }
    this.crm = opened.call;
    this.screen = await opened.call.startScreen((frame) => {
      this.sendFrame(frame);
    });
    this.agent = this.deps.createAgent({
      sessionId: this.id,
      driver: opened.call.driver,
      visitorKey: message.key,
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
    if (this.stopped()) {
      this.onClose();
      return;
    }
    this.state = "open";
    this.armIdleTimer();
    this.durationTimer = setTimeout(() => {
      this.finish("duration");
    }, config.maxCallMs);
    this.agent.start();
  }

  /** The page may have gone away while the browser was starting. */
  private stopped(): boolean {
    return this.state === "closed" || this.state === "ending";
  }

  /**
   * Which credential pays, or why the call cannot start. A visitor's key is checked with a
   * free request before the browser starts, so a mistyped key fails in a second.
   */
  private async credentialRefusal(key: string | undefined): Promise<Refusal | undefined> {
    const { claude, budget } = this.deps;
    if (key !== undefined) {
      const check = await claude.checkKey(key);
      return check === "ok" ? undefined : check === "rejected" ? "key_rejected" : "error";
    }
    if (!claude.hasServerCredential) {
      return "key_required";
    }
    return budget.spent() ? "budget_spent" : undefined;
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
    this.socket.close(POLICY_VIOLATION, type);
  }

  /** Ends the call from the server's side: the agent may say why, then the socket closes. */
  private finish(reason: EndReason): void {
    if (this.stopped()) {
      return;
    }
    this.state = "ending";
    this.clearTimers();
    this.deps.log("call_ending", { session: this.id, reason });
    const goodbye = this.agent?.end(reason) ?? Promise.resolve();
    let timeout: NodeJS.Timeout | undefined;
    const limit = new Promise<void>((resolve) => {
      timeout = setTimeout(resolve, GOODBYE_TIMEOUT_MS);
    });
    Promise.race([goodbye, limit])
      .catch(() => undefined)
      .finally(() => {
        clearTimeout(timeout);
        this.send({ type: "call_ended", reason });
        this.socket.close(NORMAL_CLOSURE, reason);
      });
  }

  private onClose(): void {
    if (this.state === "closed") {
      return;
    }
    this.state = "closed";
    this.clearTimers();
    // Aborts a running action, then closes the browser context under it.
    this.agent?.close();
    this.agent = undefined;
    const crm = this.crm;
    const screen = this.screen;
    this.crm = undefined;
    this.screen = undefined;
    const cleanup = async () => {
      await screen?.stop();
      await crm?.close();
    };
    cleanup()
      .catch(() => undefined)
      .finally(() => {
        this.release?.();
        this.release = undefined;
        this.deps.log("call_closed", { session: this.id });
      });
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
    if (this.socket.readyState === this.socket.OPEN) {
      this.socket.send(JSON.stringify(message));
    }
  }

  private sendFrame(frame: Buffer): void {
    if (this.socket.readyState === this.socket.OPEN) {
      this.socket.send(frame, { binary: true });
    }
  }
}
