// Starts the real program in a process of its own, the way `pnpm start` does. It gets a bare
// environment and an empty home folder, so no credential of the machine it runs on is found.
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { createServer, type AddressInfo, type Server } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";

import { messageText } from "./message-text.ts";
import { until } from "./testing/harness.ts";

const MAIN = fileURLToPath(new URL("main.ts", import.meta.url));
/** Nothing listens there: a request to the Claude API or the CRM fails at once, on this machine. */
const NOWHERE = "http://127.0.0.1:1";

interface Program {
  process: ChildProcess;
  /** Everything it printed so far, on both streams. */
  output: () => string;
  /** Resolves once it ended and all it printed was read. */
  ended: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
}

let home: string;
let program: Program | undefined;
let socket: WebSocket | undefined;
/** What the test itself listens with, closed after it. */
let listener: Server | undefined;

beforeEach(async () => {
  home = await mkdtemp(path.join(tmpdir(), "voice-crm-home-"));
});

afterEach(async () => {
  socket?.terminate();
  socket = undefined;
  // One ended by a signal has no exit code, only the signal.
  if (program?.process.exitCode === null && program.process.signalCode === null) {
    program.process.kill("SIGKILL");
  }
  await program?.ended;
  program = undefined;
  listener?.close();
  listener = undefined;
  await rm(home, { recursive: true, force: true });
});

function start(environment: Record<string, string>): Program {
  const child = spawn(process.execPath, [MAIN], {
    cwd: home,
    env: { HOME: home, ANTHROPIC_BASE_URL: NOWHERE, ESPOCRM_URL: NOWHERE, ...environment },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8").on("data", (text: string) => {
      output += text;
    });
  }
  const ended = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
    child.once("close", (code, signal) => resolve({ code, signal }));
  });
  program = { process: child, output: () => output, ended };
  return program;
}

/** Listens on a port the system picks, and returns it. */
async function listen(server: Server): Promise<number> {
  await once(server.listen(0, "127.0.0.1"), "listening");
  return (server.address() as AddressInfo).port;
}

async function freePort(): Promise<number> {
  const server = createServer();
  const port = await listen(server);
  await once(server.close(), "close");
  return port;
}

/** Starts a call without a key, as the page does. The array fills with the types of the answers. */
async function startCall(port: number): Promise<string[]> {
  const page = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: `http://127.0.0.1:${port}` });
  socket = page;
  const answers: string[] = [];
  page.on("message", (data) => {
    answers.push((JSON.parse(messageText(data)) as { type: string }).type);
  });
  await once(page, "open");
  page.send(JSON.stringify({ type: "start_call" }));
  await until(() => answers.length > 0);
  return answers;
}

/** The names of the events in the program's log, one JSON line each. */
function events(output: string): string[] {
  return output
    .split("\n")
    .filter((line) => line.startsWith("{") && line.endsWith("}"))
    .map((line) => (JSON.parse(line) as { event: string }).event);
}

describe("Given a machine without a Claude credential", () => {
  describe("when the server starts and a page starts a call without a key", () => {
    it("then the log says the credential is missing, the page is asked for a key, and SIGTERM ends the server cleanly", async () => {
      const port = await freePort();
      const server = start({ PORT: String(port) });
      await until(() => events(server.output()).includes("listening"));

      const answers = await startCall(port);
      server.process.kill("SIGTERM");

      expect(await server.ended).toEqual({ code: 0, signal: null });
      expect(answers).toEqual(["key_required"]);
      expect(events(server.output())).toContain("server_credential_missing");
    });
  });
});

describe("Given a working Claude credential and a daily budget of nothing", () => {
  describe("when a page starts a call without a key", () => {
    it("then it is told the budget is spent", async () => {
      listener = createHttpServer((_, response) => {
        response.writeHead(200, { "content-type": "application/json" }).end('{"data":[]}');
      });
      const port = await freePort();
      const server = start({
        PORT: String(port),
        ANTHROPIC_BASE_URL: `http://127.0.0.1:${await listen(listener)}`,
        ANTHROPIC_API_KEY: "sk-ant-server-key-for-this-test-only",
        DAILY_TOKEN_BUDGET: "0",
      });
      await until(() => events(server.output()).includes("listening"));

      expect(await startCall(port)).toEqual(["budget_spent"]);
    });
  });
});

describe("Given a port another program holds", () => {
  describe("when the server starts on it", () => {
    it("then it exits with an error code", async () => {
      listener = createServer();

      const server = start({ PORT: String(await listen(listener)) });

      expect(await server.ended).toEqual({ code: 1, signal: null });
    });
  });
});

describe("Given a server set to listen on the network without an access code", () => {
  describe("when it starts", () => {
    it("then it exits with an error that names the setting to fix", async () => {
      const server = start({ HOST: "0.0.0.0", PORT: String(await freePort()) });

      expect(await server.ended).toEqual({ code: 1, signal: null });
      expect(server.output()).toContain("ACCESS_CODE");
    });
  });
});
