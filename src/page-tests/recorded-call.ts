// A call whose microphone the test turns loud and quiet: the page records it, and the test decides
// what the recording is written down as. Used by the `transcription*` and `microphone-*` specs.
import type { BrowserContext, Page } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach } from "vitest";

import { pageLocators as ids } from "../client/locators.ts";
import { startTestServer, type TestServer } from "../server/testing/harness.ts";
import { openLine, type Line } from "../server/testing/line.ts";
import type { Transcribe } from "../server/transcriber.ts";
import { buildPageAndBrowser, type BuiltPage } from "./page-harness.ts";
import { RECOGNITION_STAND_IN, SPEECH_STAND_IN } from "./speech-stand-in.ts";

export const GEMINI_KEY = "AIza-visitor-key-for-this-test-only";
/** What the browser makes of the words, and what the model does. */
export const MISHEARD = "create a contact under Teslanco";
export const RECORDED = "Create a contact, Anna Testenko.";
/** Enough for the recorder to start and to learn how loud silence is. */
export const SOME_AUDIO_MS = 800;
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
export const AFTER_LATE_WORDS_MS = 1000;
export const BYTES_PER_MS = 32;
/** The page's class for a user line whose words may still change. */
export const HEARING = "hearing";
/** A wait on the page gives up this long before the test's own timeout, and says what it waited for. */
const TIME_TO_REPORT_MS = 500;
/** A beep of the test browser's microphone is far louder than this, and silence far quieter. */
export const LOUD = 1000;

let built: BuiltPage;
export let server: TestServer | undefined;
export let line: Line | undefined;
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
export async function callWith(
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

export function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export async function hear(
  page: Page,
  text: string,
  kind: "interim" | "final" = "final",
): Promise<void> {
  await page.evaluate(
    `window.recognitionStandIn.hear(${JSON.stringify(text)}, ${String(kind === "final")})`,
  );
}

/** The user makes a sound for this long. The page hears the end of it a moment later. */
export async function sound(page: Page, ms = 300): Promise<void> {
  await page.evaluate("window.userSound(true)");
  await wait(ms);
  await page.evaluate("window.userSound(false)");
}

/** The words come first while they can still change, and take a moment to say. */
export async function say(page: Page, text: string): Promise<void> {
  await hear(page, text, "interim");
  await wait(WORDS_LAST_MS);
  await hear(page, text);
}

/** Playwright's own wait needs `eval`, which the page's security policy forbids. */
export async function pageUntil(page: Page, expression: string): Promise<void> {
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
export async function agentSpeaking(page: Page): Promise<void> {
  await page.evaluate("window.speechStandIn.hold()");
  server?.agents[0]?.context.port.say(`s${String(Math.random())}`, "I'm opening the form.");
  await pageUntil(page, "window.speechStandIn.speaking() !== null");
}

export async function untilTracks(page: Page, live: number): Promise<void> {
  await pageUntil(
    page,

    `window.microphoneTracks.filter((track) => track.readyState === "live").length === ${String(live)}`,
  );
}

/** Waits until recognition listens to the track that was opened as this one, counted from 0. */
export async function untilListeningTo(page: Page, index: number): Promise<void> {
  await pageUntil(
    page,
    `window.microphoneTracks.length > ${String(index)} && window.recognitionStandIn.state.running && window.recognitionStandIn.track === window.microphoneTracks[${String(index)}]`,
  );
}

/** The browser ends the first track, as it does without the permission to record the system. */
export async function endFirstTrack(page: Page): Promise<void> {
  await page.evaluate(`{
    const [track] = window.microphoneTracks;
    track.stop();
    track.dispatchEvent(new Event("ended"));
  }`);
}

export function userLines(page: Page): Promise<string[]> {
  return page.locator(`#${ids.transcript} li.user span:last-child`).allTextContents();
}

/** Opens one browser for the whole file, and closes what each test opened. Every spec calls it once. */
export function setUpCalls(): void {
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
}
