import type { BrowserContext, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { pageLocators as ids } from "../client/locators.ts";
import {
  startTestServer,
  until,
  type TestServer,
  type TestServerOptions,
} from "../server/testing/harness.ts";
import { buildPageAndBrowser, type BuiltPage } from "./page-harness.ts";
import { NO_SPEECH_RECOGNITION, NO_SPEECH_SYNTHESIS, SPEECH_STAND_IN } from "./speech-stand-in.ts";

const SENTENCE = "The contact is Anna Kovalenko";
const NEXT_SENTENCE = "Shall I create this contact?";
const LATER_SENTENCE = "What is the right name?";
/** As long as a read-back: a voice needs about ten seconds for it. */
const LONG =
  "I have Anna Kovalenko from Northwind Trading, the email is anna at northwind dot example, and the phone number ends with four two seven. Shall I create this contact?";
/** The page's class for an agent line that was cut off. */
const INTERRUPTED = "interrupted";

let built: BuiltPage;
let server: TestServer | undefined;
let context: BrowserContext | undefined;

/** Opens the page with this speech edge and starts a call. */
async function openCall(
  speech = SPEECH_STAND_IN,
  options: TestServerOptions = {},
): Promise<{ page: Page; server: TestServer }> {
  const started = await startTestServer({ ...options, publicDir: built.publicDir });
  server = started;
  context = await built.browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(speech + NO_SPEECH_RECOGNITION);
  const page = await context.newPage();
  await page.goto(`${started.address}/`);
  await page.locator(`#${ids.startCall}`).click();
  await until(() => started.agents[0]?.started === true);
  await page.locator(`#${ids.interrupt}:enabled`).waitFor();
  return { page, server: started };
}

/** The agent of the call says a sentence; resolves once the page has asked the voice for it. */
async function agentSays(page: Page, started: TestServer, id: string, text: string) {
  started.agents[0]?.context.port.say(id, text);
  await pageUntil(page, `window.speechStandIn.speaking() === ${JSON.stringify(text)}`);
}

/** Polls an expression in the page until it is true: the page's policy forbids `eval`. */
async function pageUntil(page: Page, expression: string): Promise<void> {
  while ((await page.evaluate(expression)) !== true) {
    await new Promise((resolve) => {
      setTimeout(resolve, 10);
    });
  }
}

function reports(started: TestServer) {
  return started.agents[0]?.speechReports ?? [];
}

function line(page: Page, text: string) {
  return page.locator(`#${ids.transcript} li`).filter({ hasText: text });
}

beforeAll(async () => {
  built = await buildPageAndBrowser();
});

afterAll(async () => {
  await built.dispose();
});

afterEach(async () => {
  await context?.close();
  await server?.close();
  context = undefined;
  server = undefined;
});

describe("Given a call in a browser that can speak", () => {
  describe("when the agent says two sentences", () => {
    it("then they are spoken in order with a voice that runs on the device, and each is reported as spoken", async () => {
      const { page, server: started } = await openCall();

      started.agents[0]?.context.port.say("s1", SENTENCE);
      started.agents[0]?.context.port.say("s2", NEXT_SENTENCE);

      await until(() => reports(started).length === 2);
      expect(reports(started)).toEqual([
        { id: "s1", complete: true, spoken: SENTENCE, approximate: false },
        { id: "s2", complete: true, spoken: NEXT_SENTENCE, approximate: false },
      ]);
      expect(await page.evaluate("JSON.stringify(window.speechStandIn.state.started)")).toBe(
        JSON.stringify([
          { text: SENTENCE, voice: "Device voice" },
          { text: NEXT_SENTENCE, voice: "Device voice" },
        ]),
      );
    });
  });

  describe("when a sentence is still being spoken", () => {
    it("then the server has no report for it yet, and gets one when the voice ends", async () => {
      const { page, server: started } = await openCall();
      await page.evaluate("window.speechStandIn.hold()");
      await agentSays(page, started, "s1", SENTENCE);

      expect(reports(started)).toEqual([]);
      await page.evaluate("window.speechStandIn.finish()");

      await until(() => reports(started).length === 1);
      expect(reports(started)[0]).toMatchObject({ id: "s1", complete: true });
    });
  });

  describe.each([
    { title: "presses Interrupt", act: (page: Page) => page.locator(`#${ids.interrupt}`).click() },
    { title: "presses Escape", act: (page: Page) => page.keyboard.press("Escape") },
  ])("when the user $title while the voice is at the fourth word", ({ act }) => {
    it("then speech stops, the server learns the words before it, and the transcript keeps only those", async () => {
      const { page, server: started } = await openCall();
      await page.evaluate("window.speechStandIn.hold()");
      await agentSays(page, started, "s1", SENTENCE);
      started.agents[0]?.context.port.say("s2", NEXT_SENTENCE);
      await line(page, NEXT_SENTENCE).waitFor();
      for (const word of ["The", "contact", "is", "Anna"]) {
        await page.evaluate(`window.speechStandIn.boundary(${SENTENCE.indexOf(word)})`);
      }
      // A late event for an earlier word: the voice has already passed it.
      await page.evaluate(`window.speechStandIn.boundary(${SENTENCE.indexOf("contact")})`);

      await act(page);

      await until(() => started.agents[0]?.interrupts.length === 1);
      expect(started.agents[0]?.interrupts).toEqual([
        { spoken: "The contact is", approximate: false },
      ]);
      await until(() => reports(started).length === 2);
      expect(reports(started)).toEqual([
        { id: "s1", complete: false, spoken: "The contact is", approximate: false },
        { id: "s2", complete: false, spoken: "", approximate: false },
      ]);
      // The interrupt comes first: a waiting reply's empty report would hide what was heard.
      expect(started.agents[0]?.received).toEqual([
        "interrupt:The contact is",
        "speech_done:s1:false",
        "speech_done:s2:false",
      ]);
      expect(await page.evaluate("window.speechStandIn.speaking()")).toBeNull();
      expect(await page.evaluate("window.speechStandIn.state.cancels")).toBe(1);
      const cutOff = page.locator(`#${ids.transcript} li.${INTERRUPTED}`);
      expect(await cutOff.count()).toBe(2);
      expect(await cutOff.first().textContent()).toContain("The contact is");
      expect(await cutOff.first().textContent()).not.toContain("Anna");
      expect(await line(page, NEXT_SENTENCE).count()).toBe(0);

      // The dropped sentence stays dropped: the agent's next reply is what the user hears next.
      started.agents[0]?.context.port.say("s3", LATER_SENTENCE);
      await pageUntil(page, "window.speechStandIn.state.started.length === 2");
      expect(await page.evaluate("window.speechStandIn.speaking()")).toBe(LATER_SENTENCE);
      expect(
        await page.evaluate("window.speechStandIn.state.started.map(({ text }) => text)"),
      ).toEqual([SENTENCE, LATER_SENTENCE]);
    });
  });

  describe("when the user interrupts before the voice has started", () => {
    it("then the server learns that nothing was heard", async () => {
      const { page, server: started } = await openCall();
      // The voice starts in a timer of the page, which a paused clock never runs.
      await page.clock.install();
      await page.clock.pauseAt(Date.now() + 60_000);
      await agentSays(page, started, "s1", SENTENCE);
      expect(await page.evaluate("window.speechStandIn.state.started")).toEqual([]);

      await page.locator(`#${ids.interrupt}`).click();

      await until(() => started.agents[0]?.interrupts.length === 1);
      expect(started.agents[0]?.interrupts).toEqual([{ spoken: "", approximate: false }]);
      await until(() => reports(started).length === 1);
      expect(reports(started)).toEqual([
        { id: "s1", complete: false, spoken: "", approximate: false },
      ]);
    });
  });

  describe("when the browser fails to speak a sentence", () => {
    it("then the sentence is reported, its line stays whole, and the next one is spoken", async () => {
      const { page, server: started } = await openCall();
      await page.evaluate("window.speechStandIn.hold()");
      await agentSays(page, started, "s1", SENTENCE);
      started.agents[0]?.context.port.say("s2", NEXT_SENTENCE);
      await line(page, NEXT_SENTENCE).waitFor();

      await page.evaluate("window.speechStandIn.fail()");

      await pageUntil(page, `window.speechStandIn.speaking() === ${JSON.stringify(NEXT_SENTENCE)}`);
      await until(() => reports(started).length === 1);
      expect(reports(started)[0]).toMatchObject({ id: "s1", complete: true });
      expect(await line(page, SENTENCE).count()).toBe(1);
    });
  });

  describe("when the voice never says that a sentence has ended", () => {
    it("then the page stops it, reports the sentence and speaks the next one", async () => {
      const { page, server: started } = await openCall();
      await page.clock.install();
      await page.evaluate("window.speechStandIn.hold()");
      await agentSays(page, started, "s1", SENTENCE);
      started.agents[0]?.context.port.say("s2", NEXT_SENTENCE);
      await line(page, NEXT_SENTENCE).waitFor();

      await page.clock.fastForward("01:00");

      await pageUntil(page, `window.speechStandIn.speaking() === ${JSON.stringify(NEXT_SENTENCE)}`);
      await until(() => reports(started).length === 1);
      expect(reports(started)[0]).toMatchObject({ id: "s1", complete: true });
      expect(await page.evaluate("window.speechStandIn.state.cancels")).toBe(1);
    });
  });

  describe("when a long sentence is still being spoken after the time a normal voice needs", () => {
    it("then the page lets it go on", async () => {
      const { page, server: started } = await openCall();
      await page.clock.install();
      await page.evaluate("window.speechStandIn.hold()");
      await agentSays(page, started, "s1", LONG);

      await page.clock.fastForward(LONG.length * 100);

      expect(await page.evaluate("window.speechStandIn.speaking()")).toBe(LONG);
      expect(await page.evaluate("window.speechStandIn.state.cancels")).toBe(0);
    });
  });

  describe("when the user interrupts a voice that sends no boundary events", () => {
    it("then the server gets an estimate of whole words since the sentence started, marked as approximate", async () => {
      const { page, server: started } = await openCall();
      await page.clock.install();
      // The page has been open for a while: that time is no part of the sentence.
      await page.clock.fastForward(60_000);
      await page.evaluate("window.speechStandIn.hold()");
      await agentSays(page, started, "s1", LONG);
      // The voice starts a moment after the page asked it to speak.
      await pageUntil(page, "window.speechStandIn.state.started.length === 1");
      // It marks the start of the sentence only, which is no word the user heard.
      await page.evaluate('window.speechStandIn.boundary(0, "sentence")');
      await page.clock.fastForward(2000);

      await page.locator(`#${ids.interrupt}`).click();

      await until(() => started.agents[0]?.interrupts.length === 1);
      const heard = started.agents[0]?.interrupts[0];
      const words = LONG.split(" ");
      const partsInWholeWords = words.slice(1).map((_, at) => words.slice(0, at + 1).join(" "));
      expect(heard?.approximate).toBe(true);
      expect(partsInWholeWords).toContain(heard?.spoken);
      // Two seconds are a small part of a sentence that takes about ten.
      expect(heard?.spoken.length).toBeLessThan(LONG.length / 2);
      await until(() => reports(started).length === 1);
      expect(reports(started)[0]).toEqual({ id: "s1", complete: false, ...heard });
    });
  });

  describe("when the user sends a typed line while the agent speaks", () => {
    it("then speech stops first: the server gets the interrupt and then the line", async () => {
      const { page, server: started } = await openCall();
      await page.evaluate("window.speechStandIn.hold()");
      await agentSays(page, started, "s1", SENTENCE);

      await page.locator(`#${ids.textInput}`).fill("Wait, it's Hanna");
      await page.locator(`#${ids.textInput}`).press("Enter");

      await until(
        () => started.agents[0]?.received.includes("user_text:Wait, it's Hanna") === true,
      );
      const received = started.agents[0]?.received ?? [];
      const interrupted = received.findIndex((entry) => entry.startsWith("interrupt:"));
      expect(interrupted).toBeGreaterThan(-1);
      expect(interrupted).toBeLessThan(received.indexOf("user_text:Wait, it's Hanna"));
      expect(await page.evaluate("window.speechStandIn.speaking()")).toBeNull();
    });
  });

  describe("when the user sends a typed line while the agent is silent", () => {
    it("then the server gets the line and no interrupt", async () => {
      const { page, server: started } = await openCall();

      await page.locator(`#${ids.textInput}`).fill("Anna Kovalenko");
      await page.locator(`#${ids.textInput}`).press("Enter");

      await until(() => started.agents[0]?.received.includes("user_text:Anna Kovalenko") === true);
      expect(started.agents[0]?.interrupts).toEqual([]);
    });
  });

  describe("when the user presses End call while the agent speaks", () => {
    it("then speech is cancelled, and the line in the transcript stays whole", async () => {
      const { page, server: started } = await openCall();
      await page.evaluate("window.speechStandIn.hold()");
      await agentSays(page, started, "s1", SENTENCE);

      await page.locator(`#${ids.endCall}`).click();

      await page.locator(`#${ids.startCall}:enabled`).waitFor();
      expect(await page.evaluate("window.speechStandIn.speaking()")).toBeNull();
      expect(await page.evaluate("window.speechStandIn.state.cancels")).toBe(1);
      expect(await line(page, SENTENCE).count()).toBe(1);
    });
  });

  describe("when the server ends the call while the agent speaks", () => {
    it("then speech is cancelled", async () => {
      const { page, server: started } = await openCall();
      await page.evaluate("window.speechStandIn.hold()");
      await agentSays(page, started, "s1", SENTENCE);

      started.agents[0]?.context.requestEnd("error");

      await page.locator(`#${ids.startCall}:enabled`).waitFor();
      expect(await page.evaluate("window.speechStandIn.speaking()")).toBeNull();
    });

    it("then the goodbye is spoken at once, and the transcript keeps both sentences whole when the call closes over it", async () => {
      const { page, server: started } = await openCall(SPEECH_STAND_IN, {
        agentSaysGoodbye: true,
        goodbyeTimeoutMs: 1500,
      });
      await page.evaluate("window.speechStandIn.hold()");
      await agentSays(page, started, "s1", SENTENCE);

      started.agents[0]?.context.requestEnd("idle");

      await pageUntil(page, 'window.speechStandIn.speaking() === "Goodbye."');
      await page.locator(`#${ids.startCall}:enabled`).waitFor();
      expect(await page.evaluate("window.speechStandIn.speaking()")).toBeNull();
      expect(await line(page, SENTENCE).count()).toBe(1);
      expect(await line(page, "Goodbye.").count()).toBe(1);
    });
  });
});

describe("Given a call in a browser without speech synthesis", () => {
  describe("when the agent says a sentence", () => {
    it("then the transcript shows it and the server learns it counts as spoken", async () => {
      const { page, server: started } = await openCall(NO_SPEECH_SYNTHESIS);
      expect(await page.evaluate('"speechSynthesis" in window')).toBe(false);

      started.agents[0]?.context.port.say("s1", SENTENCE);

      await line(page, SENTENCE).waitFor();
      await until(() => reports(started).length === 1);
      expect(reports(started)[0]).toEqual({
        id: "s1",
        complete: true,
        spoken: SENTENCE,
        approximate: false,
      });
    });
  });

  describe("when the user presses Interrupt", () => {
    it("then the server still receives the interrupt, with nothing heard", async () => {
      const { page, server: started } = await openCall(NO_SPEECH_SYNTHESIS);

      await page.locator(`#${ids.interrupt}`).click();

      await until(() => started.agents[0]?.interrupts.length === 1);
      expect(started.agents[0]?.interrupts).toEqual([{ spoken: "", approximate: false }]);
    });
  });
});
