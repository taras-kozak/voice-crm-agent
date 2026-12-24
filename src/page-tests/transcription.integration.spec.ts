import type { BrowserContext, Page } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { pageLocators as ids } from "../client/locators.ts";
import { MICROPHONE } from "../client/messages.ts";
import { OPENED_FORM_ACTION, similarSentence } from "../server/agent/read-back.ts";
import {
  hold,
  SERVER_KEY,
  startTestServer,
  until,
  type TestServer,
} from "../server/testing/harness.ts";
import { openLine, type Line } from "../server/testing/line.ts";
import type { Transcribe } from "../server/transcriber.ts";
import { buildPageAndBrowser, type BuiltPage } from "./page-harness.ts";
import { RECOGNITION_STAND_IN, SPEECH_STAND_IN } from "./speech-stand-in.ts";

const GEMINI_KEY = "AIza-visitor-key-for-this-test-only";
/** What the browser makes of the words, and what the model does. */
const MISHEARD = "create a contact under Teslanco";
const RECORDED = "Create a contact, Anna Testenko.";
/** Enough for the recorder to start and to learn how loud silence is. */
const SOME_AUDIO_MS = 800;
/** A microphone the test turns loud and quiet. Quiet is as loud as `window.roomNoise`. */
const MICROPHONE_STAND_IN = `
  navigator.mediaDevices.getUserMedia = async () => {
    const context = new AudioContext();
    const tone = context.createOscillator();
    const volume = context.createGain();
    const output = context.createMediaStreamDestination();
    volume.gain.value = window.roomNoise;
    tone.connect(volume).connect(output);
    tone.start();
    window.userSound = (on) => { volume.gain.value = on ? 0.3 : window.roomNoise; };
    return output.stream;
  };`;
/** Longer than one piece of a recording. */
const WORDS_LAST_MS = 300;
/** Words said sooner than this after an utterance without a recorded text go out as the browser heard them. */
const AFTER_LATE_WORDS_MS = 1000;
const BYTES_PER_MS = 32;
/** The page's class for a user line whose words may still change. */
const HEARING = "hearing";
/** A wait on the page gives up this long before the test's own timeout, and says what it waited for. */
const TIME_TO_REPORT_MS = 500;
/** A beep of the test browser's microphone is far louder than this, and silence far quieter. */
const LOUD = 1000;

let built: BuiltPage;
let server: TestServer | undefined;
let line: Line | undefined;
let context: BrowserContext | undefined;
let waitsEndAt = 0;

interface Asked {
  key: string;
  bytes: number;
  loudest: number;
}

/**
 * A call on a visitor's key, with a microphone that is quiet until the test makes a sound.
 * `noise`: how loud the room is all the time, from 0 to 1.
 * `overLine`: the page is open over `line`, which the test can cut.
 */
async function callWith(
  transcribe: Transcribe,
  { microphone = true, phone = false, noise = 0, overLine = false } = {},
): Promise<{ page: Page; asked: Asked[]; texts: () => string[] }> {
  const asked: Asked[] = [];
  const started = await startTestServer({
    publicDir: built.publicDir,
    transcribe: (key, pcm, signal, onTokens) => {
      let loudest = 0;
      for (let at = 0; at + 1 < pcm.length; at += 2) {
        loudest = Math.max(loudest, Math.abs(pcm.readInt16LE(at)));
      }
      asked.push({ key, bytes: pcm.length, loudest });
      return transcribe(key, pcm, signal, onTokens);
    },
  });
  server = started;
  line = overLine ? await openLine(started) : undefined;
  context = await built.browser.newContext({ permissions: microphone ? ["microphone"] : [] });
  await context.addInitScript(`${SPEECH_STAND_IN}${RECOGNITION_STAND_IN}
    ${microphone ? MICROPHONE_STAND_IN : "navigator.mediaDevices.getUserMedia = () => Promise.reject(new Error());"}
    window.roomNoise = ${String(noise)};
    window.microphoneDelayMs = 0;
    window.microphoneOpens = Promise.resolve();
    // From now on the microphone opens only once the test releases it.
    window.holdMicrophone = () => {
      window.microphoneOpens = new Promise((resolve) => { window.releaseMicrophone = resolve; });
    };
    window.microphoneTracks = [];
    window.cancellations = [];
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (options) => {
      window.cancellations.push(options.audio.echoCancellation);
      window.microphoneAskedAt = performance.now();
      await new Promise((resolve) => { setTimeout(resolve, window.microphoneDelayMs); });
      await window.microphoneOpens;
      const stream = await open(options);
      for (const track of stream.getTracks()) {
        track.getSettings = () => ({ echoCancellation: options.audio.echoCancellation });
      }
      window.microphoneTracks.push(...stream.getTracks());
      return stream;
    };
    Object.defineProperty(navigator, "userAgentData", { value: { mobile: ${String(phone)} } });
  `);
  const page = await context.newPage();
  await page.goto(`${line?.address ?? started.address}/`);
  await page.locator(`#${ids.ownKeyToggle}`).click();
  await page.locator(`#${ids.key}`).fill(GEMINI_KEY);
  await page.locator(`#${ids.startCall}`).click();
  await page.locator(`#${ids.interrupt}:enabled`).waitFor();
  await wait(SOME_AUDIO_MS);
  const texts = () =>
    (started.agents[0]?.received ?? [])
      .filter((entry) => entry.startsWith("user_text:"))
      .map((entry) => entry.slice("user_text:".length));
  return { page, asked, texts };
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function hear(page: Page, text: string, kind: "interim" | "final" = "final"): Promise<void> {
  await page.evaluate(
    `window.recognitionStandIn.hear(${JSON.stringify(text)}, ${String(kind === "final")})`,
  );
}

/** The user makes a sound for this long. The page hears the end of it a moment later. */
async function sound(page: Page, ms = 300): Promise<void> {
  await page.evaluate("window.userSound(true)");
  await wait(ms);
  await page.evaluate("window.userSound(false)");
}

/** The words come first while they can still change, and take a moment to say. */
async function say(page: Page, text: string): Promise<void> {
  await hear(page, text, "interim");
  await wait(WORDS_LAST_MS);
  await hear(page, text);
}

/** Playwright's own wait needs `eval`, which the page's security policy forbids. */
async function pageUntil(page: Page, expression: string): Promise<void> {
  while ((await page.evaluate(expression)) !== true) {
    if (performance.now() > waitsEndAt) {
      throw new Error(`Timed out waiting on the page until ${expression}`);
    }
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

/** Waits until recognition listens to the track that was opened as this one, counted from 0. */
async function untilListeningTo(page: Page, index: number): Promise<void> {
  await pageUntil(
    page,
    `window.microphoneTracks.length > ${String(index)} && window.recognitionStandIn.state.running && window.recognitionStandIn.track === window.microphoneTracks[${String(index)}]`,
  );
}

/** The browser ends the first track, as it does without the permission to record the system. */
async function endFirstTrack(page: Page): Promise<void> {
  await page.evaluate(`{
    const [track] = window.microphoneTracks;
    track.stop();
    track.dispatchEvent(new Event("ended"));
  }`);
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

beforeEach(({ task }) => {
  waitsEndAt = performance.now() + task.timeout - TIME_TO_REPORT_MS;
});

afterEach(async () => {
  await context?.close();
  await line?.close();
  await server?.close();
  context = undefined;
  line = undefined;
  server = undefined;
});

describe("Given a call in a desktop browser", () => {
  describe("when the browser mishears what the user says", () => {
    it("then the agent gets the text of the recording, and the transcript shows it", async () => {
      const { page, asked, texts } = await callWith(async () => RECORDED);

      await sound(page);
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

  describe("when the user is done and the browser has not ended its result yet", () => {
    it("then the agent gets the words at once, and the late result does not repeat them", async () => {
      const { page, asked, texts } = await callWith(async () => RECORDED);

      await hear(page, "create a contact", "interim");
      await sound(page);
      await hear(page, MISHEARD, "interim");
      await until(() => texts().length === 1);
      await hear(page, `${MISHEARD} please`);
      await hear(page, "yes");

      await until(() => texts().includes("yes"));
      expect(texts()).toEqual([RECORDED, "yes"]);
      expect(asked).toHaveLength(1);
    });

    it("then the agent gets the browser's last version when the recording gives no text", async () => {
      const writing = hold();
      const { page, asked, texts } = await callWith(async () => {
        await writing.wait;
        throw new Error("no");
      });

      await sound(page);
      await hear(page, "create a contact", "interim");
      await until(() => asked.length === 1);
      await wait(500);
      await hear(page, "create a contact for Anna");
      writing.release();

      await until(() => texts().length === 1);
      expect(texts()).toEqual(["create a contact for Anna"]);
    });

    it("then what they say next is a message of its own, without the words already sent", async () => {
      const answers = [RECORDED, "Her phone is 555 0100."];
      const { page, texts } = await callWith(async () => answers.shift() ?? "");
      await sound(page);
      await hear(page, MISHEARD, "interim");
      await until(() => texts().length === 1);

      await sound(page);
      await hear(page, `${MISHEARD} her phone is 555 0100`, "interim");

      await until(() => texts().length === 2);
      expect(texts()).toEqual([RECORDED, "Her phone is 555 0100."]);
      expect(await userLines(page)).toEqual(texts());
      // Its real pauses alone take almost the 5 seconds a test has by default.
    }, 10_000);
  });

  describe("when the user is done in a room with a steady noise", () => {
    it("then the agent gets the words though the browser never ends its result", async () => {
      // Louder than the lowest level that counts as speech in a silent room.
      const { page, texts } = await callWith(async () => RECORDED, { noise: 0.015 });

      await sound(page);
      await hear(page, MISHEARD, "interim");

      await until(() => texts().length === 1);
      expect(texts()).toEqual([RECORDED]);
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

  describe("when the connection is cut while the recording is still being written down", () => {
    it("then the agent gets the browser's words once, and recordings are used again after the return", async () => {
      const writing = hold();
      const next = "Her phone is 555 0100.";
      const answers = [writing.wait.then(() => RECORDED), Promise.resolve(next)];
      const { page, asked, texts } = await callWith(async () => (await answers.shift()) ?? "", {
        overLine: true,
      });
      await sound(page);
      await say(page, MISHEARD);
      await until(() => asked.length === 1);

      line?.cut();

      await until(() => texts().length === 1);
      expect(texts()).toEqual([MISHEARD]);
      writing.release();
      await wait(AFTER_LATE_WORDS_MS);
      await sound(page);
      await say(page, "her phone is five");
      await until(() => texts().length === 2);
      expect(texts()).toEqual([MISHEARD, next]);
      expect(await userLines(page)).toEqual(texts());
    }, 10_000);
  });

  describe("when the user speaks while the connection is down", () => {
    it("then the browser's words stand in the transcript before it is back, and arrive after it", async () => {
      const { page, asked, texts } = await callWith(async () => RECORDED, { overLine: true });
      const status = page.locator(`#${ids.callStatus}`);
      const inCall = await status.textContent();
      line?.down();
      await expect.poll(() => status.textContent()).not.toBe(inCall);

      await sound(page);
      await say(page, MISHEARD);

      await page.locator(`#${ids.transcript} li.user:not(.${HEARING})`).waitFor({ timeout: 4000 });
      expect(await userLines(page)).toEqual([MISHEARD]);
      expect(texts()).toEqual([]);
      line?.up();
      await until(() => texts().length === 1);
      expect(texts()).toEqual([MISHEARD]);
      expect(asked).toEqual([]);
    }, 10_000);
  });

  describe("when the user says yes while a correction is still being written down", () => {
    it("then the yes is not recorded, and waits for the correction", async () => {
      const writing = hold();
      const { page, asked, texts } = await callWith(async () => {
        await writing.wait;
        return RECORDED;
      });

      await say(page, MISHEARD);
      await until(() => asked.length === 1);
      await wait(1700);
      await hear(page, "yes");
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
      const { page, asked, texts } = await callWith(() => new Promise(() => undefined));
      server?.agents[0]?.context.port.action("Filled the first name");
      await page.getByText("Filled the first name").waitFor();

      await say(page, "yes");
      await until(() => texts().length === 1);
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

  describe("when the user asks for 'a new one' after a warning of a similar contact, and corrects it", () => {
    it.each([
      { form: "that form", opened: [], interrupts: 1 },
      { form: "a form opened after it", opened: [OPENED_FORM_ACTION], interrupts: 0 },
    ])(
      "then on $form the agent is interrupted $interrupts times",
      async ({ opened, interrupts }) => {
        const { page, asked } = await callWith(() => new Promise(() => undefined));
        const port = server?.agents[0]?.context.port;
        port?.action("Filled the first name");
        port?.say(
          "s1",
          similarSentence([{ id: "c1", name: "Anna Testenko", account: "", email: "" }]),
        );
        for (const action of [...opened, "Filled the last name"]) {
          port?.action(action);
        }
        await page.getByText("Filled the last name").waitFor();
        await page.locator(`#${ids.textInput}`).fill("Create a new one");
        await page.keyboard.press("Enter");

        // No refusal: that stops the agent after any message.
        await say(page, "the last name is Teslanka");
        await until(() => asked.length === 1);

        const received = server?.agents[0]?.received ?? [];
        expect(received.filter((entry) => entry.startsWith("interrupt:"))).toHaveLength(interrupts);
      },
    );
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
      expect(await page.evaluate("window.recognitionStandIn.state.running")).toBe(false);
    });
  });

  describe("when the microphone takes a while to open", () => {
    it("then the page says so until words are heard", async () => {
      const { page } = await callWith(async () => RECORDED);
      const button = page.locator(`#${ids.microphone}`);
      const reason = page.locator(`#${ids.microphoneReason}`);
      await button.click();
      await untilTracks(page, 0);
      await page.evaluate("window.holdMicrophone()");

      await button.click();

      expect(await reason.textContent()).toBe(MICROPHONE.opening);
      expect(await button.getAttribute("aria-pressed")).toBe("true");
      expect(await page.evaluate("window.recognitionStandIn.state.running")).toBe(false);
      await page.evaluate("window.releaseMicrophone()");
      await pageUntil(page, "window.recognitionStandIn.state.running");
      expect(await reason.textContent()).toBe("");
      expect(await button.getAttribute("aria-pressed")).toBe("true");
    });
  });

  describe("when the recorder cannot load", () => {
    it("then the user is heard all the same", async () => {
      const { page, texts } = await callWith(async () => RECORDED);
      const button = page.locator(`#${ids.microphone}`);
      await button.click();
      await untilTracks(page, 0);
      await page.evaluate(
        "void (AudioWorklet.prototype.addModule = () => new Promise(() => undefined))",
      );

      await button.click();
      await pageUntil(page, "window.recognitionStandIn.state.running");
      await hear(page, "create a contact");

      await until(() => texts().length === 1);
      expect(texts()).toEqual(["create a contact"]);
    });
  });

  describe("when recognition reports that it lost the sound before the track is replaced", () => {
    it("then the microphone stays on, and the user is heard through the new track", async () => {
      const { page, texts } = await callWith(async () => RECORDED);

      await page.evaluate(`{
        const [track] = window.microphoneTracks;
        track.stop();
        window.recognitionStandIn.fail("audio-capture");
        track.dispatchEvent(new Event("ended"));
      }`);
      await untilListeningTo(page, 1);
      await hear(page, "create a contact");

      await until(() => texts().length === 1);
      expect(await page.locator(`#${ids.microphone}`).getAttribute("aria-pressed")).toBe("true");
    });
  });

  describe("when another track takes a while to replace one that ended", () => {
    it("then the page says so, and recognition waits for it", async () => {
      const { page } = await callWith(async () => RECORDED);
      const reason = page.locator(`#${ids.microphoneReason}`);
      const starts = await page.evaluate("window.recognitionStandIn.state.starts");
      await page.evaluate(`{
        window.holdMicrophone();
        const [track] = window.microphoneTracks;
        track.stop();
        track.dispatchEvent(new Event("ended"));
        window.recognitionStandIn.fail("audio-capture");
      }`);
      // Longer than the listener waits before it starts again after a failure.
      await wait(400);

      expect(await reason.textContent()).toBe(MICROPHONE.opening);
      expect(await page.locator(`#${ids.microphone}`).getAttribute("aria-pressed")).toBe("true");
      expect(await page.evaluate("window.recognitionStandIn.state.starts")).toBe(starts);
      await page.evaluate("window.releaseMicrophone()");
      await pageUntil(page, "window.recognitionStandIn.state.running");
      expect(await reason.textContent()).toBe("");
    });

    it("then recognition that failed just before the end waits for it too", async () => {
      const { page } = await callWith(async () => RECORDED);
      const starts = Number(await page.evaluate("window.recognitionStandIn.state.starts"));

      // The next run after a failure would begin sooner than this track opens.
      await page.evaluate(`{
        window.microphoneDelayMs = 700;
        window.recognitionStandIn.fail("audio-capture");
        const [track] = window.microphoneTracks;
        track.stop();
        track.dispatchEvent(new Event("ended"));
      }`);
      await pageUntil(
        page,
        "window.microphoneTracks.length === 2 && window.recognitionStandIn.track === window.microphoneTracks[1]",
      );

      expect(await page.evaluate("window.recognitionStandIn.state.starts")).toBe(starts + 1);
    });

    it("then turning the microphone off and on meanwhile leaves it working after a silence", async () => {
      const { page } = await callWith(async () => RECORDED);
      const button = page.locator(`#${ids.microphone}`);
      await page.evaluate(`{
        window.microphoneDelayMs = 600;
        const [track] = window.microphoneTracks;
        track.stop();
        track.dispatchEvent(new Event("ended"));
      }`);
      await button.click();
      await button.click();
      await pageUntil(page, "window.recognitionStandIn.state.running");
      const starts = Number(await page.evaluate("window.recognitionStandIn.state.starts"));
      // A run that ends sooner counts as failed.
      await wait(1100);

      await page.evaluate("window.recognitionStandIn.end()");

      expect(await page.evaluate("window.recognitionStandIn.state.starts")).toBe(starts + 1);
      await untilTracks(page, 1);
    });
  });

  describe("when recognition failed twice on a track that then ended, and once on the next", () => {
    it("then the microphone stays on", async () => {
      const { page } = await callWith(async () => RECORDED);
      const fail = async (run: number) => {
        await pageUntil(page, `window.recognitionStandIn.state.starts === ${String(run)}`);
        await page.evaluate('window.recognitionStandIn.fail("audio-capture")');
      };
      await fail(1);
      await fail(2);
      await pageUntil(page, "window.recognitionStandIn.state.starts === 3");
      await page.evaluate(`{
        const [track] = window.microphoneTracks;
        track.stop();
        track.dispatchEvent(new Event("ended"));
      }`);

      await fail(4);

      await pageUntil(page, "window.recognitionStandIn.state.starts === 5");
      expect(await page.locator(`#${ids.microphone}`).getAttribute("aria-pressed")).toBe("true");
    });
  });

  describe("when recognition cannot capture the track again and again, each time after a while", () => {
    it("then the microphone goes off, and the page says why", async () => {
      const { page } = await callWith(async () => RECORDED);

      for (let run = 1; run <= 3; run += 1) {
        await pageUntil(page, "window.recognitionStandIn.state.running");
        await wait(1100);
        await page.evaluate('window.recognitionStandIn.fail("audio-capture")');
      }

      expect(await page.locator(`#${ids.microphone}`).getAttribute("aria-pressed")).toBe("false");
      expect(await page.locator(`#${ids.microphoneReason}`).textContent()).toBe(MICROPHONE.failing);
    }, 15_000);
  });

  describe("when the microphone is on", () => {
    it("then the browser recognizes the sound without the computer's own", async () => {
      const { page } = await callWith(async () => RECORDED);

      expect(await page.evaluate("window.cancellations")).toEqual(["all"]);
      expect(
        await page.evaluate("window.recognitionStandIn.track === window.microphoneTracks[0]"),
      ).toBe(true);
    });
  });

  describe("when the user says one word over the agent's voice", () => {
    const interrupts = () =>
      (server?.agents[0]?.received ?? []).filter((entry) => entry.startsWith("interrupt:"));

    it("then the agent stops at once when the browser takes the computer's sound out", async () => {
      const { page } = await callWith(() => new Promise(() => undefined));
      await agentSpeaking(page);

      await sound(page);
      await hear(page, "Testenko", "interim");

      await expect.poll(() => interrupts().length, { timeout: 2000 }).toBe(1);
    });

    it("then it speaks on when the browser takes out less than that", async () => {
      const { page } = await callWith(() => new Promise(() => undefined));
      await page.evaluate(`{
        const [track] = window.microphoneTracks;
        track.stop();
        track.dispatchEvent(new Event("ended"));
      }`);
      await pageUntil(
        page,
        "window.recognitionStandIn.state.running && window.recognitionStandIn.track === window.microphoneTracks[1]",
      );
      await wait(SOME_AUDIO_MS);
      await agentSpeaking(page);

      await sound(page);
      await hear(page, "Testenko", "interim");
      await wait(200);
      const afterOne = interrupts().length;
      await hear(page, "Testenko please", "interim");

      await until(() => interrupts().length === 1);
      expect(afterOne).toBe(0);
    });
  });

  describe("when the system does not let the browser take its sound out", () => {
    it("then the microphone opens in the plain way, and the user is heard through it", async () => {
      const { page, asked, texts } = await callWith(async () => RECORDED);

      await endFirstTrack(page);
      await untilListeningTo(page, 1);
      await wait(SOME_AUDIO_MS);
      await sound(page);
      await hear(page, MISHEARD, "interim");
      // The browser ends a result only after a silence.
      await wait(300);
      await hear(page, MISHEARD);
      await until(() => texts().length === 1);

      expect(texts()).toEqual([RECORDED]);
      expect(asked[0]?.loudest).toBeGreaterThan(0);
      expect(await page.evaluate("window.cancellations")).toEqual(["all", true]);
    });

    it("then the words that were not final yet leave the transcript", async () => {
      const { page } = await callWith(async () => RECORDED);
      await hear(page, "create a", "interim");
      expect(await userLines(page)).toEqual(["create a"]);

      await endFirstTrack(page);
      await untilListeningTo(page, 1);

      expect(await userLines(page)).toEqual([]);
    });

    it("then recognition on the old track is over before it starts on the new one", async () => {
      const { page } = await callWith(async () => RECORDED);

      await endFirstTrack(page);
      await untilListeningTo(page, 1);

      expect(await page.evaluate("window.recognitionStandIn.state.overlaps")).toBe(0);
    });

    it("then the recognizer opens the microphone itself when that ends too", async () => {
      const { page, texts } = await callWith(async () => RECORDED);
      const end = (index: number) =>
        page.evaluate(`{
          const track = window.microphoneTracks[${String(index)}];
          track.stop();
          track.dispatchEvent(new Event("ended"));
        }`);
      await end(0);
      await untilTracks(page, 1);

      await end(1);
      await pageUntil(
        page,
        "window.recognitionStandIn.state.running && window.recognitionStandIn.track === undefined",
      );
      await hear(page, "create a contact");
      await until(() => texts().length === 1);

      expect(texts()).toEqual(["create a contact"]);
    });
  });

  describe("when the user turns the microphone off right after a sentence", () => {
    it("then the agent still gets the text of the recording", async () => {
      const { page, texts } = await callWith(async () => RECORDED);
      await sound(page);
      await say(page, MISHEARD);

      await page.locator(`#${ids.microphone}`).click();

      await until(() => texts().length === 1);
      expect(texts()).toEqual([RECORDED]);
    });
  });

  describe("when the user turns the microphone off, on and speaks as soon as it opens", () => {
    it("then the agent gets all the browser heard, and the old microphone is released", async () => {
      const { page, asked, texts } = await callWith(async () => "Testenko.");
      const button = page.locator(`#${ids.microphone}`);
      await page.evaluate("window.microphoneDelayMs = 1200");
      await button.click();
      await untilTracks(page, 0);
      await button.click();
      await untilTracks(page, 1);
      await pageUntil(page, "window.recognitionStandIn.state.running");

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

describe("Given a call on a visitor's key that the user ended", () => {
  describe("when the user speaks in a next call without the key", () => {
    it("then the new call records with a track of its own, and its speech is written down on the server's key", async () => {
      const { page, asked } = await callWith(async () => RECORDED);
      await untilTracks(page, 1);
      await page.locator(`#${ids.endCall}`).click();
      await page.locator(`#${ids.startCall}`).click();
      await page.locator(`#${ids.interrupt}:enabled`).waitFor();
      await untilListeningTo(page, 1);
      await wait(SOME_AUDIO_MS);

      await sound(page);
      await say(page, MISHEARD);

      await until(() => server?.agents[1]?.received.includes(`user_text:${RECORDED}`) === true);
      expect(
        await page.evaluate("window.microphoneTracks.map((track) => track.readyState)"),
      ).toEqual(["ended", "live"]);
      expect(new Set(asked.map(({ key }) => key))).toEqual(new Set([SERVER_KEY]));
    });
  });
});

describe.each([
  { title: "a browser that gives no recording", options: { microphone: false } },
  { title: "a phone", options: { phone: true } },
])("Given a call in $title", ({ options }) => {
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

describe("Given a call on a phone", () => {
  describe("when the microphone is on", () => {
    it("then only the recognizer opens it, and the page shows it as on", async () => {
      const { page } = await callWith(async () => RECORDED, { phone: true });

      expect(await page.evaluate("window.recognitionStandIn.state.running")).toBe(true);
      expect(await page.evaluate("window.recognitionStandIn.track === undefined")).toBe(true);
      expect(await page.evaluate("window.cancellations")).toEqual([]);
      expect(await page.locator(`#${ids.microphoneReason}`).textContent()).toBe("");
      expect(await page.locator(`#${ids.microphone}`).getAttribute("aria-pressed")).toBe("true");
    });
  });
});
