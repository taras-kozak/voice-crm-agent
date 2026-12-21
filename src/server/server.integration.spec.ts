import { request } from "node:http";

import { afterEach, describe, expect, it } from "vitest";

import { MAX_FRAME_BYTES, MAX_USER_TEXT } from "./protocol.ts";
import {
  PAGE_HTML,
  startTestServer,
  until,
  type TestServer,
  type TestServerOptions,
} from "./testing/harness.ts";

const ACCESS_CODE = "c0de-for-the-reviewers-2026";
const VISITOR_KEY = "sk-ant-visitor-key-for-this-test-only";
const VIDEO_URL = "https://video.example.org/demo";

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

  describe("when a page on another origin opens the socket", () => {
    it("then the upgrade is refused with 403 and no session exists", async () => {
      const { connect, crmCalls, logs } = await given();

      await expect(connect("https://elsewhere.example")).rejects.toThrow("403");

      expect(crmCalls).toHaveLength(0);
      expect(logs.some((line) => line.event === "upgrade_refused")).toBe(true);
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

  describe("when the page sends a message that does not match the schema", () => {
    it.each([
      { title: "a user_text without text", raw: JSON.stringify({ type: "user_text" }) },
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

  describe("when two pages start a call at the same time", () => {
    it("then each gets its own browser, and a form filled in one is not in the other", async () => {
      const { connect, crmCalls } = await given();
      const [first, second] = await Promise.all([connect(), connect()]);

      first.send({ type: "start_call" });
      second.send({ type: "start_call" });
      await Promise.all([first.next("call_started"), second.next("call_started")]);
      await until(() => crmCalls.length === 2);
      const [one, other] = crmCalls;
      await one?.driver.openContacts(AbortSignal.any([]));
      await one?.driver.startNewContact(AbortSignal.any([]));
      await one?.driver.fillForm({ firstName: "Anna" }, AbortSignal.any([]));

      expect(one?.driver.form.fields.firstName).toBe("Anna");
      expect(other?.driver.form.fields.firstName).toBe("");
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
      expect(crmCalls[0]?.closed).toBe(true);
      expect(logs.find((line) => line.event === "call_closed")?.fields["session"]).toBe(
        agents[0]?.context.sessionId,
      );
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

  describe("when the call reaches its maximum duration", () => {
    it("then the call ends even though the user keeps talking", async () => {
      const { connect, agents } = await given({ config: { maxCallMs: 60, idleMs: 10_000 } });
      const page = await connect();
      page.send({ type: "start_call" });
      await page.next("call_started");
      page.send({ type: "user_text", text: "Still here" });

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
});

describe("Given a server without a Claude credential of its own", () => {
  describe("when a page starts a call without a key", () => {
    it("then it is asked for the visitor's key and no browser is started", async () => {
      const { connect, crmCalls } = await given({ hasServerCredential: false });
      const page = await connect();

      page.send({ type: "start_call" });

      await page.next("key_required");
      await page.closed;
      expect(crmCalls).toHaveLength(0);
    });
  });

  describe("when a page starts a call with a key the Claude API accepts", () => {
    it("then the call runs on that key, which appears in no log line and no message", async () => {
      const { connect, agents, logText } = await given({ hasServerCredential: false });
      const page = await connect();

      page.send({ type: "start_call", key: VISITOR_KEY });

      await page.next("call_started");
      await until(() => agents[0]?.started === true);
      expect(agents[0]?.context.visitorKey).toBe(VISITOR_KEY);
      expect(logText()).not.toContain(VISITOR_KEY);
      expect(JSON.stringify(page.messages)).not.toContain(VISITOR_KEY);
    });
  });

  describe("when a page starts a call with a key the Claude API refuses", () => {
    it("then the key is rejected before any browser starts, and is not logged", async () => {
      const { connect, crmCalls, logText } = await given({
        hasServerCredential: false,
        keyCheck: () => "rejected",
      });
      const page = await connect();

      page.send({ type: "start_call", key: VISITOR_KEY });

      await page.next("key_rejected");
      await page.closed;
      expect(crmCalls).toHaveLength(0);
      expect(logText()).not.toContain(VISITOR_KEY);
    });
  });

  describe("when the page leaves while its key is still being checked", () => {
    it("then no browser is started for it", async () => {
      let answer: (result: "ok") => void = () => undefined;
      const { connect, crmCalls, keysChecked, logs } = await given({
        hasServerCredential: false,
        keyCheck: () =>
          new Promise<"ok">((resolve) => {
            answer = resolve;
          }),
      });
      const page = await connect();
      page.send({ type: "start_call", key: VISITOR_KEY });
      await until(() => keysChecked.length === 1);

      page.close();
      await until(() => logs.some((line) => line.event === "call_closed"));
      answer("ok");
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(crmCalls).toHaveLength(0);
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
      expect(agents[0]?.context.visitorKey).toBe(VISITOR_KEY);
    });
  });
});

describe("Given the page's files", () => {
  describe("when a browser asks for the page", () => {
    it("then it gets the page, with scripts and styles limited to this origin", async () => {
      const { address } = await given();

      const response = await get(address, "/");

      expect(response.status).toBe(200);
      expect(response.body).toBe(PAGE_HTML);
      expect(response.headers["x-content-type-options"]).toBe("nosniff");
      expect(response.headers["content-security-policy"]).toContain("script-src 'self'");
      expect(response.headers["content-security-policy"]).toContain("style-src 'self'");
    });
  });

  describe.each(["/../package.json", "/%2e%2e/package.json", "/..%2f..%2fpackage.json", "/%00"])(
    "when a client asks for %s",
    (path) => {
      it("then the answer is 404", async () => {
        const { address } = await given();

        expect((await get(address, path)).status).toBe(404);
      });
    },
  );

  describe("when a monitor asks whether the server is up", () => {
    it("then the health address answers", async () => {
      const { address } = await given();

      expect((await get(address, "/healthz")).status).toBe(200);
    });
  });
});
