import type { BrowserContext, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { pageLocators as ids } from "../client/locators.ts";
import { startTestServer, until, type TestServer } from "../server/testing/harness.ts";
import { buildPageAndBrowser, type BuiltPage } from "./page-harness.ts";
import { NO_SPEECH_RECOGNITION, RECOGNITION_STAND_IN, SPEECH_STAND_IN } from "./speech-stand-in.ts";

const SENTENCE = "The contact is Anna Kovalenko";
const QUESTION = "Shall I save it?";
const NEXT_SENTENCE = "I'm opening the record.";
/** The page's class for a user line whose words may still change. */
const HEARING = "hearing";
/** Longer than the echo guard looks back after a sentence. */
const AFTER_THE_TAIL_MS = 1200;

let built: BuiltPage;
let server: TestServer | undefined;
let context: BrowserContext | undefined;

/** Opens the page with a voice and this recognizer; `start` presses Start call too. */
async function openPage(
  recognition = RECOGNITION_STAND_IN,
  start = true,
): Promise<{ page: Page; server: TestServer }> {
  const started = await startTestServer({ publicDir: built.publicDir });
  server = started;
  context = await built.browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(SPEECH_STAND_IN + recognition);
  const page = await context.newPage();
  await page.goto(`${started.address}/`);
  if (start) {
    await page.locator(`#${ids.startCall}`).click();
    await until(() => started.agents[0]?.started === true);
    await page.locator(`#${ids.interrupt}:enabled`).waitFor();
  }
  return { page, server: started };
}

/** Polls an expression in the page until it is true: the page's policy forbids `eval`. */
async function pageUntil(page: Page, expression: string): Promise<void> {
  while ((await page.evaluate(expression)) !== true) {
    await new Promise((resolve) => {
      setTimeout(resolve, 10);
    });
  }
}

/** The recognizer returns these words, as words that may still change or as final. */
async function hear(page: Page, text: string, kind: "interim" | "final"): Promise<void> {
  await page.evaluate(
    `window.recognitionStandIn.hear(${JSON.stringify(text)}, ${String(kind === "final")})`,
  );
}

/** The agent says a sentence that lasts until the test ends it; resolves once it is being spoken. */
async function agentSpeaks(page: Page, started: TestServer, id: string, text: string) {
  await page.evaluate("window.speechStandIn.hold()");
  started.agents[0]?.context.port.say(id, text);
  await pageUntil(page, `window.speechStandIn.speaking() === ${JSON.stringify(text)}`);
}

/** The agent says a sentence to its end; resolves once the server has the report. */
async function agentSaid(started: TestServer, id: string, text: string): Promise<void> {
  started.agents[0]?.context.port.say(id, text);
  await until(() => started.agents[0]?.received.includes(`speech_done:${id}:true`) === true);
}

/** Lets the page handle what it was given, then proves the server got nothing more by a marker. */
async function received(page: Page, started: TestServer): Promise<string[]> {
  await page.locator(`#${ids.textInput}`).fill("marker");
  await page.locator(`#${ids.textInput}`).press("Enter");
  await until(() => started.agents[0]?.received.includes("user_text:marker") === true);
  return (started.agents[0]?.received ?? []).filter((entry) => entry !== "user_text:marker");
}

function userLines(page: Page) {
  return page.locator(`#${ids.transcript} li.user`);
}

/** What the user's lines say, without the speaker's name that screen readers hear first. */
function userWords(page: Page): Promise<string[]> {
  return userLines(page).locator("span:last-child").allTextContents();
}

function microphone(page: Page) {
  return page.locator(`#${ids.microphone}`);
}

async function recognizer(page: Page): Promise<{ starts: number; running: boolean }> {
  return JSON.parse(await page.evaluate("JSON.stringify(window.recognitionStandIn.state)")) as {
    starts: number;
    running: boolean;
  };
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

describe("Given the page in a browser with speech recognition", () => {
  describe("when no call has started", () => {
    it("then the microphone is off and nothing listens", async () => {
      const { page } = await openPage(RECOGNITION_STAND_IN, false);

      expect(await microphone(page).isDisabled()).toBe(true);
      expect((await recognizer(page)).starts).toBe(0);
    });
  });

  describe("when the call starts", () => {
    it("then recognition runs in English with interim results, and the microphone shows as on", async () => {
      const { page } = await openPage();

      expect(await page.evaluate("JSON.stringify(window.recognitionStandIn.state.settings)")).toBe(
        JSON.stringify({ continuous: true, interimResults: true, lang: "en-US" }),
      );
      expect(await microphone(page).getAttribute("aria-pressed")).toBe("true");
      expect(await microphone(page).isEnabled()).toBe(true);
    });
  });
});

describe("Given a call with the microphone on", () => {
  describe("when the user says a sentence", () => {
    it("then the words show while they are recognized, and the final text is one line and one message", async () => {
      const { page, server: started } = await openPage();
      const said = "Create a contact called Anna Kovalenko";

      await hear(page, "create a contact", "interim");
      await userLines(page).filter({ hasText: "create a contact" }).waitFor();
      expect(await userLines(page).first().getAttribute("class")).toContain(HEARING);
      await hear(page, said, "final");

      await until(() => started.agents[0]?.received.includes(`user_text:${said}`) === true);
      expect(await userWords(page)).toEqual([said]);
      expect(await userLines(page).first().getAttribute("class")).not.toContain(HEARING);
      const got = await received(page, started);
      expect(got.filter((entry) => entry.startsWith("user_text:"))).toEqual([`user_text:${said}`]);
      expect(got).toContain("activity");
      expect(got.some((entry) => entry.startsWith("interrupt:"))).toBe(false);
    });
  });

  describe("when the browser ends recognition after a silence", () => {
    it("then the page starts it again and the microphone still shows as on", async () => {
      const { page } = await openPage();
      await new Promise((resolve) => {
        setTimeout(resolve, 1100);
      });

      await page.evaluate("window.recognitionStandIn.end()");

      await pageUntil(page, "window.recognitionStandIn.state.starts === 2");
      expect((await recognizer(page)).running).toBe(true);
      expect(await microphone(page).getAttribute("aria-pressed")).toBe("true");
    });
  });

  describe("when recognition ends with words that never became final", () => {
    it("then the words are taken back from the transcript", async () => {
      const { page } = await openPage();
      await hear(page, "create a", "interim");
      await userLines(page).first().waitFor();

      await page.evaluate("window.recognitionStandIn.end()");

      await userLines(page).first().waitFor({ state: "detached" });
    });
  });

  describe("when recognition fails at once again and again", () => {
    it("then the page stops trying, shows the microphone as off and says why", async () => {
      const { page } = await openPage();

      for (let run = 1; run <= 3; run += 1) {
        await pageUntil(page, `window.recognitionStandIn.state.starts === ${run}`);
        await page.evaluate('window.recognitionStandIn.fail("network")');
      }

      await page.locator(`#${ids.microphoneReason}:not(:empty)`).waitFor();
      expect(await microphone(page).getAttribute("aria-pressed")).toBe("false");
      expect(await recognizer(page)).toMatchObject({ starts: 3, running: false });
    });
  });

  describe("when the user presses the Microphone button", () => {
    it("then recognition stops with a visible note, and a second press starts it again", async () => {
      const { page } = await openPage();

      await microphone(page).click();

      await pageUntil(page, "window.recognitionStandIn.state.running === false");
      expect(await microphone(page).getAttribute("aria-pressed")).toBe("false");
      expect(await page.locator(`#${ids.microphoneReason}`).textContent()).not.toBe("");
      await microphone(page).click();
      await pageUntil(page, "window.recognitionStandIn.state.running === true");
      expect(await microphone(page).getAttribute("aria-pressed")).toBe("true");
      expect(await page.locator(`#${ids.microphoneReason}`).textContent()).toBe("");
    });
  });

  describe("when the user presses Shift+Tab in the text input", () => {
    it("then focus reaches the microphone", async () => {
      const { page } = await openPage();
      await page.locator(`#${ids.textInput}`).focus();

      await page.keyboard.press("Shift+Tab");

      expect(await page.evaluate("document.activeElement.id")).toBe(ids.microphone);
    });
  });

  describe.each([
    {
      title: "the user presses End call",
      end: (page: Page) => page.locator(`#${ids.endCall}`).click(),
    },
    {
      title: "the server ends the call",
      end: async () => {
        server?.agents[0]?.context.requestEnd("error");
      },
    },
  ])("when $title", ({ end }) => {
    it("then recognition stops, is not started again, and the microphone is off", async () => {
      const { page } = await openPage();

      await end(page);

      await page.locator(`#${ids.startCall}:enabled`).waitFor();
      await pageUntil(page, "window.recognitionStandIn.state.running === false");
      await new Promise((resolve) => {
        setTimeout(resolve, 400);
      });
      expect(await recognizer(page)).toMatchObject({ starts: 1, running: false });
      expect(await microphone(page).isDisabled()).toBe(true);
    });
  });
});

describe("Given a call in which the agent is speaking", () => {
  describe("when the user talks over it with words of their own", () => {
    it("then speech stops at once, waiting sentences are dropped, and the server learns what was heard, then the words", async () => {
      const { page, server: started } = await openPage();
      await agentSpeaks(page, started, "s1", SENTENCE);
      started.agents[0]?.context.port.say("s2", NEXT_SENTENCE);
      await page.locator(`#${ids.transcript} li`).filter({ hasText: NEXT_SENTENCE }).waitFor();
      await page.evaluate(`window.speechStandIn.boundary(${SENTENCE.indexOf("Anna")})`);

      await hear(page, "no Hanna", "interim");

      await until(() => started.agents[0]?.interrupts.length === 1);
      expect(started.agents[0]?.interrupts[0]).toEqual({
        spoken: "The contact is",
        approximate: false,
      });
      expect(await page.evaluate("window.speechStandIn.speaking()")).toBeNull();
      expect(started.agents[0]?.speechReports.map((report) => report.complete)).toEqual([
        false,
        false,
      ]);
      await hear(page, "no, Hanna Kovalenko", "final");
      const got = await received(page, started);
      expect(got.filter((entry) => entry.startsWith("interrupt:"))).toHaveLength(1);
      expect(got.indexOf("interrupt:The contact is")).toBeLessThan(got.indexOf("activity"));
      expect(got.at(-1)).toBe("user_text:no, Hanna Kovalenko");
    });
  });

  describe.each(["interim", "final"] as const)(
    "when the recognizer returns the agent's own sentence as %s words",
    (kind) => {
      it("then no interrupt is sent, nothing is added to the transcript, and the agent keeps speaking", async () => {
        const { page, server: started } = await openPage();
        await agentSpeaks(page, started, "s1", SENTENCE);

        await hear(page, "the contact is Anna Kovalenko", kind);

        expect(await page.evaluate("window.speechStandIn.speaking()")).toBe(SENTENCE);
        await page.evaluate("window.speechStandIn.finish()");
        await until(() => started.agents[0]?.received.includes("speech_done:s1:true") === true);
        await new Promise((resolve) => {
          setTimeout(resolve, AFTER_THE_TAIL_MS);
        });
        expect(await received(page, started)).toEqual(["speech_done:s1:true"]);
        expect(await userWords(page)).toEqual(["marker"]);
      });
    },
  );
});

describe("Given a call in which the agent has just asked a question", () => {
  describe("when the recognizer returns the whole question a moment later", () => {
    it("then it is taken for the agent's echo: nothing is sent", async () => {
      const { page, server: started } = await openPage();
      await agentSaid(started, "s1", QUESTION);

      await hear(page, "shall I save it", "final");

      await new Promise((resolve) => {
        setTimeout(resolve, AFTER_THE_TAIL_MS);
      });
      expect(await received(page, started)).toEqual(["speech_done:s1:true"]);
    });
  });

  describe("when the user answers at once with the question's last words", () => {
    it("then the answer reaches the server", async () => {
      const { page, server: started } = await openPage();
      await agentSaid(started, "s1", QUESTION);

      await hear(page, "save it", "final");

      await until(() => started.agents[0]?.received.includes("user_text:save it") === true);
      expect(await userWords(page)).toEqual(["save it"]);
    });
  });

  describe("when the user repeats the question more than a second later", () => {
    it("then it reaches the server: the guard no longer looks back", async () => {
      const { page, server: started } = await openPage();
      await agentSaid(started, "s1", QUESTION);
      await new Promise((resolve) => {
        setTimeout(resolve, AFTER_THE_TAIL_MS);
      });

      await hear(page, "shall I save it", "final");

      await until(() => started.agents[0]?.received.includes("user_text:shall I save it") === true);
    });
  });
});

describe("Given a call in which the agent works in silence", () => {
  describe("when the user says a correction", () => {
    it("then the server receives it as the user's words, with no interrupt before it", async () => {
      const { page, server: started } = await openPage();

      await hear(page, "Wait, it's Hanna", "final");

      await until(
        () => started.agents[0]?.received.includes("user_text:Wait, it's Hanna") === true,
      );
      const got = await received(page, started);
      expect(got.some((entry) => entry.startsWith("interrupt:"))).toBe(false);
    });
  });
});

describe("Given a browser in which the user refuses the microphone", () => {
  describe("when the call starts", () => {
    it("then the microphone shows as off with the reason, recognition is not retried, and typing works", async () => {
      const { page, server: started } = await openPage(
        `${RECOGNITION_STAND_IN} window.recognitionStandIn.block();`,
      );

      await page.locator(`#${ids.microphoneReason}:not(:empty)`).waitFor();

      expect(await microphone(page).getAttribute("aria-pressed")).toBe("false");
      await new Promise((resolve) => {
        setTimeout(resolve, 500);
      });
      expect((await recognizer(page)).starts).toBe(1);
      expect(await received(page, started)).toEqual([]);
    });
  });
});

describe("Given a browser without speech recognition", () => {
  describe("when the call starts", () => {
    it("then the microphone is disabled with a visible reason, and the text input works", async () => {
      const { page, server: started } = await openPage(NO_SPEECH_RECOGNITION);

      expect(await microphone(page).isDisabled()).toBe(true);
      expect(await page.locator(`#${ids.microphoneReason}`).isVisible()).toBe(true);
      expect(await page.locator(`#${ids.microphoneReason}`).textContent()).not.toBe("");
      await page.locator(`#${ids.textInput}`).fill("Create a contact");
      await page.locator(`#${ids.textInput}`).press("Enter");
      await until(
        () => started.agents[0]?.received.includes("user_text:Create a contact") === true,
      );
    });
  });
});
