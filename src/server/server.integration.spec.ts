import { once } from "node:events";
import { request } from "node:http";
import { connect as connectTcp, type Socket } from "node:net";

import { afterEach, describe, expect, it } from "vitest";

import { MAX_USER_TEXT } from "../shared/message-limits.ts";
import { MAX_FRAME_BYTES, type ClientMessage } from "../shared/protocol.ts";
import type { CreateAgent } from "./call-agent.ts";
import { AddressCalls } from "./limits.ts";
import {
  SERVER_KEY,
  GOODBYE_ID,
  LINK_TO_OUTSIDE,
  OUTSIDE_SCRIPT,
  PAGE_HTML,
  PAGE_ORIGIN,
  UNUSED_TYPE_FILE,
  hold,
  startTestServer,
  until,
  type TestServer,
  type TestServerOptions,
} from "./testing/harness.ts";

const ACCESS_CODE = "c0de-for-the-reviewers-2026";
const VISITOR_KEY = "AIza-visitor-key-for-this-test-only";
/** Not a key the schema lets through: it has a space inside. */
const MALFORMED_KEY = VISITOR_KEY.replace("-key-", " key-");
const VIDEO_URL = "https://video.example.org/demo";
/** Long enough for a refused frame to be offered several times again. */
const FRAME_RETRIES_MS = 350;

/** An agent that greets the user when its call opens and does nothing else. */
const greetingAgent: CreateAgent = ({ port }) => ({
  start: () => {
    port.say("greeting", "Hello.");
  },
  userText: () => undefined,
  interrupt: () => undefined,
  activity: () => undefined,
  speechDone: () => undefined,
  end: async () => undefined,
  close: async () => undefined,
});

let server: TestServer | undefined;

async function given(options: TestServerOptions = {}): Promise<TestServer> {
  server = await startTestServer(options);
  return server;
}

/** A plain GET that sends the path exactly as written, dots included. */
function get(
  address: string,
  path: string,
): Promise<{ status: number; headers: Record<string, unknown>; body: string }> {
  return new Promise((resolve, reject) => {
    const outgoing = request(`${address}`, { path }, (response) => {
      let body = "";
      response.on("data", (chunk: Buffer) => {
        body += chunk.toString();
      });
      response.on("end", () => {
        resolve({ status: response.statusCode ?? 0, headers: response.headers, body });
      });
    });
    outgoing.on("error", reject);
    outgoing.end();
  });
}

/** What a proxy in front of the server adds to a visitor's requests. */
function from(address: string): { headers: Record<string, string> } {
  return { headers: { "X-Forwarded-For": address } };
}

interface UpgradeOptions {
  headers?: Record<string, string>;
  /** Leave out `Sec-WebSocket-Key`, which a valid upgrade carries. */
  withoutKey?: boolean;
}

function upgradeRequest(
  path: string,
  origin: string | undefined,
  { headers = {}, withoutKey = false }: UpgradeOptions = {},
): string {
  const lines = Object.entries({
    Host: "127.0.0.1",
    Upgrade: "websocket",
    Connection: "Upgrade",
    ...(withoutKey ? {} : { "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==" }),
    "Sec-WebSocket-Version": "13",
    ...(origin === undefined ? {} : { Origin: origin }),
    ...headers,
  }).map(([name, value]) => `${name}: ${value}\r\n`);
  return `GET ${path} HTTP/1.1\r\n${lines.join("")}\r\n`;
}

/**
 * Sends a WebSocket upgrade over plain TCP and resets the connection at once, before the
 * server's answer is written: what a scanner or a dropped network does.
 */
function upgradeAndReset(address: string, path: string, origin: string): Promise<void> {
  const { hostname, port } = new URL(address);
  return new Promise((resolve) => {
    const socket = connectTcp(Number(port), hostname, () => {
      socket.write(upgradeRequest(path, origin));
      socket.resetAndDestroy();
      setTimeout(resolve, 5);
    });
    socket.on("error", () => {
      resolve();
    });
  });
}

/**
 * Sends a WebSocket upgrade over plain TCP, as a client that is not a browser can, and never
 * closes its own side of the connection. Resolves with the status once the answer has arrived.
 */
function upgradeAndStay(
  address: string,
  path: string,
  origin?: string,
  options?: UpgradeOptions,
): Promise<{ status: number; socket: Socket }> {
  const { hostname, port } = new URL(address);
  return new Promise((resolve, reject) => {
    const socket = connectTcp({ port: Number(port), host: hostname, allowHalfOpen: true }, () => {
      socket.write(upgradeRequest(path, origin, options));
    });
    socket.once("data", (answer) => {
      resolve({ status: Number(answer.toString().split(" ")[1]), socket });
    });
    socket.once("error", reject);
  });
}

function sleep(ms: number): Promise<"still open"> {
  return new Promise((resolve) => {
    setTimeout(() => {
      resolve("still open");
    }, ms);
  });
}

afterEach(async () => {
  await server?.close();
  server = undefined;
});

describe("Given a server that needs an access code", () => {
  describe("when a page starts a call with the code", () => {
    it("then the call opens and a browser is started for it", async () => {
      const { connect, crmCalls, agents } = await given({ environment: { ACCESS_CODE } });
      const page = await connect();

      page.send({ type: "start_call", code: ACCESS_CODE });

      await page.next("call_started");
      await until(() => agents[0]?.started === true);
      expect(crmCalls).toHaveLength(1);
    });
  });

  describe.each([
    { title: "without a code", code: undefined },
    { title: "with another value", code: "not-the-code-at-all-0000000" },
  ])("when a page starts a call $title", ({ code }) => {
    it("then it is denied, nothing is started, and the value is not logged", async () => {
      const { connect, crmCalls, keysChecked, agents, logs, logText } = await given({
        environment: { ACCESS_CODE },
      });
      const page = await connect();

      page.send({ type: "start_call", code, key: VISITOR_KEY });

      await page.next("denied");
      await page.closed;
      expect(crmCalls).toHaveLength(0);
      expect(keysChecked).toHaveLength(0);
      expect(agents).toHaveLength(0);
      expect(logs.some((line) => line.event === "call_refused")).toBe(true);
      expect(logText()).not.toContain(ACCESS_CODE);
      if (code !== undefined) {
        expect(logText()).not.toContain(code);
      }
    });
  });
});

describe("Given a local server without an access code", () => {
  describe("when a page starts a call without a code", () => {
    it("then the call opens", async () => {
      const { connect } = await given();
      const page = await connect();

      page.send({ type: "start_call" });

      expect(await page.next("call_started")).toBeDefined();
    });
  });

  // Links sent out while the demo had a code still carry it.
  describe("when a page starts a call with the code of an old link", () => {
    it("then the call opens", async () => {
      const { connect } = await given();
      const page = await connect();

      page.send({ type: "start_call", code: ACCESS_CODE });

      expect(await page.next("call_started")).toBeDefined();
    });
  });

  describe("when a page on another origin opens the socket", () => {
    it("then the upgrade is refused with 403 and no session exists", async () => {
      const { connect, crmCalls, logs } = await given();

      await expect(connect("https://elsewhere.example")).rejects.toThrow("403");

      expect(crmCalls).toHaveLength(0);
      expect(logs.some((line) => line.event === "upgrade_refused")).toBe(true);
    });
  });

  describe.each([
    { title: "without an Origin header", path: "/ws", origin: undefined, refusal: 403 },
    { title: "on another path", path: "/elsewhere", origin: PAGE_ORIGIN, refusal: 404 },
  ])("when a client opens a socket $title", ({ path, origin, refusal }) => {
    it(`then the upgrade is refused with ${refusal}`, async () => {
      const { address } = await given();

      const { status, socket } = await upgradeAndStay(address, path, origin);

      socket.destroy();
      expect(status).toBe(refusal);
    });
  });

  describe("when a page opens the socket and never starts a call", () => {
    it("then no browser is started and the connection is closed", async () => {
      const { connect, crmCalls } = await given({ startCallTimeoutMs: 40 });
      const page = await connect();

      await page.closed;

      expect(crmCalls).toHaveLength(0);
    });
  });

  describe("when the CRM login outlasts the time a page has to start its call", () => {
    it("then the connection stays open and the agent starts after the login", async () => {
      const login = hold();
      const { connect, agents } = await given({ startCallTimeoutMs: 200, crmLogin: login.wait });
      const page = await connect();

      page.send({ type: "start_call" });
      await page.next("call_started");

      expect(await Promise.race([page.closed, sleep(300)])).toBe("still open");
      login.release();
      await until(() => agents[0]?.started === true);
    });
  });

  describe("when the agent speaks and acts, and the page reports what was heard", () => {
    it("then each side gets everything the other sent", async () => {
      const sentence = {
        id: "sentence-1",
        text: "I will add Zoë Müller to the contacts.",
        about: "similar_contact",
      } as const;
      const action = { text: "Typed the name Zoë Müller", form: "open" } as const;
      const interrupt = { spoken: "I will add Zoë", approximate: false };
      const speechDone = {
        id: sentence.id,
        complete: false,
        spoken: "I will add Zoë Mül",
        approximate: true,
      };
      const { connect, agents } = await given();
      const page = await connect();
      page.send({ type: "start_call" });
      await until(() => agents[0]?.started === true);

      agents[0]?.context.port.say(sentence.id, sentence.text, sentence.about);
      agents[0]?.context.port.action(action.text, action.form);
      expect(await page.next("say")).toEqual({ type: "say", ...sentence });
      expect(await page.next("action")).toEqual({ type: "action", ...action });
      page.send({ type: "interrupt", ...interrupt });
      page.send({ type: "speech_done", ...speechDone });

      await until(() => agents[0]?.received.length === 2);
      expect(agents[0]?.interrupts).toEqual([interrupt]);
      expect(agents[0]?.speechReports).toEqual([speechDone]);
    });
  });

  describe("when the page sends a message that does not match the schema", () => {
    it.each([
      { title: "a user_text without text", raw: JSON.stringify({ type: "user_text" }) },
      {
        title: "a user_text of spaces only",
        raw: JSON.stringify({ type: "user_text", text: "   " }),
      },
      {
        title: "a user_text longer than the limit",
        raw: JSON.stringify({ type: "user_text", text: "a".repeat(MAX_USER_TEXT + 1) }),
      },
      { title: "something that is not JSON", raw: "{nope" },
    ])("then $title is ignored and the call stays open", async ({ raw }) => {
      const { connect, agents } = await given();
      const page = await connect();
      page.send({ type: "start_call" });
      await page.next("call_started");
      await until(() => agents[0]?.started === true);

      page.sendRaw(raw);
      page.send({ type: "user_text", text: "Create a contact" });

      await until(() => agents[0]?.received.length === 1);
      expect(agents[0]?.received).toEqual(["user_text:Create a contact"]);
    });
  });

  describe("when the page goes on sending messages that do not match the schema", () => {
    it("then the call stays open after 19, and ends at the 20th with its place free again", async () => {
      const { connect, agents, logs } = await given({ environment: { MAX_CONCURRENT_CALLS: "1" } });
      const page = await connect();
      page.send({ type: "start_call" });
      await until(() => agents[0]?.started === true);
      const send = (count: number) => {
        for (let sent = 0; sent < count; sent += 1) {
          page.sendRaw("{nope");
        }
      };

      send(19);
      page.send({ type: "user_text", text: "Create a contact" });
      await until(() => agents[0]?.received.length === 1);
      send(6);

      expect(await Promise.race([page.closed, sleep(2000)])).toBe(1008);
      await until(() => logs.some((line) => line.event === "call_closed"));
      expect(logs.filter((line) => line.event === "message_ignored")).toHaveLength(20);
      expect(agents[0]?.closed).toBe(true);
      const next = await connect();
      next.send({ type: "start_call" });
      expect(await next.next("call_started")).toBeDefined();
    });
  });

  describe("when a page is cut off for its invalid messages without answering the close", () => {
    it("then the call ends at once instead of waiting for it, and a return is refused", async () => {
      const { connect, returnTo, agents, logs } = await given({ closeTimeoutMs: 50 });
      const page = await connect();
      page.send({ type: "start_call" });
      await until(() => agents[0]?.started === true);
      // The page needs the secret of its call to ask for it back later.
      await page.next("call_started");

      // It reads nothing more, so the connection ends like one that a dropped network cut.
      page.pause();
      for (let sent = 0; sent < 20; sent += 1) {
        page.sendRaw("{nope");
      }

      await until(() => logs.some((line) => line.event === "call_closed"));
      expect(logs.map((line) => line.event)).not.toContain("call_kept");
      const returned = await returnTo(page);
      expect(await returned.next("call_gone")).toBeDefined();
    });
  });

  describe("when the page sends speech before the call listens and during the goodbye", () => {
    it("then nothing is logged for it, and the call ends as usual", async () => {
      const login = hold();
      const { connect, agents, logs } = await given({
        crmLogin: login.wait,
        agentSaysGoodbye: true,
      });
      const page = await connect();
      // As many as would end the call if they counted as messages that do not match.
      const speak = () => {
        for (let sent = 0; sent < 20; sent += 1) {
          page.sendRaw(Buffer.from([1, 0]));
        }
      };
      const ignored = () => logs.filter((line) => line.event === "message_ignored").length;
      page.send({ type: "start_call" });
      await page.next("call_started");

      speak();
      // Its log line shows that the speech before it has arrived.
      page.sendRaw("not JSON");
      await until(() => ignored() > 0);
      login.release();
      await until(() => agents[0]?.started === true);
      page.send({ type: "end_call" });
      await page.next("say");
      speak();
      page.send({
        type: "speech_done",
        id: GOODBYE_ID,
        complete: true,
        spoken: "",
        approximate: false,
      });

      expect((await page.next("call_ended")).reason).toBe("user");
      expect(await page.closed).toBe(1000);
      expect(ignored()).toBe(1);
    });
  });

  describe("when the page sends a frame larger than the limit", () => {
    it("then the connection is closed and nothing reaches the agent", async () => {
      const { connect, agents } = await given();
      const page = await connect();
      page.send({ type: "start_call" });
      await page.next("call_started");
      await until(() => agents[0]?.started === true);

      page.sendRaw(JSON.stringify({ type: "user_text", text: "a".repeat(MAX_FRAME_BYTES) }));

      await page.closed;
      await until(() => agents[0]?.closed === true);
      expect(agents[0]?.received).toEqual([]);
    });
  });

  // Only that each call opens its own: that two of them share nothing is tested in real
  // Chromium, in `crm/browser.integration.spec.ts`.
  describe("when two pages start a call at the same time", () => {
    it("then each gets a browser of its own", async () => {
      const { connect, crmCalls, agents } = await given();
      const [first, second] = await Promise.all([connect(), connect()]);

      first.send({ type: "start_call" });
      second.send({ type: "start_call" });

      await Promise.all([first.next("call_started"), second.next("call_started")]);
      await until(() => agents.length === 2 && agents.every((agent) => agent.started));
      expect(crmCalls).toHaveLength(2);
      expect(agents[0]?.context.driver).not.toBe(agents[1]?.context.driver);
    });
  });

  describe("when a page sends start_call twice", () => {
    it("then one call opens, with one browser and one agent", async () => {
      const { connect, crmCalls, agents, logs } = await given();
      const page = await connect();

      page.send({ type: "start_call" });
      page.send({ type: "start_call" });
      await until(() => agents[0]?.started === true);
      page.send({ type: "end_call" });

      await page.closed;
      await until(() => logs.some((line) => line.event === "call_closed"));
      expect(page.messages.filter((message) => message.type === "call_started")).toHaveLength(1);
      expect(crmCalls).toHaveLength(1);
      expect(agents).toHaveLength(1);
    });
  });

  describe("when a page sends something other than start_call first", () => {
    it("then the connection is closed and nothing is started", async () => {
      const { connect, crmCalls, keysChecked } = await given();
      const page = await connect();

      page.send({ type: "user_text", text: "Create a contact" });

      expect(await page.closed).toBe(1008);
      expect(crmCalls).toHaveLength(0);
      expect(keysChecked).toHaveLength(0);
    });

    it("then the connection is closed for speech as well", async () => {
      const { connect, crmCalls } = await given();
      const page = await connect();

      page.sendRaw(Buffer.from([1, 0]));

      expect(await Promise.race([page.closed, sleep(2000)])).toBe(1008);
      expect(crmCalls).toHaveLength(0);
    });
  });

  describe("when start_call arrives after the server began closing the connection", () => {
    it("then no call is started for it", async () => {
      const { connect, crmCalls, logs } = await given();
      const page = await connect();

      page.send({ type: "user_text", text: "Create a contact" });
      page.send({ type: "start_call" });

      expect(await page.closed).toBe(1008);
      await until(() => logs.some((line) => line.event === "call_closed"));
      expect(crmCalls).toHaveLength(0);
      expect(logs.some((line) => line.event === "call_started")).toBe(false);
    });
  });

  describe("when a page starts a call while the maximum number of calls is open", () => {
    it("then it is told the demo is busy and no browser is started", async () => {
      const { connect, crmCalls } = await given({ environment: { MAX_CONCURRENT_CALLS: "1" } });
      const first = await connect();
      first.send({ type: "start_call" });
      await first.next("call_started");
      const second = await connect();

      second.send({ type: "start_call" });

      await second.next("busy");
      await second.closed;
      expect(crmCalls).toHaveLength(1);
    });
  });

  describe("when the page closes while the call is open", () => {
    it("then the agent is stopped, the browser is closed, and the place is free again", async () => {
      const { connect, crmCalls, agents, logs } = await given({
        environment: { MAX_CONCURRENT_CALLS: "1" },
      });
      const page = await connect();
      page.send({ type: "start_call" });
      await page.next("call_started");
      await until(() => agents[0]?.started === true);

      page.close();

      await until(() => logs.some((line) => line.event === "call_closed"));
      expect(agents[0]?.closed).toBe(true);
      expect(crmCalls[0]?.screenStopped).toBe(true);
      expect(crmCalls[0]?.closed).toBe(true);
      expect(logs.find((line) => line.event === "call_closed")?.fields["session"]).toBe(
        agents[0]?.context.sessionId,
      );
      const next = await connect();
      next.send({ type: "start_call" });
      expect(await next.next("call_started")).toBeDefined();
    });
  });

  describe("when the page leaves and the agent throws while it is closed", () => {
    it("then the browser is still closed and the place is free again", async () => {
      const { connect, crmCalls } = await given({
        environment: { MAX_CONCURRENT_CALLS: "1" },
        createAgent: (context) => ({
          ...greetingAgent(context),
          close: () => {
            throw new Error("agent bug");
          },
        }),
      });
      const page = await connect();
      page.send({ type: "start_call" });
      await page.next("say");

      page.close();

      await until(() => crmCalls[0]?.closed === true);
      const next = await connect();
      next.send({ type: "start_call" });
      expect(await next.next("call_started")).toBeDefined();
    });
  });

  describe("when the page closes while the CRM login is still running", () => {
    it("then the place stays taken until that browser is closed", async () => {
      const login = hold();
      const { connect, crmCalls, logs } = await given({
        environment: { MAX_CONCURRENT_CALLS: "1" },
        crmLogin: login.wait,
      });
      const leaving = await connect();
      leaving.send({ type: "start_call" });
      await leaving.next("call_started");

      leaving.close();
      await until(() => logs.some((line) => line.event === "connection_closed"));
      const meanwhile = await connect();
      meanwhile.send({ type: "start_call" });

      await meanwhile.next("busy");
      login.release();
      await until(() => logs.some((line) => line.event === "call_closed"));
      expect(crmCalls[0]?.closed).toBe(true);
      const next = await connect();
      next.send({ type: "start_call" });
      expect(await next.next("call_started")).toBeDefined();
    });
  });

  describe("when the page closes while the screen stream is starting, and it never starts", () => {
    it("then the browser is closed, no agent is created, and the place is free again", async () => {
      const { connect, crmCalls, agents, logs } = await given({
        environment: { MAX_CONCURRENT_CALLS: "1" },
        screenStart: hold().wait,
      });
      const page = await connect();
      page.send({ type: "start_call" });
      await until(() => crmCalls[0]?.screenRequested === true);

      page.close();

      await until(() => logs.some((line) => line.event === "call_closed"));
      expect(crmCalls[0]?.closed).toBe(true);
      expect(agents).toHaveLength(0);
      // A page that leaves is no failure of the server.
      expect(logs.map((line) => line.event)).not.toContain("call_start_failed");
      const next = await connect();
      next.send({ type: "start_call" });
      expect(await next.next("call_started")).toBeDefined();
    });
  });

  describe("when the screen stream starts while the browser of a page that left is closing", () => {
    it("then the stream is stopped, no frame is offered again, and no agent is created", async () => {
      const screen = hold();
      const browser = hold();
      const { connect, crmCalls, agents, logs } = await given({
        screenStart: screen.wait,
        crmClose: browser.wait,
      });
      const page = await connect();
      page.send({ type: "start_call" });
      await until(() => crmCalls[0]?.screenRequested === true);
      const crm = crmCalls[0];

      page.close();
      await until(() => crm?.closed === true);
      // The connection is gone, so this frame is refused, and offered again until the stream stops.
      crm?.repaint("frame-1");
      await until(() => (crm?.sendAttempts ?? 0) > 1);
      screen.release();
      await until(() => crm?.screenStopped === true);
      const attempts = crm?.sendAttempts;
      await sleep(FRAME_RETRIES_MS);
      // The page is not closed yet, so the place is still taken.
      expect(logs.map((line) => line.event)).not.toContain("call_closed");
      browser.release();

      await until(() => logs.some((line) => line.event === "call_closed"));
      expect(crm?.sendAttempts).toBe(attempts);
      expect(agents).toHaveLength(0);
    });
  });

  describe("when the CRM page crashes while the screen stream is starting", () => {
    it("then the page is told the CRM is unreachable, and the log names no other failure", async () => {
      const screen = Promise.withResolvers<void>();
      const { connect, crmCalls, logs } = await given({ screenStart: screen.promise });
      const page = await connect();
      page.send({ type: "start_call" });
      await until(() => crmCalls[0]?.screenRequested === true);

      crmCalls[0]?.crash();
      screen.reject(new Error("The page crashed."));

      expect((await page.next("call_ended")).reason).toBe("crm_unreachable");
      await until(() => logs.some((line) => line.event === "call_closed"));
      expect(page.messages.map((message) => message.type)).toEqual(["call_started", "call_ended"]);
      expect(logs.map((line) => line.event)).not.toContain("call_start_failed");
    });
  });

  describe("when the user ends the call while the browser is starting", () => {
    it("then the call ends at once, nothing more is started, and the browser is closed", async () => {
      const login = hold();
      const { connect, crmCalls, agents, logs } = await given({ crmLogin: login.wait });
      const page = await connect();
      page.send({ type: "start_call" });
      await page.next("call_started");

      page.send({ type: "end_call" });

      expect((await page.next("call_ended")).reason).toBe("user");
      expect(page.messages.map((message) => message.type)).toEqual(["call_started", "call_ended"]);
      login.release();
      await until(() => logs.some((line) => line.event === "call_closed"));
      expect(agents).toHaveLength(0);
      expect(crmCalls[0]?.screenStarted).toBe(false);
      expect(crmCalls[0]?.closed).toBe(true);
    });
  });

  describe("when the page stops answering pings", () => {
    it("then its call is closed, while a page that answers keeps its call", async () => {
      const { connect, crmCalls, agents } = await given({ heartbeatMs: 100, resumeMs: 50 });
      const silent = await connect(undefined, { autoPong: false });
      silent.send({ type: "start_call" });
      await until(() => agents[0]?.started === true);
      const answering = await connect();
      answering.send({ type: "start_call" });
      await answering.next("call_started");

      await silent.closed;

      await until(() => crmCalls[0]?.closed === true);
      expect(await Promise.race([answering.closed, sleep(350)])).toBe("still open");
    });
  });

  describe("when the CRM page crashes during the call", () => {
    it("then the page is told the CRM is unreachable and the browser is closed", async () => {
      const { connect, crmCalls, agents, logs } = await given({
        environment: { MAX_CONCURRENT_CALLS: "1" },
      });
      const page = await connect();
      page.send({ type: "start_call" });
      await until(() => agents[0]?.started === true);

      crmCalls[0]?.crash();

      expect((await page.next("call_ended")).reason).toBe("crm_unreachable");
      await until(() => logs.some((line) => line.event === "call_closed"));
      expect(crmCalls[0]?.closed).toBe(true);
      const next = await connect();
      next.send({ type: "start_call" });
      expect(await next.next("call_started")).toBeDefined();
    });
  });

  describe("when the agent cannot be created", () => {
    it("then the page gets an error, the browser is closed, and the next call opens", async () => {
      let broken = true;
      const { connect, crmCalls, logs } = await given({
        environment: { MAX_CONCURRENT_CALLS: "1" },
        createAgent: (context) => {
          if (broken) {
            throw new Error("agent bug");
          }
          return greetingAgent(context);
        },
      });
      const page = await connect();

      page.send({ type: "start_call" });

      await page.next("error");
      await until(() => logs.some((line) => line.event === "call_closed"));
      expect(crmCalls[0]?.closed).toBe(true);
      broken = false;
      const next = await connect();
      next.send({ type: "start_call" });
      expect(await next.next("say")).toBeDefined();
    });
  });

  describe("when the agent asks for the end while it is being created", () => {
    it("then the call ends and the agent never starts", async () => {
      const { connect, logs } = await given({
        createAgent: (context) => {
          context.requestEnd("budget");
          return greetingAgent(context);
        },
      });
      const page = await connect();

      page.send({ type: "start_call" });

      expect((await page.next("call_ended")).reason).toBe("budget");
      await until(() => logs.some((line) => line.event === "call_closed"));
      expect(page.messages.some((message) => message.type === "say")).toBe(false);
    });
  });

  describe.each([
    { title: "never finishes", end: () => new Promise<void>(() => undefined) },
    {
      title: "fails",
      end: async () => {
        throw new Error("agent bug");
      },
    },
    {
      title: "throws",
      end: () => {
        throw new Error("agent bug");
      },
    },
  ])("when the agent's goodbye $title", ({ end }) => {
    it("then the call still ends and its browser is closed", async () => {
      const { connect, crmCalls } = await given({
        goodbyeTimeoutMs: 40,
        createAgent: (context) => ({ ...greetingAgent(context), end }),
      });
      const page = await connect();
      page.send({ type: "start_call" });
      await page.next("say");

      page.send({ type: "end_call" });

      expect((await page.next("call_ended")).reason).toBe("user");
      await until(() => crmCalls[0]?.closed === true);
    });
  });

  describe("when the page never answers the close", () => {
    it("then it is cut off and its browser is closed", async () => {
      const { connect, crmCalls, agents } = await given({ closeTimeoutMs: 40 });
      const page = await connect();
      page.send({ type: "start_call" });
      await until(() => agents[0]?.started === true);

      page.pause();
      page.send({ type: "end_call" });

      await until(() => crmCalls[0]?.closed === true);
      expect(agents[0]?.closed).toBe(true);
    });
  });

  describe.each<{ title: string; broken: "start" | "userText" }>([
    { title: "as it starts", broken: "start" },
    { title: "while handling a message", broken: "userText" },
  ])("when the agent throws $title", ({ broken }) => {
    it("then that call ends with an error and the server takes the next call", async () => {
      const { connect } = await given({
        createAgent: (context) => ({
          ...greetingAgent(context),
          [broken]: () => {
            throw new Error("agent bug");
          },
        }),
      });
      const page = await connect();
      page.send({ type: "start_call" });
      await page.next("call_started");

      page.send({ type: "user_text", text: "Create a contact" });

      expect((await page.next("call_ended")).reason).toBe("error");
      const next = await connect();
      next.send({ type: "start_call" });
      expect(await next.next("call_started")).toBeDefined();
    });
  });

  describe("when no user message arrives for the idle period", () => {
    it("then the agent is asked to say so and the call ends", async () => {
      const { connect, agents } = await given({ config: { idleMs: 40 } });
      const page = await connect();
      page.send({ type: "start_call" });

      const ended = await page.next("call_ended");

      expect(ended.reason).toBe("idle");
      expect(agents[0]?.endedFor).toBe("idle");
      await page.closed;
    });
  });

  describe("when the user stays active past the idle period", () => {
    it.each<{ title: string; message: ClientMessage }>([
      { title: "speech being recognised", message: { type: "activity" } },
      { title: "words", message: { type: "user_text", text: "Create a contact" } },
      {
        title: "interruptions",
        message: { type: "interrupt", spoken: "I will", approximate: false },
      },
      { title: "requests for a text", message: { type: "transcribe", id: "u1" } },
    ])("then $title keep the call open until the user goes silent", async ({ message }) => {
      const { connect, agents } = await given({ config: { idleMs: 400 } });
      const page = await connect();
      page.send({ type: "start_call" });
      await until(() => agents[0]?.started === true);

      for (let heard = 0; heard < 12; heard += 1) {
        page.send(message);
        await sleep(50);
      }

      expect(agents[0]?.endedFor).toBeUndefined();
      expect((await page.next("call_ended")).reason).toBe("idle");
    });
  });

  describe("when the call reaches its maximum duration", () => {
    it("then the call ends even though the user keeps talking", async () => {
      const { connect, agents } = await given({ config: { maxCallMs: 200, idleMs: 10_000 } });
      const page = await connect();
      page.send({ type: "start_call" });
      await until(() => agents[0]?.started === true);

      for (let said = 0; said < 8; said += 1) {
        page.send({ type: "user_text", text: "Still here" });
        await sleep(50);
      }

      const ended = await page.next("call_ended");

      expect(ended.reason).toBe("duration");
      expect(agents[0]?.endedFor).toBe("duration");
    });
  });

  describe("when the user ends the call", () => {
    it("then the call ends and the browser is closed", async () => {
      const { connect, crmCalls, agents } = await given();
      const page = await connect();
      page.send({ type: "start_call" });
      await page.next("call_started");
      await until(() => agents[0]?.started === true);

      page.send({ type: "end_call" });

      expect((await page.next("call_ended")).reason).toBe("user");
      await page.closed;
      await until(() => crmCalls[0]?.closed === true);
    });
  });

  describe("when the user presses End call twice", () => {
    it("then the call ends once", async () => {
      const { connect, agents } = await given();
      const page = await connect();
      page.send({ type: "start_call" });
      await until(() => agents[0]?.started === true);

      page.send({ type: "end_call" });
      page.send({ type: "end_call" });

      await page.closed;
      expect(page.messages.filter((message) => message.type === "call_ended")).toHaveLength(1);
      expect(agents[0]?.endCount).toBe(1);
    });
  });

  describe("when the agent says goodbye as the call ends", () => {
    it("then the screen keeps updating, and the call ends once the goodbye was spoken", async () => {
      const { connect, crmCalls, agents } = await given({ agentSaysGoodbye: true });
      const page = await connect();
      page.send({ type: "start_call" });
      await until(() => agents[0]?.started === true);
      page.send({ type: "end_call" });
      await page.next("say");
      const types = page.messages.map((message) => message.type);
      expect(types.slice(-2)).toEqual(["call_ending", "say"]);

      page.send({ type: "user_text", text: "One more thing" });
      crmCalls[0]?.repaint("frame-1");
      crmCalls[0]?.repaint("frame-2");
      await page.frameCount(1);
      page.send({ type: "frame_ack" });
      await page.frameCount(2);
      const spoken = "Goodbye.";
      page.send({
        type: "speech_done",
        id: GOODBYE_ID,
        complete: true,
        spoken,
        approximate: false,
      });

      expect((await page.next("call_ended")).reason).toBe("user");
      expect(page.frames).toEqual(["frame-1", "frame-2"]);
      expect(agents[0]?.speechReports).toEqual([
        { id: GOODBYE_ID, complete: true, spoken, approximate: false },
      ]);
    });
  });

  describe("when the CRM demo cannot be reached", () => {
    it("then the page is told so and the call ends", async () => {
      const { connect, agents } = await given({ crmUnreachable: true });
      const page = await connect();

      page.send({ type: "start_call" });

      expect((await page.next("call_ended")).reason).toBe("crm_unreachable");
      expect(agents).toHaveLength(0);
    });
  });

  describe("when the browser repaints faster than the page confirms frames", () => {
    it("then frames in between are dropped and the newest one follows the confirmation", async () => {
      const { connect, crmCalls, agents } = await given();
      const page = await connect();
      page.send({ type: "start_call" });
      await page.next("call_started");
      await until(() => agents[0]?.started === true);
      const crm = crmCalls[0];

      crm?.repaint("frame-1");
      crm?.repaint("frame-2");
      crm?.repaint("frame-3");
      await page.frameCount(1);
      page.send({ type: "frame_ack" });
      await page.frameCount(2);

      expect(page.frames).toEqual(["frame-1", "frame-3"]);
    });
  });

  describe("when the page confirms frames that a stalled connection has not delivered", () => {
    it("then frames are dropped, a sentence still arrives, and so does the last frame", async () => {
      const { connect, crmCalls, agents } = await given();
      const page = await connect();
      page.send({ type: "start_call" });
      await until(() => agents[0]?.started === true);
      const crm = crmCalls[0];
      const repaints = 40;
      const padding = ".".repeat(1024 * 1024);

      page.pause();
      for (let count = 1; count <= repaints; count += 1) {
        crm?.repaint(`frame-${count}${padding}`);
        page.send({ type: "frame_ack" });
        await until(() => crm?.acks === count);
      }
      agents[0]?.context.port.say("sentence-1", "I will add the contact.");
      page.resume();

      expect(await page.next("say")).toBeDefined();
      await until(() => page.frames.some((frame) => frame.startsWith(`frame-${repaints}.`)));
      expect(page.frames.length).toBeLessThan(repaints);
      expect(page.frames.at(-1)?.startsWith(`frame-${repaints}.`)).toBe(true);
    });
  });

  describe("when the page confirms the first frame while the call is still starting", () => {
    it("then the confirmation counts and the next frame follows once the call is open", async () => {
      const screen = hold();
      const { connect, crmCalls, agents, logs } = await given({ screenStart: screen.wait });
      const page = await connect();
      page.send({ type: "start_call" });
      await until(() => crmCalls[0]?.screenRequested === true);
      const crm = crmCalls[0];
      crm?.repaint("frame-1");
      await page.frameCount(1);

      page.send({ type: "frame_ack" });
      // Messages are handled in order: once this one is logged, the ack was handled too.
      page.sendRaw("not JSON");
      await until(() => logs.some((line) => line.event === "message_ignored"));
      screen.release();
      await until(() => agents[0]?.started === true);
      crm?.repaint("frame-2");

      await page.frameCount(2);
      expect(page.frames).toEqual(["frame-1", "frame-2"]);
    });
  });

  describe("when the page leaves too much text unread", () => {
    it("then it is cut off and its browser is closed", async () => {
      const { connect, crmCalls, agents, logs } = await given();
      const page = await connect();
      page.send({ type: "start_call" });
      await until(() => agents[0]?.started === true);

      page.pause();
      const text = ".".repeat(1024 * 1024);
      for (let count = 1; count <= 40; count += 1) {
        agents[0]?.context.port.say(`sentence-${count}`, text);
      }

      await until(() => logs.some((line) => line.event === "call_closed"));
      expect(logs.some((line) => line.event === "page_too_slow")).toBe(true);
      expect(logs.map((line) => line.event)).not.toContain("call_kept");
      expect(crmCalls[0]?.closed).toBe(true);
    });
  });

  describe("when the server holds as many connections as it may", () => {
    it("then a new one is dropped and those open stay", async () => {
      const { connect } = await given({ maxConnections: 1 });
      const page = await connect();

      await expect(connect()).rejects.toThrow();

      page.send({ type: "start_call" });
      expect(await page.next("call_started")).toBeDefined();
    });
  });

  describe("when the server stops while a call is still opening its browser", () => {
    it("then it waits until that browser is closed", async () => {
      const login = hold();
      const running = await given({ crmLogin: login.wait });
      const page = await running.connect();
      page.send({ type: "start_call" });
      await page.next("call_started");
      server = undefined;

      const stopped = running.close();
      expect(await Promise.race([stopped, sleep(50)])).toBe("still open");
      login.release();
      await stopped;

      expect(running.crmCalls[0]?.closed).toBe(true);
    });
  });

  describe("when the CRM is open and the agent listens", () => {
    it("then the page is told after call_started, and text it sends from then on reaches the agent", async () => {
      const { connect, agents } = await given();
      const page = await connect();
      page.send({ type: "start_call" });

      await page.next("call_open");
      page.send({ type: "user_text", text: "Create a contact" });

      await until(() => agents[0]?.received.includes("user_text:Create a contact") === true);
      expect(page.messages.map((message) => message.type).slice(0, 2)).toEqual([
        "call_started",
        "call_open",
      ]);
    });
  });
});

describe("Given a server behind a proxy that names the visitor", () => {
  const VISITOR = "198.51.100.7";
  const OTHER_VISITOR = "203.0.113.20";
  const OTHER_KEY = `${VISITOR_KEY}-2`;
  /** The WebSockets one address may hold. */
  const MAX_OPEN = 10;

  type TestPage = Awaited<ReturnType<TestServer["connect"]>>;

  function callClosed({ logs }: TestServer): Promise<void> {
    return until(() => logs.some((line) => line.event === "call_closed"));
  }

  describe("when a visitor with a call open starts another, with a visitor's claim in the header", () => {
    it("then only that call is refused, and another visitor still gets the second place", async () => {
      // Exactly two: a refused call that kept its place would leave none for the other visitor.
      const { connect, crmCalls, logs, logText } = await given({
        environment: { MAX_CONCURRENT_CALLS: "2" },
      });
      const first = await connect(undefined, from(VISITOR));
      first.send({ type: "start_call" });
      await first.next("call_open");

      const second = await connect(undefined, from(`203.0.113.9, ${VISITOR}`));
      second.send({ type: "start_call" });

      await second.next("address_open");
      await second.closed;
      expect(crmCalls).toHaveLength(1);
      const other = await connect(undefined, from(OTHER_VISITOR));
      other.send({ type: "start_call" });
      expect(await other.next("call_started")).toBeDefined();
      expect(logs.find((line) => line.event === "call_started")?.fields["addressKnown"]).toBe(true);
      expect(logText()).not.toContain(VISITOR);
    });
  });

  describe.each<{
    title: string;
    options?: TestServerOptions;
    autoPong?: boolean;
    key?: string;
    nextKey?: string;
    over: (page: TestPage) => Promise<unknown>;
  }>([
    {
      title: "the page ended it",
      over: async (page) => {
        await page.next("call_open");
        page.send({ type: "end_call" });
      },
    },
    {
      title: "the page vanished and did not return in time",
      options: { heartbeatMs: 100, resumeMs: 50 },
      autoPong: false,
      over: async (page) => {
        await page.next("call_started");
        await page.closed;
      },
    },
    {
      title: "its key was refused",
      options: { keyCheck: (key) => (key === VISITOR_KEY ? "rejected" : "ok") },
      key: VISITOR_KEY,
      nextKey: OTHER_KEY,
      over: (page) => page.next("key_rejected"),
    },
    {
      title: "the CRM was unavailable",
      options: { crmUnreachable: true },
      over: (page) => page.next("call_ended"),
    },
  ])(
    "when a visitor starts another call after $title",
    ({ options, autoPong = true, key, nextKey, over }) => {
      it("then the call starts", async () => {
        const running = await given(options);
        const first = await running.connect(undefined, { ...from(VISITOR), autoPong });
        first.send({ type: "start_call", key });
        await over(first);
        await callClosed(running);

        const next = await running.connect(undefined, from(VISITOR));
        next.send({ type: "start_call", key: nextKey });

        expect(await next.next("call_started")).toBeDefined();
      });
    },
  );

  describe("when a visitor's connection is cut and the page returns to the call", () => {
    it("then the call keeps its one place and its address until it ends", async () => {
      const { connect, returnTo, logs, crmCalls } = await given({
        environment: { MAX_CONCURRENT_CALLS: "2" },
      });
      const answerToStart = async (visitor: string, answer: "address_open" | "call_started") => {
        const page = await connect(undefined, from(visitor));
        page.send({ type: "start_call" });
        expect(await page.next(answer)).toBeDefined();
      };
      const first = await connect(undefined, from(VISITOR));
      first.send({ type: "start_call" });
      await first.next("call_open");

      first.cut();
      await until(() => logs.some((line) => line.event === "call_kept"));
      await answerToStart(VISITOR, "address_open");
      const returned = await returnTo(first, { socketOptions: from(VISITOR) });

      await returned.next("call_resumed");
      await answerToStart(VISITOR, "address_open");
      // The second place of two: the call that returned took no other.
      await answerToStart(OTHER_VISITOR, "call_started");
      expect(crmCalls).toHaveLength(2);
      returned.send({ type: "end_call" });
      // The refused calls log their end too, so this waits for the end of this one.
      const kept = logs.find((line) => line.event === "call_kept")?.fields["session"];
      await until(() =>
        logs.some((line) => line.event === "call_closed" && line.fields["session"] === kept),
      );
      await answerToStart(VISITOR, "call_started");
    });
  });

  describe("when a page returns more often than its address may hold connections", () => {
    it("then every return succeeds, and only the last connection counts", async () => {
      const { connect, returnTo } = await given();
      let page = await connect(undefined, from(VISITOR));
      page.send({ type: "start_call" });
      await page.next("call_open");

      for (let count = 0; count <= MAX_OPEN; count += 1) {
        // The server still trusts the old connection: the return is what ends it.
        const returned = await returnTo(page, { socketOptions: from(VISITOR) });
        await returned.next("call_resumed");
        await page.closed;
        page = returned;
      }

      await Promise.all(
        Array.from({ length: MAX_OPEN - 1 }, () => connect(undefined, from(VISITOR))),
      );
      await expect(connect(undefined, from(VISITOR))).rejects.toThrow("429");
    });
  });

  describe("when a visitor calls again after a call of half an hour", () => {
    it("then it is refused even with a key of its own, until that call is an hour old", async () => {
      const minute = 60_000;
      let now = 0;
      const running = await given({ addressCalls: new AddressCalls(undefined, () => now) });
      const { connect, crmCalls, keysChecked } = running;
      const first = await connect(undefined, from(VISITOR));
      first.send({ type: "start_call" });
      await first.next("call_open");
      now = 30 * minute;
      first.send({ type: "end_call" });
      await callClosed(running);

      const early = await connect(undefined, from(VISITOR));
      early.send({ type: "start_call", key: VISITOR_KEY });

      await early.next("address_time");
      await early.closed;
      expect(crmCalls).toHaveLength(1);
      expect(keysChecked).toEqual([SERVER_KEY]);
      now = 91 * minute;
      const later = await connect(undefined, from(VISITOR));
      later.send({ type: "start_call" });
      expect(await later.next("call_started")).toBeDefined();
    });
  });

  describe("when the proxy knows its visitors only by one private address", () => {
    it("then they are not limited as one visitor, and the log says the address is not known", async () => {
      const privateAddress = "10.0.0.8";
      const { connect, logs, logText } = await given();

      const pages = await Promise.all(
        Array.from({ length: MAX_OPEN + 1 }, () => connect(undefined, from(privateAddress))),
      );
      const callers = pages.slice(0, 2);
      for (const page of callers) {
        page.send({ type: "start_call" });
      }

      await Promise.all(callers.map((page) => page.next("call_started")));
      const started = logs.filter((line) => line.event === "call_started");
      expect(started.map((line) => line.fields["addressKnown"])).toEqual([false, false]);
      expect(logText()).not.toContain(privateAddress);
    });
  });

  describe("when a visitor holds as many connections as one address may", () => {
    it("then one more is refused with 429 until one closes, and other visitors connect", async () => {
      const { connect, logs, logText } = await given();
      const [first] = await Promise.all(
        Array.from({ length: MAX_OPEN }, () => connect(undefined, from(VISITOR))),
      );

      await expect(connect(undefined, from(VISITOR))).rejects.toThrow("429");

      expect(await connect(undefined, from(OTHER_VISITOR))).toBeDefined();
      first?.close();
      await until(() => logs.some((line) => line.event === "connection_closed"));
      expect(await connect(undefined, from(VISITOR))).toBeDefined();
      // One close gives back one place only.
      await expect(connect(undefined, from(VISITOR))).rejects.toThrow("429");
      expect(logText()).not.toContain(VISITOR);
    });
  });

  describe("when a visitor connects after upgrades that were not valid", () => {
    it("then those no longer count, and every connection it may hold opens", async () => {
      const { address, connect } = await given();
      const statuses = await Promise.all(
        Array.from({ length: MAX_OPEN }, async () => {
          const { status, socket } = await upgradeAndStay(address, "/ws", PAGE_ORIGIN, {
            ...from(VISITOR),
            withoutKey: true,
          });
          // Closes once both sides have ended, so the server's side is over too.
          const closed = once(socket, "close");
          socket.end();
          await closed;
          return status;
        }),
      );
      expect(new Set(statuses)).toEqual(new Set([400]));

      const pages = await Promise.all(
        Array.from({ length: MAX_OPEN }, () => connect(undefined, from(VISITOR))),
      );

      expect(pages).toHaveLength(MAX_OPEN);
    });
  });
});

describe("Given a server without a key of its own", () => {
  describe("when a page starts a call without a key", () => {
    it("then it is asked for the visitor's key and no browser is started", async () => {
      const { connect, crmCalls } = await given({ hasServerKey: false });
      const page = await connect();

      page.send({ type: "start_call" });

      await page.next("key_required");
      await page.closed;
      expect(crmCalls).toHaveLength(0);
    });
  });

  describe("when a page starts a call with a key Google accepts", () => {
    it("then the call runs on that key, and the log says whose key it is but nothing shows it", async () => {
      const { connect, agents, keysChecked, logs, logText } = await given({ hasServerKey: false });
      const page = await connect();

      page.send({ type: "start_call", key: VISITOR_KEY });

      await page.next("call_started");
      await until(() => agents[0]?.started === true);
      expect(keysChecked).toEqual([VISITOR_KEY]);
      expect(agents[0]?.context).toMatchObject({ key: VISITOR_KEY, onVisitorKey: true });
      expect(logs.find((line) => line.event === "call_started")?.fields["credential"]).toBe(
        "visitor",
      );
      expect(logText()).not.toContain(VISITOR_KEY);
      expect(JSON.stringify(page.messages)).not.toContain(VISITOR_KEY);
    });
  });

  describe.each([
    { title: "Google refuses", check: "rejected", answer: "key_rejected" },
    { title: "Google cannot be asked about", check: "unreachable", answer: "error" },
  ] as const)("when a page starts a call with a key $title", ({ check, answer }) => {
    it(`then the page gets only "${answer}", no browser starts, and the key is not logged`, async () => {
      const { connect, crmCalls, logText } = await given({
        hasServerKey: false,
        keyCheck: () => check,
      });
      const page = await connect();

      page.send({ type: "start_call", key: VISITOR_KEY });

      await page.closed;
      expect(page.messages.map((message) => message.type)).toEqual([answer]);
      expect(crmCalls).toHaveLength(0);
      expect(logText()).not.toContain(VISITOR_KEY);
    });
  });

  describe("when a page starts a call with a malformed key", () => {
    it("then the key is not checked, no browser starts, and the key is not logged", async () => {
      const { connect, crmCalls, keysChecked, logText } = await given({
        hasServerKey: false,
        keyCheck: () => "rejected",
      });
      const page = await connect();

      page.send({ type: "start_call", key: MALFORMED_KEY });

      await page.closed;
      expect(keysChecked).toHaveLength(0);
      expect(crmCalls).toHaveLength(0);
      expect(logText()).not.toContain(MALFORMED_KEY);
    });
  });

  describe("when the page leaves while its key is still being checked", () => {
    it("then the check is cancelled and no browser is started for it", async () => {
      // An API that answers only when the request is cancelled.
      const { connect, crmCalls, keysChecked, logs } = await given({
        hasServerKey: false,
        keyCheck: (_key, signal) =>
          new Promise<"unreachable">((resolve) => {
            signal.addEventListener("abort", () => {
              resolve("unreachable");
            });
          }),
      });
      const page = await connect();
      page.send({ type: "start_call", key: VISITOR_KEY });
      await until(() => keysChecked.length === 1);

      page.close();

      await until(() => logs.some((line) => line.event === "call_closed"));
      expect(crmCalls).toHaveLength(0);
    });

    it("then no browser is started even when the key turns out to be good", async () => {
      const answer = hold();
      const { connect, crmCalls, keysChecked, logs } = await given({
        hasServerKey: false,
        keyCheck: async () => {
          await answer.wait;
          return "ok" as const;
        },
      });
      const page = await connect();
      page.send({ type: "start_call", key: VISITOR_KEY });
      await until(() => keysChecked.length === 1);

      page.close();
      await until(() => logs.some((line) => line.event === "connection_closed"));
      answer.release();

      await until(() => logs.some((line) => line.event === "call_closed"));
      expect(crmCalls).toHaveLength(0);
    });
  });
});

describe("Given a server with a Gemini key of its own", () => {
  async function startCall(message: object, options: TestServerOptions = {}) {
    const started = await given(options);
    const page = await started.connect();
    page.send({ type: "start_call", ...message });
    return { ...started, page };
  }

  describe("when a page starts a call without a key", () => {
    it("then the call runs on the server's key, with speech written down on it, and the log says whose key it is but nothing shows it", async () => {
      const asked: string[] = [];
      const { page, agents, logs, logText } = await startCall(
        {},
        {
          transcribe: async (key) => {
            asked.push(key);
            return "Anna Testenko";
          },
        },
      );

      await page.next("call_open");
      page.sendRaw(Buffer.from([1, 0]));
      page.send({ type: "transcribe", id: "u1" });
      await page.next("transcribed");

      expect(asked).toEqual([SERVER_KEY]);
      // The day's budget counts the call: it is not on a visitor's key.
      expect(agents[0]?.context).toMatchObject({ key: SERVER_KEY, onVisitorKey: false });
      expect(logs.find((line) => line.event === "call_started")?.fields["credential"]).toBe(
        "server",
      );
      expect(logText()).not.toContain(SERVER_KEY);
      expect(JSON.stringify(page.messages)).not.toContain(SERVER_KEY);
    });
  });

  describe("when writing speech down uses up the day's budget", () => {
    async function speakTwice(message: object) {
      let asked = 0;
      const { page } = await startCall(message, {
        transcribe: async (_key, _pcm, _signal, onTokens) => {
          asked += 1;
          onTokens(100);
          return "Anna Testenko";
        },
        config: { dailyTokenBudget: 100 },
      });
      await page.next("call_open");
      for (const id of ["u1", "u2"]) {
        page.sendRaw(Buffer.from([1, 0]));
        page.send({ type: "transcribe", id });
        await until(() => page.messages.some((sent) => "id" in sent && sent.id === id));
      }
      return { asked, second: page.messages.findLast(({ type }) => type === "transcribed") };
    }

    it("then the next utterance gets no text, and the model is not asked", async () => {
      expect(await speakTwice({})).toEqual({
        asked: 1,
        second: { type: "transcribed", id: "u2" },
      });
    });

    it("then a call on a visitor's key is not held back", async () => {
      const visitor = { key: VISITOR_KEY };

      expect((await speakTwice(visitor)).asked).toBe(2);
    });
  });

  describe("when a page brings a key of its own", () => {
    it("then the call runs on that key alone", async () => {
      const { page, agents, keysChecked } = await startCall({ key: VISITOR_KEY });

      await page.next("call_open");

      expect(keysChecked).toEqual([VISITOR_KEY]);
      expect(agents[0]?.context).toMatchObject({ key: VISITOR_KEY, onVisitorKey: true });
    });
  });

  describe("when its daily budget is spent", () => {
    it("then a call without a key is refused, and Google is not asked", async () => {
      const { page, crmCalls, keysChecked } = await startCall({}, { budgetSpent: true });

      await page.next("budget_spent");
      expect(keysChecked).toEqual([]);
      expect(crmCalls).toHaveLength(0);
    });
  });

  describe.each([
    { title: "Google refuses the key", check: "rejected", answer: "key_required" },
    { title: "Google cannot be reached", check: "unreachable", answer: "error" },
  ] as const)("when $title", ({ check, answer }) => {
    it(`then the page gets ${answer}, and no browser is started`, async () => {
      const { page, crmCalls, logs, logText } = await startCall(
        {},
        { keyCheck: async () => check },
      );

      await page.next(answer);
      expect(crmCalls).toHaveLength(0);
      const refusals = logs.filter((line) => line.event === "server_key_rejected");
      expect(refusals).toHaveLength(check === "rejected" ? 1 : 0);
      expect(logText()).not.toContain(SERVER_KEY);
    });
  });
});

describe("Given a server whose daily budget is spent", () => {
  describe("when a page starts a call without a key", () => {
    it("then it gets the video address and no browser is started", async () => {
      const { connect, crmCalls } = await given({ budgetSpent: true, environment: { VIDEO_URL } });
      const page = await connect();

      page.send({ type: "start_call" });

      expect((await page.next("budget_spent")).videoUrl).toBe(VIDEO_URL);
      expect(crmCalls).toHaveLength(0);
    });
  });

  describe("when a page starts a call with its own key", () => {
    it("then the call opens on that key", async () => {
      const { connect, agents } = await given({ budgetSpent: true });
      const page = await connect();

      page.send({ type: "start_call", key: VISITOR_KEY });

      await page.next("call_started");
      await until(() => agents[0]?.started === true);
      expect(agents[0]?.context).toMatchObject({ key: VISITOR_KEY, onVisitorKey: true });
    });
  });
});

describe("Given the page's files", () => {
  describe("when a browser asks for the page", () => {
    it("then it gets the page, limited to its own scripts and styles, able to show frames, and closed to framing", async () => {
      const { address } = await given();

      const response = await get(address, "/");

      expect(response.status).toBe(200);
      expect(response.body).toBe(PAGE_HTML);
      expect(response.headers["x-content-type-options"]).toBe("nosniff");
      const policy = response.headers["content-security-policy"];
      expect(policy).toContain("script-src 'self'");
      expect(policy).toContain("style-src 'self'");
      expect(policy).toContain("img-src 'self' blob:");
      expect(policy).toContain("frame-ancestors 'none'");
    });
  });

  describe("when a browser asks for a script in the page's folder", () => {
    it("then it gets it, as a script", async () => {
      const { address } = await given();

      const response = await get(address, "/app.js");

      expect(response.status).toBe(200);
      expect(response.headers["content-type"]).toContain("text/javascript");
    });
  });

  describe.each([
    `/../${OUTSIDE_SCRIPT}`,
    `/%2e%2e/${OUTSIDE_SCRIPT}`,
    `/..%2f${OUTSIDE_SCRIPT}`,
    `/${LINK_TO_OUTSIDE}`,
    `/${UNUSED_TYPE_FILE}`,
    "/missing.js",
    "/%00",
  ])("when a client asks for %s", (path) => {
    it("then the answer is 404", async () => {
      const { address } = await given();

      expect((await get(address, path)).status).toBe(404);
    });
  });

  describe("when clients reset refused upgrades before the answer is written", () => {
    it("then the server keeps running", async () => {
      const { address } = await given();

      for (let attempt = 0; attempt < 20; attempt += 1) {
        await upgradeAndReset(address, "/ws", "https://elsewhere.example");
        await upgradeAndReset(address, "/elsewhere", "https://elsewhere.example");
      }

      expect((await get(address, "/healthz")).status).toBe(200);
    });
  });

  describe("when a client keeps a refused connection open", () => {
    it("then the server can still shut down", async () => {
      const running = await given();
      const { socket } = await upgradeAndStay(running.address, "/elsewhere");
      server = undefined;

      const outcome = await Promise.race([running.close().then(() => "closed"), sleep(1000)]);

      socket.destroy();
      expect(outcome).toBe("closed");
    });
  });

  describe("when a monitor asks whether the server is up", () => {
    it("then the health address answers", async () => {
      const { address } = await given();

      expect((await get(address, "/healthz")).status).toBe(200);
    });
  });
});

describe("Given a call on a visitor's key", () => {
  const SPOKEN = "Anna Testenko";
  const PIECES = [Buffer.from([1, 0, 2, 0]), Buffer.from([3, 0])];

  async function openCall(options: TestServerOptions = {}) {
    const started = await given(options);
    const page = await started.connect();
    page.send({ type: "start_call", key: VISITOR_KEY });
    await page.next("call_open");
    return { ...started, page };
  }

  describe("when the page sends an utterance and asks for its text", () => {
    it("then it gets what the model wrote, and no log holds the words or the key", async () => {
      const asked: { key: string; pcm: Buffer }[] = [];
      const { page, logs, logText } = await openCall({
        transcribe: async (key, pcm) => {
          asked.push({ key, pcm });
          return SPOKEN;
        },
      });
      for (const piece of PIECES) {
        page.sendRaw(piece);
        page.sendRaw(Buffer.alloc(0));
      }
      page.send({ type: "transcribe", id: "u1" });

      expect(await page.next("transcribed")).toEqual({
        type: "transcribed",
        id: "u1",
        text: SPOKEN,
      });
      expect(asked).toEqual([{ key: VISITOR_KEY, pcm: Buffer.concat(PIECES) }]);
      expect(logs.some((line) => line.event === "speech_transcribed")).toBe(true);
      expect(logText()).not.toContain(SPOKEN);
      expect(logText()).not.toContain(VISITOR_KEY);
    });
  });

  describe("when the model fails", () => {
    it("then the page learns there is no text, and the call goes on", async () => {
      const { page, agents, logs } = await openCall({
        transcribe: async () => {
          throw new Error("no");
        },
      });

      page.sendRaw(Buffer.concat(PIECES));
      page.send({ type: "transcribe", id: "u1" });

      expect(await page.next("transcribed")).toEqual({ type: "transcribed", id: "u1" });
      expect(logs.some((line) => line.event === "transcription_failed")).toBe(true);
      page.send({ type: "user_text", text: SPOKEN });
      await until(() => agents[0]?.received.includes(`user_text:${SPOKEN}`) === true);
    });
  });

  describe("when the server is set to write no speech down, and the page sends an utterance", () => {
    it("then the page learns there is no text, nothing was tried, and the call goes on", async () => {
      const { page, agents, logs } = await openCall({
        environment: { TRANSCRIBE_MODEL: "off" },
        transcribe: async () => SPOKEN,
      });

      page.sendRaw(Buffer.concat(PIECES));
      page.send({ type: "transcribe", id: "u1" });

      expect(await page.next("transcribed")).toEqual({ type: "transcribed", id: "u1" });
      // The page gets the same answer when a try fails: only the log tells the two apart.
      const events = logs.map((line) => line.event);
      expect(events).not.toContain("speech_transcribed");
      expect(events).not.toContain("transcription_failed");
      page.send({ type: "user_text", text: SPOKEN });
      await until(() => agents[0]?.received.includes(`user_text:${SPOKEN}`) === true);
    });
  });

  describe("when an utterance is longer than the limit", () => {
    it("then it is not sent to the model, and the next one is", async () => {
      const lengths: number[] = [];
      const { page } = await openCall({
        transcribe: async (_key, pcm) => {
          lengths.push(pcm.length);
          return SPOKEN;
        },
      });

      for (let sent = 0; sent <= 31 * 32_000; sent += 16_000) {
        page.sendRaw(Buffer.alloc(16_000));
      }
      page.send({ type: "transcribe", id: "long" });
      expect(await page.next("transcribed")).toEqual({ type: "transcribed", id: "long" });
      page.sendRaw(Buffer.concat(PIECES));
      page.send({ type: "transcribe", id: "next" });

      await until(() => page.messages.filter(({ type }) => type === "transcribed").length === 2);
      expect(lengths).toEqual([Buffer.concat(PIECES).length]);
    });
  });

  describe("when the page leaves while an utterance is being written down", () => {
    it("then the request is cancelled", async () => {
      const signals: AbortSignal[] = [];
      const { page } = await openCall({
        transcribe: (_key, _pcm, signal) => {
          signals.push(signal);
          return new Promise(() => undefined);
        },
      });
      page.sendRaw(Buffer.concat(PIECES));
      page.send({ type: "transcribe", id: "u1" });
      await until(() => signals.length === 1);

      page.close();

      await until(() => signals[0]?.aborted === true);
    });
  });
});
