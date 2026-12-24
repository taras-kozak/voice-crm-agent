// Starts the real call server on a free port, with fakes at the edges only: the CRM browser,
// the model API's key check, and the agent's model. A test talks to it the way the
// page does, through a real WebSocket.
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

import { WebSocket, type ClientOptions as SocketOptions } from "ws";

import type { ClientMessage, EndReason, ServerMessage } from "../../shared/protocol.ts";
import { isCounted } from "../../shared/resume.ts";
import { createContactAgent, type AgentTiming } from "../agent/agent.ts";
import type { Model } from "../agent/model.ts";
import type { AgentContext, CallAgent, CreateAgent } from "../call-agent.ts";
import { loadConfig, type Config } from "../config.ts";
import type { CrmCall } from "../crm/call.ts";
import { AddressCalls, CallSlots, DailyBudget } from "../limits.ts";
import { chosenModels } from "../llm/providers.ts";
import type { Logger } from "../log.ts";
import { messageText } from "../message-text.ts";
import type { CheckKey, KeyCheck } from "../model-api.ts";
import { FrameGate, type SendFrame } from "../screencast.ts";
import { createCallServer } from "../server.ts";
import type { Transcribe } from "../transcriber.ts";
import { InMemoryCrm } from "./in-memory-crm.ts";

/** The origin the test page claims; the server under test allows exactly this one. */
export const PAGE_ORIGIN = "http://page.test";
/** The Gemini key of the server under test. */
export const SERVER_KEY = "AIza-server-key-for-this-test-only";
export const PAGE_HTML = "<!doctype html><title>test page</title>";
const PAGE_SCRIPT = "export {};";
/** A file next to the page's folder, which no request may reach. */
export const OUTSIDE_SCRIPT = "outside.js";
/** A link in the page's folder that points at the file outside it. */
export const LINK_TO_OUTSIDE = "linked.js";
/** A file in the page's folder of a type the page does not use. */
export const UNUSED_TYPE_FILE = "notes.txt";

/** Below Vitest's own limit of 5 s, so a wait that fails says what it waited for. */
const WAIT_TIMEOUT_MS = 4000;

interface LogLine {
  event: string;
  fields: Record<string, string | number | boolean>;
}

/** A step at the edge that waits until the test lets it go on. */
export function hold(): { wait: Promise<void>; release: () => void } {
  let release: () => void = () => undefined;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}

/** One opened CRM: what the fake browser edge hands to a call. */
class FakeCrmCall implements CrmCall {
  readonly driver = new InMemoryCrm();
  closed = false;
  /** The session asked for the screen stream: frames can travel from now on. */
  screenRequested = false;
  screenStarted = false;
  screenStopped = false;
  private gate: FrameGate | undefined;
  /** How many frames the page confirmed. */
  acks = 0;
  /** How often a frame was offered to the connection, taken or not. */
  sendAttempts = 0;
  private lost: (() => void) | undefined;
  private crashed = false;
  private readonly contextClosed = hold();
  private readonly screenStart: Promise<void> | undefined;
  private readonly closeAnswer: Promise<void> | undefined;

  constructor({ screenStart, crmClose }: Pick<TestServerOptions, "screenStart" | "crmClose">) {
    this.screenStart = screenStart;
    this.closeAnswer = crmClose;
  }

  async startScreen(send: SendFrame) {
    // The real gate decides which frames travel; only the source of frames is fake. As with
    // Chromium's screencast, frames can travel before the stream has finished starting.
    const gate = new FrameGate((frame) => {
      this.sendAttempts += 1;
      return send(frame);
    });
    this.gate = gate;
    this.screenRequested = true;
    // A page that is gone never starts the stream: closing its context ends the wait with an error.
    const pageGone = this.contextClosed.wait.then(() => {
      gate.stop();
      throw new Error("The page was closed.");
    });
    await Promise.race([this.screenStart, pageGone]);
    this.screenStarted = true;
    return {
      ack: () => {
        this.acks += 1;
        gate.ack();
      },
      refresh: () => {
        gate.refresh();
      },
      stop: async () => {
        gate.stop();
        this.screenStopped = true;
        // A crashed page answers no request; closing its context is what ends the wait.
        if (this.crashed) {
          await this.contextClosed.wait;
        }
      },
    };
  }

  onLost(listener: () => void): void {
    this.lost = listener;
  }

  /** The browser repainted: a new frame is ready. */
  repaint(frame: string | Buffer): void {
    this.gate?.offer(Buffer.from(frame));
  }

  /** The CRM page crashed, or the browser under it died. */
  crash(): void {
    this.crashed = true;
    this.lost?.();
  }

  async close(): Promise<void> {
    this.closed = true;
    await this.closeAnswer;
    this.contextClosed.release();
  }
}

/** The id of the sentence a goodbye-saying agent speaks when the call ends. */
export const GOODBYE_ID = "goodbye";

interface SpeechReport {
  id: string;
  complete: boolean;
  spoken: string;
  approximate: boolean;
}

/** An agent that only records what the session passes to it. */
class RecordingAgent implements CallAgent {
  readonly context: AgentContext;
  readonly received: string[] = [];
  /** For each `user_text`: whether the user was behind the call when they said it. */
  readonly saidBehind: boolean[] = [];
  /** Every speech report and interrupt in full, for tests about the spoken part. */
  readonly speechReports: SpeechReport[] = [];
  readonly interrupts: Omit<SpeechReport, "id" | "complete">[] = [];
  started = false;
  closed = false;
  endedFor: EndReason | undefined;
  endCount = 0;
  private readonly saysGoodbye: boolean;
  private goodbyeSpoken: (() => void) | undefined;

  constructor(context: AgentContext, saysGoodbye: boolean) {
    this.context = context;
    this.saysGoodbye = saysGoodbye;
  }

  start(): void {
    this.started = true;
  }

  userText(text: string, _notEcho: boolean, behind: boolean): void {
    this.received.push(`user_text:${text}`);
    this.saidBehind.push(behind);
  }

  interrupt(spoken: string, approximate: boolean): void {
    this.received.push(`interrupt:${spoken}`);
    this.interrupts.push({ spoken, approximate });
  }

  activity(): void {
    this.received.push("activity");
  }

  speechDone(id: string, complete: boolean, spoken: string, approximate: boolean): void {
    this.received.push(`speech_done:${id}:${String(complete)}`);
    this.speechReports.push({ id, complete, spoken, approximate });
    if (id === GOODBYE_ID) {
      this.goodbyeSpoken?.();
    }
  }

  /** Resolves at once, or, for an agent that says goodbye, once the page spoke it. */
  async end(reason: EndReason): Promise<void> {
    this.endedFor = reason;
    this.endCount += 1;
    if (!this.saysGoodbye) {
      return;
    }
    const spoken = new Promise<void>((resolve) => {
      this.goodbyeSpoken = resolve;
    });
    this.context.port.say(GOODBYE_ID, "Goodbye.");
    await spoken;
  }

  async close(): Promise<void> {
    this.closed = true;
  }
}

export interface TestServerOptions {
  /** Environment for the real config reader, on top of a loopback default. */
  environment?: Record<string, string>;
  /** Changes to the parsed config that the environment cannot express (short timers). */
  config?: Partial<Config>;
  /** Whether the server has a Gemini key of its own (`SERVER_KEY`); it has one by default. */
  hasServerKey?: boolean;
  /** What the API answers about a key. */
  keyCheck?: (key: string, signal: AbortSignal) => KeyCheck | Promise<KeyCheck>;
  /**
   * What the transcription model answers; without it, that nothing was said. Left out, as in
   * `main.ts`, when the environment turns the model off.
   */
  transcribe?: Transcribe;
  crmUnreachable?: boolean;
  /** The CRM login finishes only once this settles. */
  crmLogin?: Promise<void>;
  /** The screen stream starts only once this settles. */
  screenStart?: Promise<void>;
  /** The browser closes a call's page only once this settles. */
  crmClose?: Promise<void>;
  budgetSpent?: boolean;
  /** The limits per address, for a test that sets their time or their clock. */
  addressCalls?: AddressCalls;
  startCallTimeoutMs?: number;
  heartbeatMs?: number;
  goodbyeTimeoutMs?: number;
  closeTimeoutMs?: number;
  /** How long a cut call waits for its page. */
  resumeMs?: number;
  /** How long a clicked save may keep a call that is over. */
  clickedSaveMs?: number;
  maxConnections?: number;
  createAgent?: CreateAgent;
  /** The default agent says a goodbye when the call ends and waits until it was spoken. */
  agentSaysGoodbye?: boolean;
  /** Run the real agent on this model instead of the recording agent. */
  model?: Model;
  agentTiming?: Partial<AgentTiming>;
  /** Serve this folder instead of the one-line test page, and allow the server's own origin. */
  publicDir?: string;
}

/** What a page that returns to a call has from the connections before this one. */
interface PageBefore {
  secret: string;
  counted: number;
}

interface ReturnOptions {
  /** How many of the last messages the old connection lost on their way to the page. */
  lacking?: number;
  /** The secret and the count to send, when not the page's own. */
  call?: string;
  received?: number;
  socketOptions?: SocketOptions;
}

class TestPage {
  /** Answer every sentence at once as spoken to its end, as a page without a voice does. */
  autoSpeak = false;
  readonly messages: ServerMessage[] = [];
  readonly frames: string[] = [];
  /** Resolves with the close code once the server or the test closed the socket. */
  readonly closed: Promise<number>;
  private readonly socket: WebSocket;
  private readonly before: PageBefore | undefined;
  private readonly waiters = new Set<() => void>();

  constructor(socket: WebSocket, before?: PageBefore) {
    this.socket = socket;
    this.before = before;
    this.closed = new Promise((resolve) => {
      socket.on("close", (code) => {
        resolve(code);
        this.wake();
      });
    });
    socket.on("message", (data, isBinary) => {
      if (isBinary) {
        this.frames.push(messageText(data));
      } else {
        const message = JSON.parse(messageText(data)) as ServerMessage;
        this.messages.push(message);
        if (message.type === "say" && this.autoSpeak) {
          this.heard(message.id);
        }
      }
      this.wake();
    });
    socket.on("error", () => undefined);
  }

  /** The secret that gives the call back to its page. */
  get secret(): string {
    const started = this.messages.find((message) => message.type === "call_started");
    const secret = this.before?.secret ?? started?.resume;
    if (secret === undefined) {
      throw new Error("The page has no call yet.");
    }
    return secret;
  }

  /** How many of the call's messages the page has, those of its earlier connections included. */
  get counted(): number {
    const here = this.messages.filter((message) => isCounted(message.type)).length;
    return (this.before?.counted ?? 0) + here;
  }

  /** After a return, the user's words carry the page's count, unless the test gives `received`. */
  send(message: ClientMessage): void {
    const stamped =
      message.type === "user_text" && this.before !== undefined
        ? { received: this.counted, ...message }
        : message;
    this.socket.send(JSON.stringify(stamped));
  }

  /** For audio, and for messages the schema would refuse. */
  sendRaw(data: string | Buffer): void {
    this.socket.send(data);
  }

  /** The first message of this type, already received or still to come. */
  async next<T extends ServerMessage["type"]>(
    type: T,
  ): Promise<Extract<ServerMessage, { type: T }>> {
    const deadline = Date.now() + WAIT_TIMEOUT_MS;
    for (;;) {
      const found = this.messages.find((message) => message.type === type);
      if (found !== undefined) {
        return found as Extract<ServerMessage, { type: T }>;
      }
      if (this.socket.readyState === WebSocket.CLOSED) {
        throw new Error(`The socket closed before "${type}" arrived.`);
      }
      await this.change(`"${type}"`, deadline);
    }
  }

  /** The sentences sent for speech so far, in order. */
  said(): Extract<ServerMessage, { type: "say" }>[] {
    return this.messages.filter((message) => message.type === "say");
  }

  /** The nth sentence sent for speech (from 1), already received or still to come. */
  async sentence(number: number): Promise<Extract<ServerMessage, { type: "say" }>> {
    const deadline = Date.now() + WAIT_TIMEOUT_MS;
    for (;;) {
      const found = this.said()[number - 1];
      if (found !== undefined) {
        return found;
      }
      if (this.socket.readyState === WebSocket.CLOSED) {
        throw new Error(`The socket closed before sentence ${number} arrived.`);
      }
      await this.change(`sentence ${number}`, deadline);
    }
  }

  /** Reports a sentence as spoken to its end. */
  heard(id: string): void {
    this.send({ type: "speech_done", id, complete: true, spoken: "", approximate: false });
  }

  /** Waits until the page holds this many frames. */
  async frameCount(count: number): Promise<void> {
    const deadline = Date.now() + WAIT_TIMEOUT_MS;
    while (this.frames.length < count) {
      await this.change(`frame number ${count}`, deadline);
    }
  }

  close(): void {
    this.socket.close();
  }

  /** The network drops: the connection is gone, with no close message to either side. */
  cut(): void {
    this.socket.terminate();
  }

  /** Stops reading, as a stalled network does: no frame arrives and no close is answered. */
  pause(): void {
    this.socket.pause();
  }

  resume(): void {
    this.socket.resume();
  }

  /** Resolves on the next message, frame or close; rejects once the deadline has passed. */
  private change(awaited: string, deadline: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const waiter = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        this.waiters.delete(waiter);
        const types = this.messages.map((message) => message.type).join(", ");
        reject(
          new Error(
            `Timed out waiting for ${awaited}. Received: [${types}], ${this.frames.length} frames.`,
          ),
        );
      }, deadline - Date.now());
      this.waiters.add(waiter);
    });
  }

  private wake(): void {
    for (const waiter of this.waiters) {
      waiter();
    }
    this.waiters.clear();
  }
}

export interface TestServer {
  address: string;
  config: Config;
  budget: DailyBudget;
  logs: LogLine[];
  /** Every CRM the server opened, in order. */
  crmCalls: FakeCrmCall[];
  /** Every agent the server created, in order (with the default recording agent). */
  agents: RecordingAgent[];
  /** The keys that were checked. */
  keysChecked: string[];
  /** For each call on the real agent: the key its model was made with. */
  modelKeys: string[];
  /** Opens a WebSocket as the page would. Rejects with the HTTP status when refused. */
  connect: (origin?: string, socketOptions?: SocketOptions) => Promise<TestPage>;
  /** Opens another connection and asks for the call of this page back, as the page does. */
  returnTo: (page: TestPage, options?: ReturnOptions) => Promise<TestPage>;
  /** Everything the server logged, as one string, to search for values that must not be there. */
  logText: () => string;
  close: () => Promise<void>;
}

export async function startTestServer(options: TestServerOptions = {}): Promise<TestServer> {
  // The built page when given; otherwise a one-line page with a script and a text file in its
  // folder, another script right outside it, and a link to that one.
  let root: string | undefined;
  let publicDir: string;
  if (options.publicDir === undefined) {
    root = await mkdtemp(path.join(tmpdir(), "voice-crm-"));
    publicDir = path.join(root, "public");
    await mkdir(publicDir);
    await writeFile(path.join(publicDir, "index.html"), PAGE_HTML);
    await writeFile(path.join(publicDir, "app.js"), PAGE_SCRIPT);
    await writeFile(path.join(publicDir, UNUSED_TYPE_FILE), "notes");
    await writeFile(path.join(root, OUTSIDE_SCRIPT), PAGE_SCRIPT);
    await symlink(path.join(root, OUTSIDE_SCRIPT), path.join(publicDir, LINK_TO_OUTSIDE));
  } else {
    publicDir = options.publicDir;
  }
  const config: Config = {
    ...loadConfig({
      ALLOWED_ORIGINS: PAGE_ORIGIN,
      ...(options.hasServerKey === false ? {} : { GEMINI_API_KEY: SERVER_KEY }),
      ...options.environment,
    }),
    ...options.config,
  };
  const logs: LogLine[] = [];
  const crmCalls: FakeCrmCall[] = [];
  const agents: RecordingAgent[] = [];
  const keysChecked: string[] = [];
  const modelKeys: string[] = [];
  const pages: TestPage[] = [];
  const budget = new DailyBudget(config.dailyTokenBudget);
  if (options.budgetSpent === true) {
    budget.add(config.dailyTokenBudget);
  }

  const log: Logger = (event, fields = {}) => {
    logs.push({ event, fields });
  };
  const model = options.model;
  const realAgent =
    model === undefined
      ? undefined
      : createContactAgent({
          config,
          log,
          budget,
          timing: options.agentTiming,
          modelFor: (key) => {
            modelKeys.push(key);
            return model;
          },
        });

  const checkKey: CheckKey = async (key, signal) => {
    keysChecked.push(key);
    return options.keyCheck?.(key, signal) ?? "ok";
  };

  const server = createCallServer({
    config,
    publicDir,
    budget,
    slots: new CallSlots(config.maxConcurrentCalls),
    addressCalls: options.addressCalls ?? new AddressCalls(),
    startCallTimeoutMs: options.startCallTimeoutMs,
    heartbeatMs: options.heartbeatMs,
    goodbyeTimeoutMs: options.goodbyeTimeoutMs,
    closeTimeoutMs: options.closeTimeoutMs,
    resumeMs: options.resumeMs,
    clickedSaveMs: options.clickedSaveMs,
    maxConnections: options.maxConnections,
    log,
    checkKey,
    transcribe: chosenModels(config).transcribe && (options.transcribe ?? (async () => "")),
    openCrm: async () => {
      await options.crmLogin;
      if (options.crmUnreachable === true) {
        return { ok: false, error: "The CRM demo is unreachable." };
      }
      const call = new FakeCrmCall(options);
      crmCalls.push(call);
      return { ok: true, call };
    },
    createAgent:
      options.createAgent ??
      realAgent ??
      ((context) => {
        const agent = new RecordingAgent(context, options.agentSaysGoodbye === true);
        agents.push(agent);
        return agent;
      }),
  });
  await new Promise<void>((resolve) => {
    server.http.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.http.address() as AddressInfo;
  if (options.publicDir !== undefined) {
    config.allowedOrigins.push(`http://127.0.0.1:${port}`);
  }

  const open = (origin: string, socketOptions: SocketOptions, before?: PageBefore) =>
    new Promise<TestPage>((resolve, reject) => {
      const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, { ...socketOptions, origin });
      const page = new TestPage(socket, before);
      socket.once("open", () => {
        pages.push(page);
        resolve(page);
      });
      socket.once("unexpected-response", (_request, response) => {
        reject(new Error(String(response.statusCode)));
      });
      socket.once("error", reject);
    });

  return {
    address: `http://127.0.0.1:${port}`,
    config,
    budget,
    logs,
    crmCalls,
    agents,
    keysChecked,
    modelKeys,
    logText: () => JSON.stringify(logs),
    connect: (origin = PAGE_ORIGIN, socketOptions = {}) => open(origin, socketOptions),
    returnTo: async (page, options = {}) => {
      const call = options.call ?? page.secret;
      const received = options.received ?? page.counted - (options.lacking ?? 0);
      const returned = await open(PAGE_ORIGIN, options.socketOptions ?? {}, {
        secret: call,
        counted: received,
      });
      returned.send({ type: "resume_call", call, received });
      return returned;
    },
    close: async () => {
      for (const page of pages) {
        page.close();
      }
      await server.close();
      if (root !== undefined) {
        await rm(root, { recursive: true, force: true });
      }
    },
  };
}

/** Waits for this promise; the error of a wait that failed names what did not happen. */
export async function inTime<T>(promise: Promise<T>, awaited: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for ${awaited}.`));
    }, WAIT_TIMEOUT_MS);
  });
  try {
    return await Promise.race([promise, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Resolves when the condition holds; the error of a wait that failed quotes the condition. */
export async function until(condition: () => boolean): Promise<void> {
  const deadline = Date.now() + WAIT_TIMEOUT_MS;
  while (!condition()) {
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting until ${String(condition)}`);
    }
    await new Promise((resolve) => {
      setTimeout(resolve, 2);
    });
  }
}
