// A call whose connection is cut and that goes on over another one, seen from the server. The agent
// only records, so each test tells what the session itself does.
import { afterEach, describe, expect, it } from "vitest";

import {
  GOODBYE_ID,
  hold,
  inTime,
  startTestServer,
  until,
  type TestServer,
  type TestServerOptions,
} from "./testing/harness.ts";

type Page = Awaited<ReturnType<TestServer["connect"]>>;

/** More messages than the server keeps for a page that may return. */
const TOO_MANY_MESSAGES = 5_001;
const ONE_PLACE = { MAX_CONCURRENT_CALLS: "1" };

let server: TestServer | undefined;

/** A server, with the two waits most tests need. */
async function given(options: TestServerOptions = {}) {
  const started = await startTestServer(options);
  server = started;
  const count = (event: string) => started.logs.filter((line) => line.event === event).length;
  return {
    ...started,
    logged: (event: string, times = 1) => until(() => count(event) >= times),
    /** The page says this, and the first agent has it. */
    reaches: async (page: Page, text: string) => {
      page.send({ type: "user_text", text });
      await until(() => started.agents[0]?.received.includes(`user_text:${text}`) === true);
    },
  };
}

async function startCall({ connect }: Pick<TestServer, "connect">): Promise<Page> {
  const page = await connect();
  page.send({ type: "start_call" });
  return page;
}

/** A server with one open call. */
async function givenCall(options: TestServerOptions = {}) {
  const started = await given(options);
  const page = await startCall(started);
  await page.next("call_open");
  const [agent] = started.agents;
  const [crm] = started.crmCalls;
  if (agent === undefined || crm === undefined) {
    throw new Error("The call opened without an agent or a CRM.");
  }
  return { ...started, page, agent, crm };
}

/** The same, with the connection cut and the call waiting for its page. */
async function givenKeptCall(options: TestServerOptions = {}) {
  const call = await givenCall(options);
  call.page.cut();
  await call.logged("call_kept");
  return call;
}

function typesOf(page: Page): string[] {
  return page.messages.map((message) => message.type);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

afterEach(async () => {
  await server?.close();
  server = undefined;
});

describe("Given an open call", () => {
  describe("when its page comes back on another connection", () => {
    it.each([
      { title: "while the server still trusts the old one", silent: false },
      { title: "after the old one missed a pong", silent: true },
    ])("then the same call goes on there, $title", async ({ silent }) => {
      const { connect, returnTo, reaches, logged, logText, agents, crmCalls } = await given(
        silent ? { heartbeatMs: 100 } : {},
      );
      const page = await connect(undefined, { autoPong: !silent });
      page.send({ type: "start_call" });
      await page.next("call_open");
      await reaches(page, "Create a contact");
      if (silent) {
        await logged("call_kept");
      }

      const returned = await returnTo(page);

      expect((await returned.next("call_resumed")).received).toBe(1);
      await inTime(page.closed, "the old connection to close");
      await reaches(returned, "Anna Testenko");
      agents[0]?.context.port.say("s1", "All right.");
      await returned.next("say");
      expect(agents).toHaveLength(1);
      expect(crmCalls).toHaveLength(1);
      expect(logText()).not.toContain(page.secret);
    });
  });

  describe("when a page that returned goes on for longer than a cut call is kept", () => {
    it("then the call is still there", async () => {
      const resumeMs = 500;
      const { page, returnTo, reaches } = await givenKeptCall({ resumeMs });

      const returned = await returnTo(page);
      await sleep(resumeMs + 100);

      await reaches(returned, "Anna Testenko");
    });
  });

  describe("when the page moved to another connection and answers every ping there", () => {
    it("then that connection stays, whatever became of the old one's pings", async () => {
      const heartbeatMs = 100;
      const { page, returnTo, reaches, logs } = await givenCall({ heartbeatMs });

      const returned = await returnTo(page);
      // A ping without an answer closes the connection at the next one.
      await sleep(3.5 * heartbeatMs);

      await reaches(returned, "Anna Testenko");
      expect(logs.map((line) => line.event)).not.toContain("call_kept");
    });
  });

  describe("when the page sent words that the server cannot read, and returns", () => {
    it("then they count as arrived, so the page does not repeat what came before", async () => {
      const { page, returnTo, logged } = await givenCall();
      page.sendRaw(JSON.stringify({ type: "user_text", text: 5 }));
      await logged("message_ignored");

      const returned = await returnTo(page);

      expect((await returned.next("call_resumed")).received).toBe(1);
    });
  });

  describe("when the connection is cut after the agent said something", () => {
    /** `had`: how many messages the page had before the agent said it. */
    async function givenReturn(lacking: 0 | 1) {
      const call = await givenCall();
      call.agent.context.port.say("s1", "The form is filled.");
      await call.page.sentence(1);
      const had = call.page.counted - 1;
      call.page.cut();
      await call.logged("call_kept");
      const returned = await call.returnTo(call.page, { lacking });
      await returned.next(lacking === 1 ? "say" : "call_resumed");
      return { ...call, returned, had };
    }

    it.each<{ title: string; lacking: 0 | 1 }>([
      { title: "the page lost it", lacking: 1 },
      { title: "the page had it, and only the user's words were lost", lacking: 0 },
    ])(
      "then words from before it are behind, and later ones are not: $title",
      async ({ lacking }) => {
        const { returned, had, reaches, agent } = await givenReturn(lacking);

        returned.send({ type: "user_text", text: "Yes", received: had });
        returned.send({ type: "user_text", text: "Yes, please", received: undefined });
        await reaches(returned, "Save it");

        expect(agent.saidBehind).toEqual([true, true, false]);
      },
    );

    it("then the old words are still behind when a second cut comes before they arrive", async () => {
      const { returned, had, reaches, returnTo, logged, agent } = await givenReturn(1);
      returned.cut();
      await logged("call_kept", 2);

      const again = await returnTo(returned);
      again.send({ type: "user_text", text: "Yes", received: had });
      await reaches(again, "Save it");

      expect(agent.saidBehind).toEqual([true, false]);
    });
  });

  describe("when the connection was never cut", () => {
    it("then no words are behind, also those said before the page had everything", async () => {
      const { page, agent, reaches } = await givenCall();
      agent.context.port.say("s1", "Who is the contact?");

      page.send({ type: "user_text", text: "Hello", received: 0 });
      await reaches(page, "Anna Testenko");

      expect(agent.saidBehind).toEqual([false, false]);
    });
  });

  describe("when the page lost a warning and a change of the form with the connection", () => {
    it("then it gets both again, with what they say about the form", async () => {
      const { page, agent, logged, returnTo } = await givenCall();
      agent.context.port.say("s1", "There is one like it.", "similar_contact");
      agent.context.port.action("Filled the email", "open");
      await page.next("action");
      page.cut();
      await logged("call_kept");

      const returned = await returnTo(page, { lacking: 2 });

      expect((await returned.next("say")).about).toBe("similar_contact");
      expect((await returned.next("action")).form).toBe("open");
    });
  });

  describe("when the connection is cut in the middle of the goodbye", () => {
    it("then the page gets the goodbye again, and the call ends once it was spoken", async () => {
      const { page, agent, crm, returnTo } = await givenCall({ agentSaysGoodbye: true });
      agent.context.requestEnd("idle");
      await page.sentence(1);
      page.cut();

      const returned = await returnTo(page, { lacking: 2 });

      await returned.sentence(1);
      expect(typesOf(returned)).toEqual(["call_resumed", "call_ending", "say"]);
      expect(crm.closed).toBe(false);
      returned.heard(GOODBYE_ID);
      expect((await returned.next("call_ended")).reason).toBe("idle");
      await until(() => crm.closed);
    });
  });

  describe("when the connection is cut in the middle of an utterance", () => {
    it("then the model gets only the audio sent after the return", async () => {
      const written: Buffer[] = [];
      const { page, returnTo, reaches } = await givenCall({
        transcribe: async (_key, pcm) => {
          written.push(pcm);
          return "Testenko";
        },
      });
      const after = Buffer.from([5, 0, 6, 0]);
      page.sendRaw(Buffer.from([1, 0, 2, 0]));
      // Messages arrive in order: once the agent has these words, the audio was handled too.
      await reaches(page, "Hello");
      page.cut();

      const returned = await returnTo(page);
      await returned.next("call_resumed");
      returned.sendRaw(after);
      returned.send({ type: "transcribe", id: "u1" });

      await returned.next("transcribed");
      expect(written).toEqual([after]);
    });
  });

  describe("when the connection is cut before the page confirmed the picture", () => {
    it("then each return brings the newest picture once, without waiting for a repaint", async () => {
      const { page, agent, crm, returnTo, logged } = await givenCall();
      crm.repaint("frame-1");
      await page.frameCount(1);
      page.cut();
      await logged("call_kept");

      const second = await returnTo(page);
      await second.frameCount(1);
      second.cut();
      await logged("call_kept", 2);
      crm.repaint("frame-2");
      const third = await returnTo(second);
      await third.frameCount(1);
      agent.context.port.say("s1", "Here it is.");
      await third.sentence(1);

      expect(second.frames).toEqual(["frame-1"]);
      expect(third.frames).toEqual(["frame-2"]);
    });
  });

  describe("when the idle period has partly passed before the page returns", () => {
    it("then the whole period starts again with the return", async () => {
      const idleMs = 1000;
      const { page, returnTo } = await givenCall({ config: { idleMs } });
      page.cut();
      await sleep(150);

      const returnedAt = performance.now();
      const returned = await returnTo(page);
      const { reason } = await returned.next("call_ended");

      expect(reason).toBe("idle");
      // A timer may fire a millisecond early.
      expect(performance.now() - returnedAt).toBeGreaterThan(idleMs - 5);
    });
  });

  describe("when the page asked for more messages than the server keeps, and is cut", () => {
    it("then the call ends at once instead of waiting for it", async () => {
      const { page, agent, crm } = await givenCall();
      for (let number = 1; number <= TOO_MANY_MESSAGES; number += 1) {
        agent.context.port.action("Filled");
      }

      page.cut();

      await until(() => crm.closed);
    });
  });
});

describe("Given a call that is still opening its browser", () => {
  describe("when the connection is cut and the page returns before the CRM is there", () => {
    it("then the call opens on the new connection, with one browser", async () => {
      const login = hold();
      const started = await given({ crmLogin: login.wait });
      const page = await startCall(started);
      await page.next("call_started");
      page.cut();
      await started.logged("call_kept");

      const returned = await started.returnTo(page);
      await returned.next("call_resumed");
      login.release();

      await returned.next("call_open");
      expect(started.agents.map((agent) => agent.started)).toEqual([true]);
      expect(started.crmCalls).toHaveLength(1);
    });
  });

  describe("when the page returns before the screen stream has started", () => {
    it("then it gets the picture sent before the cut", async () => {
      const screen = hold();
      const started = await given({ screenStart: screen.wait });
      const page = await startCall(started);
      await until(() => started.crmCalls[0]?.screenRequested === true);
      started.crmCalls[0]?.repaint("frame-1");
      await page.frameCount(1);
      page.cut();
      await started.logged("call_kept");

      const returned = await started.returnTo(page);
      await returned.next("call_resumed");
      screen.release();

      await returned.frameCount(1);
      expect(returned.frames).toEqual(["frame-1"]);
    });
  });
});

describe("Given a call that waits for its page", () => {
  describe("when nobody returns in time", () => {
    it("then its place is taken until then, and free afterwards, and a late page is told", async () => {
      const call = await givenKeptCall({ environment: ONE_PLACE, resumeMs: 1000 });
      const tooEarly = await startCall(call);
      await tooEarly.next("busy");
      expect(call.crm.closed).toBe(false);

      // The refused call is closed too, and logs the same.
      await call.logged("call_closed", 2);

      expect(call.crm.closed).toBe(true);
      const next = await startCall(call);
      await next.next("call_open");
      const late = await call.returnTo(call.page);
      await late.next("call_gone");
      await inTime(late.closed, "the late connection to close");
    });
  });

  describe("when the idle period ends meanwhile", () => {
    it("then it closes at once, its place is free, and a page that returns is told", async () => {
      const call = await givenKeptCall({ environment: ONE_PLACE, config: { idleMs: 500 } });

      await call.logged("call_closed");
      expect(call.crm.closed).toBe(true);
      const next = await startCall(call);
      await next.next("call_open");
      const late = await call.returnTo(call.page);
      await late.next("call_gone");
    });
  });

  describe("when the server stops", () => {
    it("then it closes the call without waiting for the page", async () => {
      const call = await givenKeptCall();
      server = undefined;

      await inTime(call.close(), "the server to stop");

      expect(call.crm.closed).toBe(true);
    });
  });
});

describe("Given a call in progress and a page that asks for a call it cannot have", () => {
  it.each<{
    title: string;
    asks: (call: Awaited<ReturnType<typeof givenCall>>) => Promise<{
      call: string;
      received: number;
    }>;
  }>([
    {
      title: "the secret is unknown",
      asks: async () => ({ call: "no-such-secret-for-this-test", received: 0 }),
    },
    {
      title: "its call is over",
      asks: async (call) => {
        const over = await startCall(call);
        await over.next("call_open");
        over.send({ type: "end_call" });
        await inTime(over.closed, "the ended call to close its connection");
        return { call: over.secret, received: over.counted };
      },
    },
    {
      title: "it claims more messages than were sent",
      asks: async ({ page }) => ({ call: page.secret, received: page.counted + 1 }),
    },
  ])(
    "then it is told and closed when $title, and the call in progress goes on",
    async ({ asks }) => {
      const call = await givenCall();
      const asked = await asks(call);

      const refused = await call.returnTo(call.page, asked);

      await refused.next("call_gone");
      await inTime(refused.closed, "the refused connection to close");
      expect(call.logText()).not.toContain(asked.call);
      await call.reaches(call.page, "Anna Testenko");
      const returned = await call.returnTo(call.page);
      await returned.next("call_resumed");
      await call.reaches(returned, "Save it");
    },
  );
});

describe("Given a call whose key is still being checked", () => {
  describe("when the server stops", () => {
    it("then it stops at once and opens no browser", async () => {
      // The answer crosses the stop: the key is good, and the call is over.
      const { connect, close, keysChecked, crmCalls } = await given({
        keyCheck: (_key, signal) =>
          new Promise<"ok">((resolve) => {
            signal.addEventListener("abort", () => {
              resolve("ok");
            });
          }),
      });
      await startCall({ connect });
      await until(() => keysChecked.length === 1);
      server = undefined;

      await inTime(close(), "the server to stop");

      expect(crmCalls).toHaveLength(0);
    });
  });
});
