import type { BrowserContext, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { pageLocators as ids } from "../client/locators.ts";
import { MICROPHONE } from "../client/messages.ts";
import { startTestServer, until, type TestServer } from "../server/testing/harness.ts";
import { buildPageAndBrowser, type BuiltPage } from "./page-harness.ts";
import {
  NO_SPEECH_RECOGNITION,
  NO_SPEECH_SYNTHESIS,
  RECOGNITION_STAND_IN,
  SPEECH_STAND_IN,
} from "./speech-stand-in.ts";

const SENTENCE = "The contact is Anna Kovalenko";
/** The same sentence as the recognizer writes it. */
const ECHO = "the contact is Anna Kovalenko";
const QUESTION = "Shall I create this contact?";
const NEXT_SENTENCE = "I'm opening the record.";
/** The page's class for a user line whose words may still change. */
const HEARING = "hearing";
/** Longer than the echo guard looks back after a sentence. */
const AFTER_THE_TAIL_MS = 1200;
/** For a test that waits for several runs of the recognizer: a busy machine needs the room. */
const SLOW_TEST_MS = 15_000;

/**
 * A recognizer whose every run ends right after its start, by this call of the stand-in. The page
 * ends the runs itself: a command from the test can come too late for a run to count as quick.
 */
function endingAtOnce(ending: string): string {
  return `${RECOGNITION_STAND_IN}
    (() => {
      const { prototype } = window.webkitSpeechRecognition;
      const { start } = prototype;
      prototype.start = function () {
        start.call(this);
        setTimeout(() => window.recognitionStandIn.${ending}, 0);
      };
    })();
  `;
}

let built: BuiltPage;
let server: TestServer | undefined;
let context: BrowserContext | undefined;

/** Opens the page with a voice and this recognizer; `start` presses Start call too. */
async function openPage(
  recognition = RECOGNITION_STAND_IN,
  start = true,
  saysGoodbye = false,
): Promise<{ page: Page; server: TestServer }> {
  const started = await startTestServer({
    publicDir: built.publicDir,
    agentSaysGoodbye: saysGoodbye,
  });
  server = started;
  context = await built.browser.newContext({ viewport: { width: 1440, height: 900 } });
  // The recognizer opens the microphone itself then, as in a browser that gives the page none.
  await context.addInitScript(`${SPEECH_STAND_IN}${recognition}
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new Error());
  `);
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

/** The recognizer returns several interim results, and only those from `changedFrom` on changed. */
async function hearAll(page: Page, parts: string[], changedFrom: number): Promise<void> {
  await page.evaluate(
    `window.recognitionStandIn.hearAll(${JSON.stringify(parts)}, ${String(changedFrom)})`,
  );
}

/** What the server got as the user's words, in order. */
function userTexts(started: TestServer): string[] {
  return (started.agents[0]?.received ?? [])
    .filter((entry) => entry.startsWith("user_text:"))
    .map((entry) => entry.slice("user_text:".length));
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
    });
  });

  describe("when the user keeps speaking", () => {
    it("then the server keeps hearing about it, but not on every result", async () => {
      const { page, server: started } = await openPage();

      // In one go, so that no pause of a busy machine falls between the results.
      await page.evaluate(
        `for (const words of ["create", "create a", "create a contact"]) {
          window.recognitionStandIn.hear(words, false);
        }`,
      );
      // Longer than the page stays quiet about the user's speech. A longer wait changes nothing.
      await new Promise((resolve) => {
        setTimeout(resolve, 600);
      });
      await hear(page, "create a contact called Anna", "interim");

      const got = await received(page, started);
      expect(got.filter((entry) => entry === "activity")).toHaveLength(2);
    });
  });

  describe("when the user says two sentences in one run", () => {
    it("then they are sent as one message, each once: the recognizer repeats the first in its list of results", async () => {
      const { page, server: started } = await openPage();

      await hear(page, "The first name is Anna", "final");
      await hear(page, "The last name is Kovalenko", "final");

      await received(page, started);
      expect(userTexts(started)).toEqual([
        "The first name is Anna The last name is Kovalenko",
        "marker",
      ]);
    });
  });

  describe("when the user goes on after a pause", () => {
    it("then the agent gets the whole of it in one message, and only once they are done", async () => {
      const { page, server: started } = await openPage();

      await hear(page, "Create a contact for Anna Kovalenko", "final");
      await hear(page, "her email", "interim");
      // Longer than the pause that ends a turn: the user is still speaking.
      await new Promise((resolve) => {
        setTimeout(resolve, 1000);
      });
      const whileSpeaking = userTexts(started);
      await hear(page, "her email is anna@example.com and save it", "final");

      await until(() => userTexts(started).length > 0);
      expect(whileSpeaking).toEqual([]);
      const whole = "Create a contact for Anna Kovalenko her email is anna@example.com and save it";
      expect(userTexts(started)).toEqual([whole]);
      expect(await userWords(page)).toEqual([whole]);
    });
  });

  describe("when the user stops in the middle of a thought", () => {
    it("then the page waits longer for the rest", async () => {
      const { page, server: started } = await openPage();

      await hear(page, "Create Anna Kovalenko her email is", "final");
      // Longer than after a finished sentence.
      await new Promise((resolve) => {
        setTimeout(resolve, 1000);
      });
      await hear(page, "anna@example.com", "final");

      await until(() => userTexts(started).length > 0);
      expect(userTexts(started)).toEqual(["Create Anna Kovalenko her email is anna@example.com"]);
    });
  });

  describe("when the recognizer changes only the last of the words it is still hearing", () => {
    it("then the line keeps the earlier words too", async () => {
      const { page } = await openPage();
      await hearAll(page, ["create a", "contact"], 0);

      await hearAll(page, ["create a", "contact called Anna"], 1);

      expect(await userWords(page)).toEqual(["create a contact called Anna"]);
    });
  });

  describe("when the recognizer takes back words that never became final", () => {
    it("then they leave the line, and what is final of it stays", async () => {
      const { page } = await openPage();
      await hear(page, "Create a contact", "final");
      await hear(page, "called", "interim");
      expect(await userWords(page)).toEqual(["Create a contact called"]);

      await hearAll(page, [], 0);

      expect(await userWords(page)).toEqual(["Create a contact"]);
    });
  });

  describe("when the user says more than one message can carry", () => {
    it("then the line shows what the agent received, and that something is missing", async () => {
      const { page, server: started } = await openPage();

      await hear(page, "words ".repeat(300).trim(), "final");

      await until(() => userTexts(started).length === 1);
      const sent = userTexts(started)[0] ?? "";
      expect(sent.length).toBeGreaterThan(900);
      expect(sent.endsWith(" words")).toBe(true);
      expect(await userWords(page)).toEqual([`${sent}…`]);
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

  describe.each([
    { title: "with an error", ending: 'fail("network")' },
    { title: "with no error", ending: "end()" },
  ])("when recognition ends at once again and again, $title", ({ ending }) => {
    it("then the page stops trying, shows the microphone as off and says why", async () => {
      const { page } = await openPage(endingAtOnce(ending));

      await page.locator(`#${ids.microphoneReason}:not(:empty)`).waitFor();

      expect(await microphone(page).getAttribute("aria-pressed")).toBe("false");
      expect(await recognizer(page)).toMatchObject({ starts: 3, running: false });
    });
  });

  describe("when the user presses the Microphone button after the page stopped trying", () => {
    it(
      "then recognition runs again, and one more failure does not end it",
      async () => {
        const { page } = await openPage();
        for (let run = 1; run <= 3; run += 1) {
          await pageUntil(page, `window.recognitionStandIn.state.starts === ${run}`);
          await page.evaluate('window.recognitionStandIn.fail("network")');
        }
        await page.locator(`#${ids.microphoneReason}:not(:empty)`).waitFor();

        await microphone(page).click();
        await pageUntil(page, "window.recognitionStandIn.state.starts === 4");
        await page.evaluate('window.recognitionStandIn.fail("network")');

        await pageUntil(page, "window.recognitionStandIn.state.starts === 5");
        expect((await recognizer(page)).running).toBe(true);
        expect(await microphone(page).getAttribute("aria-pressed")).toBe("true");
      },
      SLOW_TEST_MS,
    );
  });

  describe("when recognition loses its service again and again, each time after a while", () => {
    it(
      "then the page stops trying all the same",
      async () => {
        const { page } = await openPage();

        for (let run = 1; run <= 3; run += 1) {
          await pageUntil(page, `window.recognitionStandIn.state.starts === ${run}`);
          await new Promise((resolve) => {
            setTimeout(resolve, 1100);
          });
          await page.evaluate('window.recognitionStandIn.fail("network")');
        }

        await page.locator(`#${ids.microphoneReason}:not(:empty)`).waitFor();
        expect(await microphone(page).getAttribute("aria-pressed")).toBe("false");
        expect(await recognizer(page)).toMatchObject({ starts: 3, running: false });
      },
      SLOW_TEST_MS,
    );
  });

  describe("when recognition works again between failures", () => {
    it(
      "then the count of failures starts again",
      async () => {
        const { page } = await openPage();
        await page.evaluate('window.recognitionStandIn.fail("network")');
        await pageUntil(page, "window.recognitionStandIn.state.starts === 2");
        // A run that listened for a while and heard nothing.
        await new Promise((resolve) => {
          setTimeout(resolve, 1100);
        });
        await page.evaluate("window.recognitionStandIn.end()");
        await page.evaluate("window.recognitionStandIn.end()");
        await pageUntil(page, "window.recognitionStandIn.state.starts === 4");
        await page.evaluate("window.recognitionStandIn.end()");
        await pageUntil(page, "window.recognitionStandIn.state.starts === 5");
        // A run that heard the user before it failed.
        await hear(page, "Create a contact", "final");
        for (const next of [6, 7, 8]) {
          await page.evaluate('window.recognitionStandIn.fail("network")');
          await pageUntil(page, `window.recognitionStandIn.state.starts === ${next}`);
        }

        expect((await recognizer(page)).running).toBe(true);
        expect(await microphone(page).getAttribute("aria-pressed")).toBe("true");
        // The third in a row that heard nothing: what an earlier run heard counts no more.
        await page.evaluate('window.recognitionStandIn.fail("network")');
        await page.locator(`#${ids.microphoneReason}:not(:empty)`).waitFor();
        expect(await microphone(page).getAttribute("aria-pressed")).toBe("false");
      },
      SLOW_TEST_MS,
    );
  });

  describe.each([
    { title: "finds no microphone", error: "audio-capture" },
    { title: "does not allow its recognition service", error: "service-not-allowed" },
  ])("when the browser $title", ({ error }) => {
    it("then the microphone shows as off with the reason, unfinished words are removed, and recognition is not retried", async () => {
      const { page } = await openPage();
      await hear(page, "create a", "interim");
      expect(await userWords(page)).toEqual(["create a"]);

      await page.evaluate(`window.recognitionStandIn.fail(${JSON.stringify(error)})`);

      await page.locator(`#${ids.microphoneReason}:not(:empty)`).waitFor();
      expect(await userWords(page)).toEqual([]);
      expect(await microphone(page).getAttribute("aria-pressed")).toBe("false");
      await new Promise((resolve) => {
        setTimeout(resolve, 500);
      });
      expect(await recognizer(page)).toMatchObject({ starts: 1, running: false });
    });
  });

  describe("when recognition cannot even start", () => {
    it("then the microphone shows as off with the reason", async () => {
      const { page } = await openPage(
        `${RECOGNITION_STAND_IN} window.webkitSpeechRecognition.prototype.start = () => {
          throw new Error("cannot start");
        };`,
      );

      expect(await microphone(page).getAttribute("aria-pressed")).toBe("false");
      expect(await page.locator(`#${ids.microphoneReason}`).textContent()).not.toBe("");
    });
  });

  describe("when the user turns the microphone off in the middle of a sentence", () => {
    it("then the unfinished words are removed, and turning it on again at once listens in one run", async () => {
      const { page } = await openPage();
      await hear(page, "create a", "interim");

      await page.evaluate(
        `(() => {
          const button = document.getElementById(${JSON.stringify(ids.microphone)});
          button.click();
          button.click();
        })()`,
      );

      expect(await userWords(page)).toEqual([]);
      // Longer than the pause before a retry: the first run's late end must start nothing.
      await new Promise((resolve) => {
        setTimeout(resolve, 500);
      });
      expect(await recognizer(page)).toMatchObject({ starts: 2, running: true });
      expect(await microphone(page).getAttribute("aria-pressed")).toBe("true");
    });
  });

  describe("when the user turns the microphone off right after words a sentence does not end with", () => {
    it("then they are sent without the wait for the rest", async () => {
      const { page, server: started } = await openPage();

      await hear(page, "Her email is", "final");
      await microphone(page).click();
      await vi.waitFor(() => {
        expect(userTexts(started)).toEqual(["Her email is"]);
      }, 1000);
    });
  });

  describe("when the server ends the call and the agent still says goodbye", () => {
    it("then the microphone is released at once, unfinished words are removed, and focus moves to the call's status", async () => {
      const { page, server: started } = await openPage(RECOGNITION_STAND_IN, true, true);
      await page.evaluate("window.speechStandIn.hold()");
      await hear(page, "create a", "interim");
      await microphone(page).focus();

      started.agents[0]?.context.requestEnd("turns");

      await pageUntil(page, "window.speechStandIn.speaking() !== null");
      expect(await recognizer(page)).toMatchObject({ starts: 1, running: false });
      expect(await microphone(page).isDisabled()).toBe(true);
      expect(await userWords(page)).toEqual([]);
      expect(await page.evaluate("document.activeElement.id")).toBe(ids.callStatus);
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

  describe("when the call ends in the middle of a sentence and the user starts the next one", () => {
    it("then the new call listens, and its first words get a line of their own", async () => {
      const { page, server: started } = await openPage();
      await hear(page, "create a", "interim");
      await page.locator(`#${ids.endCall}`).click();
      await until(() => started.crmCalls[0]?.closed === true);

      await page.locator(`#${ids.startCall}`).click();
      await page.locator(`#${ids.interrupt}:enabled`).waitFor();
      await hear(page, "Create a contact", "final");

      await until(
        () => started.agents[1]?.received.includes("user_text:Create a contact") === true,
      );
      expect(await userWords(page)).toEqual(["Create a contact"]);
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

  describe("when the user interrupts and the voice got a word further than reported", () => {
    it("then that word is still taken for the agent's", async () => {
      const { page, server: started } = await openPage();
      const sentence = "I am updating the last name.";
      await agentSpeaks(page, started, "s1", sentence);
      await page.evaluate(`window.speechStandIn.boundary(${sentence.indexOf("last")})`);
      await page.locator(`#${ids.interrupt}`).click();

      await hear(page, "I am updating the last name", "final");

      await received(page, started);
      expect(userTexts(started)).toEqual(["marker"]);
    });
  });

  describe("when the first interim word is one the sentence does not hold", () => {
    it("then the agent keeps speaking: it can be its own voice, misheard", async () => {
      const { page, server: started } = await openPage();
      await agentSpeaks(page, started, "s1", SENTENCE);

      await hear(page, "a", "interim");
      await hear(page, "a contact", "interim");
      await hear(page, "the contact is Anna", "interim");

      expect(await page.evaluate("window.speechStandIn.speaking()")).toBe(SENTENCE);
      expect(started.agents[0]?.interrupts).toEqual([]);
      expect(await userWords(page)).toEqual([]);
    });
  });

  describe("when its sentence and the user's answer come back as one result", () => {
    it("then the server gets the answer without the agent's words", async () => {
      const { page, server: started } = await openPage();
      await agentSpeaks(page, started, "s1", SENTENCE);

      await hear(page, "the contact is Anna Kovalenko no Hanna", "final");

      await until(() => userTexts(started).length === 1);
      expect(userTexts(started)).toEqual(["no Hanna"]);
      expect(await userWords(page)).toEqual(["no Hanna"]);
    });
  });

  describe("when its echo becomes final long after the sentence ended", () => {
    it("then nothing is sent: the words were first heard while it spoke", async () => {
      const { page, server: started } = await openPage();
      await agentSpeaks(page, started, "s1", SENTENCE);
      await hear(page, "the contact", "interim");
      await page.evaluate("window.speechStandIn.finish()");
      await until(() => started.agents[0]?.received.includes("speech_done:s1:true") === true);
      await new Promise((resolve) => {
        setTimeout(resolve, AFTER_THE_TAIL_MS);
      });

      await hear(page, "the contact is Anna Kovalenko", "final");

      await received(page, started);
      expect(userTexts(started)).toEqual(["marker"]);
    });
  });

  describe("when the user's words arrive only as a final result", () => {
    it("then speech stops, and the server gets one interrupt before the words", async () => {
      const { page, server: started } = await openPage();
      const said = "No, it's Hanna";
      await agentSpeaks(page, started, "s1", SENTENCE);
      await page.evaluate(`window.speechStandIn.boundary(${SENTENCE.indexOf("Anna")})`);

      await hear(page, said, "final");

      await until(() => userTexts(started).length === 1);
      // Before the marker: typing interrupts the agent too.
      expect(await page.evaluate("window.speechStandIn.speaking()")).toBeNull();
      const got = await received(page, started);
      const other = (entry: string) => !entry.startsWith("speech_done:") && entry !== "activity";
      expect(got.filter(other)).toEqual(["interrupt:The contact is", `user_text:${said}`]);
    });
  });

  describe.each([
    { title: "the agent's own sentence as interim words", words: ECHO, kind: "interim" },
    { title: "the agent's own sentence as final words", words: ECHO, kind: "final" },
    { title: "an empty final result", words: " ", kind: "final" },
  ] as const)("when the recognizer returns $title", ({ words, kind }) => {
    it("then no interrupt is sent, nothing is added to the transcript, and the agent keeps speaking", async () => {
      const { page, server: started } = await openPage();
      await agentSpeaks(page, started, "s1", SENTENCE);

      await hear(page, words, kind);

      expect(await page.evaluate("window.speechStandIn.speaking()")).toBe(SENTENCE);
      await page.evaluate("window.speechStandIn.finish()");
      await until(() => started.agents[0]?.received.includes("speech_done:s1:true") === true);
      await new Promise((resolve) => {
        setTimeout(resolve, AFTER_THE_TAIL_MS);
      });
      expect(await received(page, started)).toEqual(["speech_done:s1:true"]);
      expect(await userWords(page)).toEqual(["marker"]);
    });
  });
});

describe("Given a sentence the user has just cut off with the Interrupt button", () => {
  describe("when the recognizer returns its spoken part a moment later", () => {
    it("then it is taken for the agent's echo: nothing is sent", async () => {
      const { page, server: started } = await openPage();
      await agentSpeaks(page, started, "s1", SENTENCE);
      // A sentence that waits is dropped unheard: it must not hide the one that was cut off.
      started.agents[0]?.context.port.say("s2", NEXT_SENTENCE);
      await page.locator(`#${ids.transcript} li`).filter({ hasText: NEXT_SENTENCE }).waitFor();
      await page.evaluate(`window.speechStandIn.boundary(${SENTENCE.indexOf("Anna")})`);
      await page.locator(`#${ids.interrupt}`).click();

      await hear(page, "the contact is", "final");

      await received(page, started);
      expect(userTexts(started)).toEqual(["marker"]);
    });
  });
});

describe("Given a call in which the agent has just asked a question", () => {
  describe("when the recognizer returns the whole question a moment later", () => {
    it("then it is taken for the agent's echo: nothing is sent", async () => {
      const { page, server: started } = await openPage();
      await agentSaid(started, "s1", QUESTION);

      await hear(page, "shall I create this contact", "final");

      await new Promise((resolve) => {
        setTimeout(resolve, AFTER_THE_TAIL_MS);
      });
      expect(await received(page, started)).toEqual(["speech_done:s1:true"]);
    });
  });

  describe("when the recognizer returns the sentence before the question together with it", () => {
    it("then it is taken for the agent's echo: nothing is sent", async () => {
      const { page, server: started } = await openPage();
      await agentSaid(started, "s1", SENTENCE);
      await agentSaid(started, "s2", QUESTION);

      await hear(page, "the contact is Anna Kovalenko shall I create this contact", "final");

      await received(page, started);
      expect(userTexts(started)).toEqual(["marker"]);
    });
  });

  describe.each(["interim", "final"] as const)(
    "when words that passed the guard turn out to be the question as %s words",
    (kind) => {
      it("then their line is removed and nothing is sent", async () => {
        const { page, server: started } = await openPage();
        await agentSaid(started, "s1", QUESTION);
        await hear(page, "should we create this contact", "interim");
        expect(await userWords(page)).toEqual(["should we create this contact"]);

        await hear(page, "shall I create this contact", kind);

        expect(await userWords(page)).toEqual([]);
        await received(page, started);
        expect(userTexts(started)).toEqual(["marker"]);
      });
    },
  );

  describe("when the user answers at once with the question's last words", () => {
    it("then the answer reaches the server", async () => {
      const { page, server: started } = await openPage();
      await agentSaid(started, "s1", QUESTION);

      await hear(page, "create this contact", "final");

      await until(
        () => started.agents[0]?.received.includes("user_text:create this contact") === true,
      );
      expect(await userWords(page)).toEqual(["create this contact"]);
    });
  });

  describe("when the user turned the microphone off and on in the middle of a word before it", () => {
    it("then the question repeated later still reaches the server", async () => {
      const { page, server: started } = await openPage();
      await hear(page, "create", "interim");
      await microphone(page).click();
      await microphone(page).click();
      await agentSpeaks(page, started, "s1", QUESTION);
      await page.evaluate("window.speechStandIn.finish()");
      await until(() => started.agents[0]?.received.includes("speech_done:s1:true") === true);
      await new Promise((resolve) => {
        setTimeout(resolve, AFTER_THE_TAIL_MS);
      });

      await hear(page, QUESTION, "final");

      await received(page, started);
      expect(userTexts(started)).toEqual([QUESTION, "marker"]);
    });
  });

  describe("when the user repeats the question more than a second later", () => {
    it("then it reaches the server: the guard no longer looks back", async () => {
      const { page, server: started } = await openPage();
      await agentSaid(started, "s1", QUESTION);
      await new Promise((resolve) => {
        setTimeout(resolve, AFTER_THE_TAIL_MS);
      });

      await hear(page, "shall I create this contact", "final");

      await until(
        () =>
          started.agents[0]?.received.includes("user_text:shall I create this contact") === true,
      );
    });
  });
});

describe("Given a call in which the browser cannot voice the agent's question", () => {
  const answer = "shall I create this contact";
  /** What the server got for a question that was only shown, and then for the answer to it. */
  const questionThenAnswer = ["speech_done:s1:true", `user_text:${answer}`];

  describe("when the voice fails before it starts and the user answers with the question's words", () => {
    it("then the question still counts as spoken for the server, and the answer reaches it", async () => {
      const { page, server: started } = await openPage();
      await page.evaluate('window.speechStandIn.loseVoice("fails")');
      await agentSaid(started, "s1", QUESTION);
      expect(started.agents[0]?.speechReports).toEqual([
        { id: "s1", complete: true, spoken: QUESTION, approximate: false },
      ]);

      await hear(page, answer, "final");

      expect(await received(page, started)).toEqual(questionThenAnswer);
    });
  });

  describe("when the voice never starts, the page gives up on it, and the user answers with the question's words", () => {
    it("then the answer reaches the server", async () => {
      const { page, server: started } = await openPage();
      await page.clock.install();
      await page.evaluate('window.speechStandIn.loseVoice("hangs")');
      started.agents[0]?.context.port.say("s1", QUESTION);
      await pageUntil(page, "window.speechStandIn.speaking() !== null");
      // Longer than the page waits for a sentence of this length.
      await page.clock.fastForward(20_000);
      await until(() => started.agents[0]?.received.includes("speech_done:s1:true") === true);

      await hear(page, answer, "final");

      expect(await received(page, started)).toEqual(questionThenAnswer);
    });
  });

  describe("when the voice fails in the middle of the question and the recognizer returns the question", () => {
    it("then it is taken for the agent's echo: nothing is sent", async () => {
      const { page, server: started } = await openPage();
      await agentSpeaks(page, started, "s1", QUESTION);
      await page.evaluate("window.speechStandIn.fail()");
      await until(() => started.agents[0]?.received.includes("speech_done:s1:true") === true);

      await hear(page, answer, "final");

      expect(await received(page, started)).toEqual(["speech_done:s1:true"]);
    });
  });

  describe("when the voice starts and then never ends, and the page gives up on it", () => {
    it("then the late echo of the question is dropped", async () => {
      const { page, server: started } = await openPage();
      await page.clock.install();
      await agentSpeaks(page, started, "s1", QUESTION);
      await page.clock.fastForward(20_000);
      await until(() => started.agents[0]?.received.includes("speech_done:s1:true") === true);

      await hear(page, answer, "final");

      expect(await received(page, started)).toEqual(["speech_done:s1:true"]);
    });
  });

  describe("when the voice fails for the question after a read-back", () => {
    it("then a piece of the read-back is still taken for its echo", async () => {
      const { page, server: started } = await openPage();
      const readBack = "Here is what the form holds. First name: Anna. Last name: Kovalenko.";
      await agentSpeaks(page, started, "s1", readBack);
      started.agents[0]?.context.port.say("s2", QUESTION);
      await page.locator(`#${ids.transcript} li`).filter({ hasText: QUESTION }).waitFor();
      await page.evaluate('window.speechStandIn.loseVoice("fails")');
      await page.evaluate("window.speechStandIn.finish()");
      await until(() => started.agents[0]?.received.includes("speech_done:s2:true") === true);

      await hear(page, "first name Anna last name Kovalenko", "final");

      expect(await received(page, started)).toEqual(["speech_done:s1:true", "speech_done:s2:true"]);
    });
  });

  describe("when the voice fails for a question that waited behind a spoken sentence", () => {
    it("then the late echo of the spoken sentence is still dropped, and the answer still passes", async () => {
      const { page, server: started } = await openPage();
      // Too short to be known as an echo by a piece of it: only as the last sentence spoken.
      const spoken = "One moment please.";
      await agentSpeaks(page, started, "s1", spoken);
      started.agents[0]?.context.port.say("s2", QUESTION);
      await page.locator(`#${ids.transcript} li`).filter({ hasText: QUESTION }).waitFor();
      await page.evaluate('window.speechStandIn.loseVoice("fails")');
      await page.evaluate("window.speechStandIn.finish()");
      await until(() => started.agents[0]?.received.includes("speech_done:s2:true") === true);

      await hear(page, "one moment please", "final");
      await hear(page, answer, "final");

      expect(await received(page, started)).toEqual([
        "speech_done:s1:true",
        "speech_done:s2:true",
        `user_text:${answer}`,
      ]);
    });
  });
});

describe("Given a record that was opened after a save", () => {
  describe("when the user agrees and goes on", () => {
    it("then the agent is not told to wait, because there is no form to save", async () => {
      const { page, server: started } = await openPage();
      started.agents[0]?.context.port.action("Saved the contact");
      started.agents[0]?.context.port.action("Opened the record");
      await page.getByText("Opened the record").waitFor();
      await hear(page, "yes", "final");
      await until(() => started.agents[0]?.received.includes("user_text:yes") === true);

      await hear(page, "Wait, it's Hanna", "final");
      await until(
        () => started.agents[0]?.received.includes("user_text:Wait, it's Hanna") === true,
      );

      expect(await received(page, started)).not.toContain("interrupt:");
    });
  });
});

describe("Given a call in which the agent works on a permission to save, in silence", () => {
  describe("when the user says a correction", () => {
    it("then the agent is told to wait at the first words, once, and gets the words when the user is done", async () => {
      const { page, server: started } = await openPage();
      started.agents[0]?.context.port.action("Filled the first name");
      await page.getByText("Filled the first name").waitFor();
      await hear(page, "yes", "final");
      await until(() => started.agents[0]?.received.includes("user_text:yes") === true);

      await hear(page, "wait it's", "interim");
      await until(() => started.agents[0]?.received.includes("interrupt:") === true);
      expect(userTexts(started)).toEqual(["yes"]);
      await hear(page, "Wait, it's Hanna", "final");

      await until(
        () => started.agents[0]?.received.includes("user_text:Wait, it's Hanna") === true,
      );
      const got = await received(page, started);
      expect(got.filter((entry) => entry.startsWith("interrupt:"))).toEqual(["interrupt:"]);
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

      expect(await page.locator(`#${ids.microphoneReason}`).textContent()).toBe(MICROPHONE.blocked);
      expect(await microphone(page).getAttribute("aria-pressed")).toBe("false");
      await new Promise((resolve) => {
        setTimeout(resolve, 500);
      });
      expect((await recognizer(page)).starts).toBe(1);
      expect(await received(page, started)).toEqual([]);
    });
  });

  describe("when the user then allows the microphone and presses the Microphone button", () => {
    it("then recognition runs, the microphone shows as on and the reason is gone", async () => {
      const { page } = await openPage(`${RECOGNITION_STAND_IN} window.recognitionStandIn.block();`);
      await page.locator(`#${ids.microphoneReason}:not(:empty)`).waitFor();
      await page.evaluate("window.recognitionStandIn.state.blocked = false");
      expect(await microphone(page).isEnabled()).toBe(true);

      await microphone(page).click();

      expect(await recognizer(page)).toMatchObject({ starts: 2, running: true });
      expect(await microphone(page).getAttribute("aria-pressed")).toBe("true");
      expect(await page.locator(`#${ids.microphoneReason}`).textContent()).toBe("");
    });
  });
});

describe("Given a browser with speech recognition and no speech output", () => {
  describe("when the user answers with the words of the question shown", () => {
    it("then the answer reaches the server: a shown sentence has no echo", async () => {
      const { page, server: started } = await openPage(RECOGNITION_STAND_IN + NO_SPEECH_SYNTHESIS);
      await agentSaid(started, "s1", QUESTION);

      await hear(page, "shall I create this contact", "final");

      await until(() => userTexts(started).includes("shall I create this contact"));
    });
  });
});

describe("Given a browser without speech recognition", () => {
  describe("when no call has started", () => {
    it("then the reason already stands beside the microphone", async () => {
      const { page } = await openPage(NO_SPEECH_RECOGNITION, false);

      expect(await page.locator(`#${ids.microphoneReason}`).textContent()).not.toBe("");
    });
  });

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
