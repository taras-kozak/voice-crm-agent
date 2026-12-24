// The real agent in a call whose connection is cut: the conversation and the user's consent after
// the page returned, and a save that was clicked before the call was over.
import { afterEach, describe, expect, it } from "vitest";

import { SAVE_QUESTION } from "../../shared/agent-wording.ts";
import {
  hold,
  inTime,
  startTestServer,
  until,
  type TestServer,
  type TestServerOptions,
} from "../testing/harness.ts";
import { calls, HeldReply, replies, ScriptedModel, toolUse } from "../testing/scripted-model.ts";

const SAY = "I'm doing that now.";
const ANNA = { firstName: "Anna", lastName: "Testenko" };
const EMAIL = "anna@example.com";
const YES = "Yes, create it";
const FIRST_WORDS = "That's everything";
const ONE_PLACE = { MAX_CONCURRENT_CALLS: "1" };

type Page = Awaited<ReturnType<TestServer["connect"]>>;
type Crm = TestServer["crmCalls"][number]["driver"];

let server: TestServer | undefined;

const saves = () => calls(toolUse("save_contact", { say: SAY, user_confirmation: YES }));

/** Opens a call on the real agent and waits for the greeting, which the page has spoken. */
async function openCall(model: ScriptedModel, options: TestServerOptions = {}) {
  const started = await startTestServer({
    ...options,
    model,
    agentTiming: { speechWaitMs: 2000, speechMsPerCharacter: 0, goodbyeMs: 50, saveWaitMs: 20 },
  });
  server = started;
  const page = await started.connect();
  page.send({ type: "start_call" });
  page.heard((await page.sentence(1)).id);
  const [crmCall] = started.crmCalls;
  if (crmCall === undefined) {
    throw new Error("The call opened no CRM.");
  }
  const session = started.logs.find((line) => line.event === "call_started")?.fields["session"];
  /** What the log says about this call, without the calls other pages tried to start. */
  const log = () => started.logs.filter((line) => line.fields["session"] === session);
  const logged = (event: string) => until(() => log().some((line) => line.event === event));
  return { ...started, page, crmCall, crm: crmCall.driver, log, logged };
}

function givenAnnaOnTheForm(crm: Crm): void {
  crm.page = "create";
  Object.assign(crm.form.fields, { ...ANNA, emailAddress: EMAIL });
}

/** A call where the user heard the form, said yes, and the agent went on to save it. */
async function givenYes(options: TestServerOptions, prepare: (crm: Crm) => void) {
  const model = new ScriptedModel(calls(toolUse("read_back", {})), saves(), replies("Done."));
  const call = await openCall(model, options);
  givenAnnaOnTheForm(call.crm);
  prepare(call.crm);
  call.page.autoSpeak = true;
  call.page.send({ type: "user_text", text: FIRST_WORDS });
  await call.page.sentence(3);
  await call.logged("turn_timing");
  call.page.send({ type: "user_text", text: YES });
  return call;
}

/** The same, up to the click: the CRM stores nothing before the test releases it. */
async function givenClickedSave(
  options: TestServerOptions = {},
  prepare: (crm: Crm) => void = () => undefined,
) {
  const store = hold();
  const call = await givenYes(options, (crm) => {
    crm.storeHeld = store.wait;
    prepare(crm);
  });
  await until(() => call.crm.saveClicked);
  return { ...call, release: store.release };
}

afterEach(async () => {
  await server?.close();
  server = undefined;
});

describe("Given a connection that is cut while the agent works", () => {
  describe("when the form is filled meanwhile, and the page returns with a yes from before it", () => {
    it("then nothing is saved on it, and the user's next yes saves the contact once", async () => {
      const filling = new HeldReply(
        calls(toolUse("start_new_contact", { say: SAY, fields: ANNA })),
      );
      const model = new ScriptedModel(
        filling,
        replies("Anything else?"),
        saves(),
        replies("Is the form right?"),
        saves(),
        replies("Done."),
      );
      const { page, crm, log, logged, returnTo } = await openCall(model);
      page.send({ type: "user_text", text: "The contact is Anna Testenko" });
      await until(() => model.requests.length === 1);
      const had = page.counted;
      page.cut();
      await logged("call_kept");
      filling.release();
      await until(() => crm.form.fields.lastName === ANNA.lastName);

      const returned = await returnTo(page);
      returned.autoSpeak = true;
      await until(() => model.requests.length === 2);
      returned.send({ type: "user_text", text: YES, received: had });
      await until(() => model.requests.length === 4);
      const afterOldYes = {
        clicked: crm.saveClicked,
        refused: log().some((line) => line.event === "save_refused"),
      };
      await until(() => returned.said().some(({ text }) => text === "Is the form right?"));
      returned.send({ type: "user_text", text: YES });
      await until(() => model.requests.length === 6);

      expect(afterOldYes).toEqual({ clicked: false, refused: true });
      expect(crm.saved.map(({ contact }) => contact.fields)).toEqual([
        expect.objectContaining(ANNA),
      ]);
    });
  });
});

describe("Given a form that was read back, and a save question that was lost on the way", () => {
  describe("when the page returns and the user agrees", () => {
    it("then the question comes once, and the same conversation saves the same form once", async () => {
      const model = new ScriptedModel(calls(toolUse("read_back", {})), saves(), replies("Done."));
      const { page, crm, crmCalls, logged, returnTo } = await openCall(model);
      givenAnnaOnTheForm(crm);
      page.send({ type: "user_text", text: FIRST_WORDS });
      page.heard((await page.sentence(2)).id);
      await page.sentence(3);
      page.cut();
      await logged("call_kept");

      const returned = await returnTo(page, { lacking: 1 });
      returned.autoSpeak = true;
      const question = await returned.sentence(1);
      const repeated = returned.messages.map((message) => message.type);
      await logged("turn_timing");
      returned.send({ type: "user_text", text: YES });
      await until(() => model.requests.length === 3);

      expect(question.text).toBe(SAVE_QUESTION);
      expect(repeated).toEqual(["call_resumed", "say"]);
      expect(crm.saved.map(({ contact }) => contact.fields)).toEqual([
        expect.objectContaining(ANNA),
      ]);
      expect(crmCalls).toHaveLength(1);
      expect(JSON.stringify(model.requests[2])).toContain(FIRST_WORDS);
    });
  });
});

describe("Given a save that was clicked and has not reported yet", () => {
  describe("when the call is over before it does", () => {
    it.each<{ title: string; leave: (page: Page) => void; over: string }>([
      {
        title: "the connection was cut and nobody returned",
        leave: (page) => {
          page.cut();
        },
        over: "page_did_not_return",
      },
      {
        title: "the user ended the call",
        leave: (page) => {
          page.send({ type: "end_call" });
        },
        over: "connection_closed",
      },
      {
        title: "the tab was closed",
        leave: (page) => {
          page.close();
        },
        over: "connection_closed",
      },
    ])(
      "then the browser and the place are kept until the contact is stored: $title",
      async ({ leave, over }) => {
        const call = await givenClickedSave({ environment: ONE_PLACE, resumeMs: 30 });

        leave(call.page);
        await call.logged(over);
        const other = await call.connect();
        other.send({ type: "start_call" });
        await other.next("busy");
        const whileHeld = { closed: call.crmCall.closed, saved: call.crm.saved.length };
        call.release();
        await call.logged("call_closed");

        expect(whileHeld).toEqual({ closed: false, saved: 0 });
        expect(call.crm.saved).toHaveLength(1);
        expect(call.crmCall.closed).toBe(true);
        const events = call.log().map((line) => line.event);
        expect(events.filter((event) => event === "contact_saved")).toHaveLength(1);
        expect(events.indexOf("contact_saved")).toBeLessThan(events.indexOf("call_closed"));
        for (const value of [ANNA.firstName, ANNA.lastName, EMAIL]) {
          expect(call.logText()).not.toContain(value);
        }
      },
    );
  });

  describe("when the server stops before it does", () => {
    it("then the server waits until the contact is stored, and only then closes the browser", async () => {
      const call = await givenClickedSave();
      server = undefined;

      let isStopped = false;
      const stopped = call.close().then(() => {
        isStopped = true;
      });
      await call.logged("connection_closed");
      // Long enough for a server that does not wait to close everything.
      await new Promise((resolve) => {
        setTimeout(resolve, 50);
      });
      const whileHeld = { isStopped, closed: call.crmCall.closed };
      call.release();
      await inTime(stopped, "the server to stop");

      expect(whileHeld).toEqual({ isStopped: false, closed: false });
      expect(call.crm.saved).toHaveLength(1);
      expect(call.log().map((line) => line.event)).toContain("contact_saved");
      expect(call.crmCall.closed).toBe(true);
    });
  });

  describe("when the tab is closed and the save then stores nothing", () => {
    it.each<{ title: string; prepare: (crm: Crm) => void; event: string; reason?: string }>([
      {
        title: "nothing confirmed it",
        prepare: (crm) => {
          crm.storeFails = true;
        },
        event: "save_unconfirmed",
      },
      {
        title: "the CRM refused a value",
        prepare: (crm) => {
          crm.form.fields.lastName = "";
        },
        event: "save_failed",
        reason: "validation",
      },
      {
        title: "the CRM has a contact like it",
        prepare: (crm) => {
          crm.saved.push({ id: "c0000000000000009", contact: structuredClone(crm.form) });
        },
        event: "save_failed",
        reason: "duplicate",
      },
    ])("then the log still says how it ended: $title", async ({ prepare, event, reason }) => {
      const { page, log, logged, release } = await givenClickedSave({}, prepare);

      page.close();
      await logged("connection_closed");
      release();
      await logged("call_closed");

      const outcomes = log().filter((line) =>
        ["contact_saved", "save_unconfirmed", "save_failed"].includes(line.event),
      );
      expect(outcomes.map((line) => [line.event, line.fields["reason"]])).toEqual([
        [event, reason],
      ]);
      const events = log().map((line) => line.event);
      expect(events.indexOf(event)).toBeLessThan(events.indexOf("call_closed"));
    });
  });

  describe("when the tab is closed and the save never reports", () => {
    it("then the browser is closed after a while, and the next call starts", async () => {
      const call = await givenClickedSave({ environment: ONE_PLACE, clickedSaveMs: 100 });

      call.page.close();
      await call.logged("call_closed");

      expect(call.crmCall.closed).toBe(true);
      const next = await call.connect();
      next.send({ type: "start_call" });
      expect(await next.next("call_open")).toBeDefined();
    });
  });
});

describe("Given a save whose cursor has not reached the button yet", () => {
  describe("when the tab is closed", () => {
    it("then Save is not clicked, and the log says that the save was interrupted", async () => {
      const call = await givenYes({}, (crm) => {
        crm.actionMs = 500;
      });
      await until(() => call.crm.actions.includes("save"));

      call.page.close();
      await call.logged("call_closed");

      expect(call.crm.saveClicked).toBe(false);
      expect(call.crm.saved).toHaveLength(0);
      const failed = call.log().filter((line) => line.event === "save_failed");
      expect(failed.map((line) => line.fields["reason"])).toEqual(["interrupted"]);
    });
  });
});
