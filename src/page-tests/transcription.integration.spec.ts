import type { BrowserContext, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { pageLocators as ids } from "../client/locators.ts";
import { hold, startTestServer, until, type TestServer } from "../server/testing/harness.ts";
import type { Transcribe } from "../server/transcriber.ts";
import { buildPageAndBrowser, type BuiltPage } from "./page-harness.ts";
import { RECOGNITION_STAND_IN, SPEECH_STAND_IN } from "./speech-stand-in.ts";

const GEMINI_KEY = "AIza-visitor-key-for-this-test-only";
/** What the browser makes of the words, and what the model does. */
const MISHEARD = "create a contact under Teslanco";
const RECORDED = "Create a contact, Anna Testenko.";
/** Longer than the pause between two beeps of the test browser's microphone. */
const SOME_AUDIO_MS = 1300;
/** Longer than one piece of a recording. */
const WORDS_LAST_MS = 300;
const BYTES_PER_MS = 32;
/** A beep of the test browser's microphone is far louder than this, and silence far quieter. */
const LOUD = 1000;

let built: BuiltPage;
let server: TestServer | undefined;
let context: BrowserContext | undefined;

interface Asked {
  key: string;
  bytes: number;
  loudest: number;
}

/** A call, on a Gemini key unless told otherwise, with a microphone that beeps. */
async function callWith(
  transcribe: Transcribe,
  { microphone = true, phone = false, geminiKey = true } = {},
): Promise<{ page: Page; asked: Asked[]; texts: () => string[] }> {
  const asked: Asked[] = [];
  const started = await startTestServer({
    publicDir: built.publicDir,
    transcribe: (key, pcm, signal) => {
      let loudest = 0;
      for (let at = 0; at + 1 < pcm.length; at += 2) {
        loudest = Math.max(loudest, Math.abs(pcm.readInt16LE(at)));
      }
      asked.push({ key, bytes: pcm.length, loudest });
      return transcribe(key, pcm, signal);
    },
  });
  server = started;
  context = await built.browser.newContext({ permissions: microphone ? ["microphone"] : [] });
  await context.addInitScript(`${SPEECH_STAND_IN}${RECOGNITION_STAND_IN}
    window.microphoneDelayMs = 0;
    window.microphoneTracks = [];
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (options) => {
      window.microphoneAskedAt = performance.now();
      await new Promise((resolve) => { setTimeout(resolve, window.microphoneDelayMs); });
      const stream = await open(options);
      window.microphoneTracks.push(...stream.getTracks());
      return stream;
    };
    Object.defineProperty(navigator, "userAgentData", { value: { mobile: ${String(phone)} } });
    ${microphone ? "" : "navigator.mediaDevices.getUserMedia = () => Promise.reject(new Error());"}
  `);
  const page = await context.newPage();
  await page.goto(`${started.address}/`);
  if (geminiKey) {
    await page.locator(`#${ids.ownKeyToggle}`).click();
    await page.locator(`#${ids.providerGemini}`).check();
    await page.locator(`#${ids.key}`).fill(GEMINI_KEY);
  }
  await page.locator(`#${ids.startCall}`).click();
  await page.locator(`#${ids.interrupt}:enabled`).waitFor();
  await new Promise((resolve) => {
    setTimeout(resolve, SOME_AUDIO_MS);
  });
  const texts = () =>
    (started.agents[0]?.received ?? [])
      .filter((entry) => entry.startsWith("user_text:"))
      .map((entry) => entry.slice("user_text:".length));
  return { page, asked, texts };
}

async function hear(page: Page, text: string, kind: "interim" | "final" = "final"): Promise<void> {
  await page.evaluate(
    `window.recognitionStandIn.hear(${JSON.stringify(text)}, ${String(kind === "final")})`,
  );
}

/** The words come first while they can still change, and take a moment to say. */
async function say(page: Page, text: string): Promise<void> {
  await hear(page, text, "interim");
  await new Promise((resolve) => {
    setTimeout(resolve, WORDS_LAST_MS);
  });
  await hear(page, text);
}

/** Playwright's own wait needs `eval`, which the page's security policy forbids. */
async function pageUntil(page: Page, expression: string): Promise<void> {
  while ((await page.evaluate(expression)) !== true) {
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
  }
}

/** The agent says a sentence that lasts until something stops it. */
async function agentSpeaking(page: Page): Promise<void> {
  await page.evaluate("window.speechStandIn.hold()");
  server?.agents[0]?.context.port.say(`s${String(Math.random())}`, "I'm opening the form.");
  await pageUntil(page, "window.speechStandIn.speaking() !== null");
}

async function untilTracks(page: Page, live: number): Promise<void> {
  await pageUntil(
    page,

    `window.microphoneTracks.filter((track) => track.readyState === "live").length === ${String(live)}`,
  );
}

function userLines(page: Page): Promise<string[]> {
  return page.locator(`#${ids.transcript} li.user span:last-child`).allTextContents();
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

describe("Given a call on a Gemini key in a desktop browser", () => {
  describe("when the browser mishears what the user says", () => {
    it("then the agent gets the text of the recording, and the transcript shows it", async () => {
      const { page, asked, texts } = await callWith(async () => RECORDED);

      await say(page, MISHEARD);

      await until(() => texts().length === 1);
      expect(texts()).toEqual([RECORDED]);
      expect(await userLines(page)).toEqual([RECORDED]);
      expect(asked).toHaveLength(1);
      expect(asked[0]?.key).toBe(GEMINI_KEY);
      expect(asked[0]?.bytes).toBeGreaterThan((SOME_AUDIO_MS / 2) * BYTES_PER_MS);
      // About as much audio as time has passed: at 44.1 or 48 kHz it would be almost three times that.
      const openMs = await page.evaluate<number>("performance.now() - window.microphoneAskedAt");
      expect(asked[0]?.bytes).toBeLessThan(1.5 * openMs * BYTES_PER_MS);
      expect(asked[0]?.loudest).toBeGreaterThan(LOUD);
    });
  });

  describe("when the recording cannot be written down", () => {
    it("then the agent gets what the browser heard", async () => {
      const { page, texts } = await callWith(async () => {
        throw new Error("no");
      });

      await say(page, MISHEARD);

      await until(() => texts().length === 1);
      expect(texts()).toEqual([MISHEARD]);
    });
  });

  describe("when the user says yes while a correction is still being written down", () => {
    it("then the yes is not recorded, and waits for the correction", async () => {
      const writing = hold();
      const { page, asked, texts } = await callWith(async () => {
        await writing.wait;
        return RECORDED;
      });

      await say(page, MISHEARD);
      await say(page, "yes");
      await until(() => asked.length === 1);
      // The server hears that words are on their way, so the agent does not go on without them.
      const activities = () =>
        (server?.agents[0]?.received ?? []).filter((entry) => entry === "activity").length;
      const whileSpeaking = activities();
      await until(() => activities() > whileSpeaking);
      expect(texts()).toEqual([]);
      writing.release();

      await until(() => texts().length === 2);
      expect(texts()).toEqual([RECORDED, "yes"]);
      expect(asked).toHaveLength(1);
    });
  });

  describe("when the user corrects a yes and the correction is still being written down", () => {
    it("then the agent is interrupted before the text comes", async () => {
      const { page, asked } = await callWith(() => new Promise(() => undefined));

      await say(page, "yes");
      await say(page, "no wait the last name is wrong");
      await until(() => asked.length === 1);

      const received = () => server?.agents[0]?.received ?? [];
      await until(() => received().some((entry) => entry.startsWith("interrupt:")));
      expect(received().filter((entry) => entry !== "activity")).toEqual([
        "user_text:yes",
        "interrupt:",
      ]);
    });
  });

  describe.each([
    { stops: "presses Escape", stop: (page: Page) => page.keyboard.press("Escape") },
    { stops: "clicks Interrupt", stop: (page: Page) => page.locator(`#${ids.interrupt}`).click() },
  ])("when the user $stops while 'save it' is still being written down", ({ stop }) => {
    it("then the words arrive before the stop, once", async () => {
      const writing = hold();
      const { page, asked, texts } = await callWith(async () => {
        await writing.wait;
        return "Yes, save it.";
      });
      await agentSpeaking(page);
      await say(page, "yes save it");
      await until(() => asked.length === 1);
      await agentSpeaking(page);

      await stop(page);

      const received = () => server?.agents[0]?.received ?? [];
      await until(() => received().includes("user_text:yes save it"));
      await until(() => received().filter((entry) => entry.startsWith("interrupt:")).length === 2);
      expect(received().findLastIndex((entry) => entry.startsWith("interrupt:"))).toBeGreaterThan(
        received().indexOf("user_text:yes save it"),
      );
      writing.release();
      await say(page, "okay");
      await until(() => texts().includes("okay"));
      expect(texts()).toEqual(["yes save it", "okay"]);
    });
  });

  describe("when the user types a line while 'save it' is still being written down", () => {
    it("then the agent gets what was said before what was typed", async () => {
      const typed = "No, the last name is Testenko";
      const { page, asked, texts } = await callWith(() => new Promise(() => undefined));
      await say(page, "yes save it");
      await until(() => asked.length === 1);

      await page.locator(`#${ids.textInput}`).fill(typed);
      await page.locator(`#${ids.textInput}`).press("Enter");

      await until(() => texts().includes(typed));
      expect(texts()).toEqual(["yes save it", typed]);
    });
  });

  describe("when the browser's recognition is refused", () => {
    it("then the microphone is released", async () => {
      const { page } = await callWith(async () => RECORDED);
      await untilTracks(page, 1);

      await page.evaluate("window.recognitionStandIn.fail('service-not-allowed')");

      await untilTracks(page, 0);
    });
  });

  describe("when the user turns the microphone off while the browser still opens it", () => {
    it("then it is released as soon as it opens", async () => {
      const { page } = await callWith(async () => RECORDED);
      const button = page.locator(`#${ids.microphone}`);
      await button.click();
      await untilTracks(page, 0);
      await page.evaluate("window.microphoneDelayMs = 300");
      await button.click();
      await button.click();

      await pageUntil(page, "window.microphoneTracks.length === 2");

      await untilTracks(page, 0);
    });
  });

  describe("when the user turns the microphone off, on and speaks before it records", () => {
    it("then the agent gets all the browser heard, and the old microphone is released", async () => {
      const { page, asked, texts } = await callWith(async () => "Testenko.");
      const button = page.locator(`#${ids.microphone}`);
      await page.evaluate("window.microphoneDelayMs = 1200");
      await button.click();
      await untilTracks(page, 0);
      await button.click();
      await hear(page, "the last name", "interim");
      await untilTracks(page, 1);
      await new Promise((resolve) => {
        setTimeout(resolve, 400);
      });

      await say(page, "the last name is Testenko");

      await until(() => texts().length === 1);
      expect(texts()).toEqual(["the last name is Testenko"]);
      expect(asked).toEqual([]);
    });
  });

  describe("when the recording held only the agent's voice", () => {
    it("then its line is removed and nothing is sent", async () => {
      const question = "Shall I create this contact?";
      const { page, texts } = await callWith(async () => question);
      server?.agents[0]?.context.port.say("s1", question);
      await until(() => server?.agents[0]?.received.includes("speech_done:s1:true") === true);

      await say(page, "Charlotte great discount");
      await page.locator(`#${ids.transcript} li.user`).waitFor({ state: "detached" });

      expect(await userLines(page)).toEqual([]);
      expect(texts()).toEqual([]);
    });
  });

  describe("when the call ends while an utterance is being written down", () => {
    it("then its line is taken back and the microphone is released", async () => {
      const { page, asked, texts } = await callWith(
        (_key, _pcm, signal) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener("abort", () => {
              reject(new Error("cancelled"));
            });
          }),
      );
      await say(page, MISHEARD);
      await until(() => asked.length === 1);

      server?.agents[0]?.context.requestEnd("turns");

      await page.locator(`#${ids.startCall}:enabled`).waitFor();
      expect(await userLines(page)).toEqual([]);
      expect(texts()).toEqual([]);
      await untilTracks(page, 0);
    });
  });
});

describe("Given a call on a Gemini key that the user ended", () => {
  describe("when the user speaks in a next call without the key", () => {
    it("then the agent gets what the browser heard, and the page records nothing", async () => {
      const { page, asked } = await callWith(async () => RECORDED);
      await untilTracks(page, 1);
      await page.locator(`#${ids.endCall}`).click();
      await page.locator(`#${ids.startCall}`).click();
      await page.locator(`#${ids.interrupt}:enabled`).waitFor();

      await say(page, MISHEARD);

      await until(() => server?.agents[1]?.received.includes(`user_text:${MISHEARD}`) === true);
      expect(
        await page.evaluate("window.microphoneTracks.map((track) => track.readyState)"),
      ).toEqual(["ended"]);
      expect(asked).toEqual([]);
    });
  });
});

describe.each([
  { title: "a browser that gives no recording", options: { microphone: false } },
  { title: "a phone", options: { phone: true } },
])("Given a call on a Gemini key in $title", ({ options }) => {
  describe("when the user speaks", () => {
    it("then the agent gets what the browser heard, and no recording is sent", async () => {
      const { page, asked, texts } = await callWith(async () => RECORDED, options);

      await say(page, MISHEARD);

      await until(() => texts().length === 1);
      expect(texts()).toEqual([MISHEARD]);
      expect(asked).toEqual([]);
    });
  });
});

describe("Given a call that is not on a Gemini key in a desktop browser", () => {
  describe("when the user speaks", () => {
    it("then the agent gets what the browser heard, and the page records nothing", async () => {
      const { page, texts } = await callWith(async () => RECORDED, { geminiKey: false });

      await say(page, MISHEARD);

      await until(() => texts().length === 1);
      expect(texts()).toEqual([MISHEARD]);
      expect(await page.evaluate("window.microphoneTracks.length")).toBe(0);
    });
  });
});
