// Starts the real call server on a free port, with fakes at the edges only: the CRM browser,
// the Claude API's credential check, and the agent's model. A test talks to it the way the
// page does, through a real WebSocket.
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

import { WebSocket } from "ws";

import type { AgentContext, CallAgent, CreateAgent } from "../call-agent.ts";
import type { KeyCheck } from "../claude.ts";
import { loadConfig, type Config } from "../config.ts";
import type { CrmCall } from "../crm/call.ts";
import { CallSlots, DailyBudget } from "../limits.ts";
import { messageText } from "../message-text.ts";
import type { ClientMessage, EndReason, ServerMessage } from "../protocol.ts";
import { FrameGate } from "../screencast.ts";
import { createCallServer } from "../server.ts";
import { InMemoryCrm } from "./in-memory-crm.ts";

/** The origin the test page claims; the server under test allows exactly this one. */
const PAGE_ORIGIN = "http://page.test";
export const PAGE_HTML = "<!doctype html><title>test page</title>";

interface LogLine {
  event: string;
  fields: Record<string, string | number | boolean>;
}

/** One opened CRM: what the fake browser edge hands to a call. */
class FakeCrmCall implements CrmCall {
  readonly driver = new InMemoryCrm();
  closed = false;
  private gate: FrameGate | undefined;

  async startScreen(send: (frame: Buffer) => void) {
    // The real gate decides which frames travel; only the source of frames is fake.
    const gate = new FrameGate(send);
    this.gate = gate;
    return {
      ack: () => {
        gate.ack();
      },
      stop: async () => {},
    };
  }

  /** The browser repainted: a new frame is ready. */
  repaint(frame: string): void {
    this.gate?.offer(Buffer.from(frame));
  }

  async close(): Promise<void> {
    this.closed = true;
  }
}

/** An agent that only records what the session passes to it. */
class RecordingAgent implements CallAgent {
  readonly context: AgentContext;
  readonly received: string[] = [];
  started = false;
  closed = false;
  endedFor: EndReason | undefined;

  constructor(context: AgentContext) {
    this.context = context;
  }

  start(): void {
    this.started = true;
  }

  userText(text: string): void {
    this.received.push(`user_text:${text}`);
  }

  interrupt(spoken: string): void {
    this.received.push(`interrupt:${spoken}`);
  }

  activity(): void {
    this.received.push("activity");
  }

  speechDone(id: string, complete: boolean): void {
    this.received.push(`speech_done:${id}:${String(complete)}`);
  }

  async end(reason: EndReason): Promise<void> {
    this.endedFor = reason;
  }

  close(): void {
    this.closed = true;
  }
}

export interface TestServerOptions {
  /** Environment for the real config reader, on top of a loopback default. */
  environment?: Record<string, string>;
  /** Changes to the parsed config that the environment cannot express (short timers). */
  config?: Partial<Config>;
  hasServerCredential?: boolean;
  /** What the Claude API answers about a visitor's key. */
  keyCheck?: (key: string) => KeyCheck | Promise<KeyCheck>;
  crmUnreachable?: boolean;
  budgetSpent?: boolean;
  startCallTimeoutMs?: number;
  createAgent?: CreateAgent;
}

class TestPage {
  readonly messages: ServerMessage[] = [];
  readonly frames: string[] = [];
  /** Resolves with the close code once the server or the test closed the socket. */
  readonly closed: Promise<number>;
  private readonly socket: WebSocket;
  private readonly waiters = new Set<() => void>();

  constructor(socket: WebSocket) {
    this.socket = socket;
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
        this.messages.push(JSON.parse(messageText(data)) as ServerMessage);
      }
      this.wake();
    });
    socket.on("error", () => undefined);
  }

  send(message: ClientMessage): void {
    this.socket.send(JSON.stringify(message));
  }

  /** For messages the schema would refuse. */
  sendRaw(data: string): void {
    this.socket.send(data);
  }

  /** The first message of this type, already received or still to come. */
  async next<T extends ServerMessage["type"]>(
    type: T,
  ): Promise<Extract<ServerMessage, { type: T }>> {
    for (;;) {
      const found = this.messages.find((message) => message.type === type);
      if (found !== undefined) {
        return found as Extract<ServerMessage, { type: T }>;
      }
      if (this.socket.readyState === WebSocket.CLOSED) {
        throw new Error(`The socket closed before "${type}" arrived.`);
      }
      await this.change();
    }
  }

  /** Waits until the page holds this many frames. */
  async frameCount(count: number): Promise<void> {
    while (this.frames.length < count) {
      await this.change();
    }
  }

  close(): void {
    this.socket.close();
  }

  private change(): Promise<void> {
    return new Promise((resolve) => {
      this.waiters.add(resolve);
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
  /** The keys the Claude API was asked about. */
  keysChecked: string[];
  /** Opens a WebSocket as the page would. Rejects with the HTTP status when refused. */
  connect: (origin?: string) => Promise<TestPage>;
  /** Everything the server logged, as one string, to search for values that must not be there. */
  logText: () => string;
  close: () => Promise<void>;
}

export async function startTestServer(options: TestServerOptions = {}): Promise<TestServer> {
  const publicDir = await mkdtemp(path.join(tmpdir(), "voice-crm-public-"));
  await writeFile(path.join(publicDir, "index.html"), PAGE_HTML);
  const config: Config = {
    ...loadConfig({ ALLOWED_ORIGINS: PAGE_ORIGIN, ...options.environment }),
    ...options.config,
  };
  const logs: LogLine[] = [];
  const crmCalls: FakeCrmCall[] = [];
  const agents: RecordingAgent[] = [];
  const keysChecked: string[] = [];
  const pages: TestPage[] = [];
  const budget = new DailyBudget(config.dailyTokenBudget);
  if (options.budgetSpent === true) {
    budget.add(config.dailyTokenBudget);
  }

  const server = createCallServer({
    config,
    publicDir,
    budget,
    slots: new CallSlots(config.maxConcurrentCalls),
    startCallTimeoutMs: options.startCallTimeoutMs,
    log: (event, fields = {}) => {
      logs.push({ event, fields });
    },
    claude: {
      hasServerCredential: options.hasServerCredential ?? true,
      checkKey: async (key) => {
        keysChecked.push(key);
        return options.keyCheck?.(key) ?? "ok";
      },
    },
    openCrm: async () => {
      if (options.crmUnreachable === true) {
        return { ok: false, error: "The CRM demo is unreachable." };
      }
      const call = new FakeCrmCall();
      crmCalls.push(call);
      return { ok: true, call };
    },
    createAgent:
      options.createAgent ??
      ((context) => {
        const agent = new RecordingAgent(context);
        agents.push(agent);
        return agent;
      }),
  });
  await new Promise<void>((resolve) => {
    server.http.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.http.address() as AddressInfo;

  return {
    address: `http://127.0.0.1:${port}`,
    config,
    budget,
    logs,
    crmCalls,
    agents,
    keysChecked,
    logText: () => JSON.stringify(logs),
    connect: (origin = PAGE_ORIGIN) =>
      new Promise((resolve, reject) => {
        const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin });
        const page = new TestPage(socket);
        socket.once("open", () => {
          pages.push(page);
          resolve(page);
        });
        socket.once("unexpected-response", (_request, response) => {
          reject(new Error(String(response.statusCode)));
        });
        socket.once("error", reject);
      }),
    close: async () => {
      for (const page of pages) {
        page.close();
      }
      await server.close();
      await rm(publicDir, { recursive: true, force: true });
    },
  };
}

/** Resolves when the condition holds; a test's own timeout bounds the wait. */
export async function until(condition: () => boolean): Promise<void> {
  while (!condition()) {
    await new Promise((resolve) => {
      setTimeout(resolve, 2);
    });
  }
}
