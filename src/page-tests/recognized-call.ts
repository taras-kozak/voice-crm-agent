// A call in which only the browser's recognizer hears the user, and the test decides what it returns.
// Used by the `voice` and `agent-voice` specs.
import type { BrowserContext, Page } from "playwright";
import { afterAll, afterEach, beforeAll } from "vitest";

import { pageLocators as ids } from "../client/locators.ts";
import { startTestServer, until, type TestServer } from "../server/testing/harness.ts";
import { buildPageAndBrowser, type BuiltPage } from "./page-harness.ts";
import { RECOGNITION_STAND_IN, SPEECH_STAND_IN } from "./speech-stand-in.ts";

export const SENTENCE = "The contact is Anna Kovalenko";
/** The same sentence as the recognizer writes it. */
export const ECHO = "the contact is Anna Kovalenko";
export const QUESTION = "Shall I create this contact?";
export const NEXT_SENTENCE = "I'm opening the record.";
/** The page's class for a user line whose words may still change. */
export const HEARING = "hearing";
/** Longer than the echo guard looks back after a sentence. */
export const AFTER_THE_TAIL_MS = 1200;
/** For a test that waits for several runs of the recognizer: a busy machine needs the room. */
export const SLOW_TEST_MS = 15_000;

/**
 * A recognizer whose every run ends right after its start, by this call of the stand-in. The page
 * ends the runs itself: a command from the test can come too late for a run to count as quick.
 */
export function endingAtOnce(ending: string): string {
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
export let server: TestServer | undefined;
let context: BrowserContext | undefined;

/** Opens the page with a voice and this recognizer; `start` presses Start call too. */
export async function openPage(
  recognition = RECOGNITION_STAND_IN,
  start = true,
  saysGoodbye = false,
  goodbyeTimeoutMs?: number,
): Promise<{ page: Page; server: TestServer }> {
  const started = await startTestServer({
    publicDir: built.publicDir,
    agentSaysGoodbye: saysGoodbye,
    ...(goodbyeTimeoutMs === undefined ? {} : { goodbyeTimeoutMs }),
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
export async function pageUntil(page: Page, expression: string): Promise<void> {
  while ((await page.evaluate(expression)) !== true) {
    await new Promise((resolve) => {
      setTimeout(resolve, 10);
    });
  }
}

/** The recognizer returns these words, as words that may still change or as final. */
export async function hear(page: Page, text: string, kind: "interim" | "final"): Promise<void> {
  await page.evaluate(
    `window.recognitionStandIn.hear(${JSON.stringify(text)}, ${String(kind === "final")})`,
  );
}

/** The recognizer returns several interim results, and only those from `changedFrom` on changed. */
export async function hearAll(page: Page, parts: string[], changedFrom: number): Promise<void> {
  await page.evaluate(
    `window.recognitionStandIn.hearAll(${JSON.stringify(parts)}, ${String(changedFrom)})`,
  );
}

/** What the server got as the user's words, in order. */
export function userTexts(started: TestServer): string[] {
  return (started.agents[0]?.received ?? [])
    .filter((entry) => entry.startsWith("user_text:"))
    .map((entry) => entry.slice("user_text:".length));
}

/** The agent says a sentence that lasts until the test ends it; resolves once it is being spoken. */
export async function agentSpeaks(page: Page, started: TestServer, id: string, text: string) {
  await page.evaluate("window.speechStandIn.hold()");
  started.agents[0]?.context.port.say(id, text);
  await pageUntil(page, `window.speechStandIn.speaking() === ${JSON.stringify(text)}`);
}

/** The agent says a sentence to its end; resolves once the server has the report. */
export async function agentSaid(started: TestServer, id: string, text: string): Promise<void> {
  started.agents[0]?.context.port.say(id, text);
  await until(() => started.agents[0]?.received.includes(`speech_done:${id}:true`) === true);
}

/** Lets the page handle what it was given, then proves the server got nothing more by a marker. */
export async function received(page: Page, started: TestServer): Promise<string[]> {
  await page.locator(`#${ids.textInput}`).fill("marker");
  await page.locator(`#${ids.textInput}`).press("Enter");
  await until(() => started.agents[0]?.received.includes("user_text:marker") === true);
  return (started.agents[0]?.received ?? []).filter((entry) => entry !== "user_text:marker");
}

export function userLines(page: Page) {
  return page.locator(`#${ids.transcript} li.user`);
}

/** What the user's lines say, without the speaker's name that screen readers hear first. */
export function userWords(page: Page): Promise<string[]> {
  return userLines(page).locator("span:last-child").allTextContents();
}

export function microphone(page: Page) {
  return page.locator(`#${ids.microphone}`);
}

export async function recognizer(page: Page): Promise<{ starts: number; running: boolean }> {
  return JSON.parse(await page.evaluate("JSON.stringify(window.recognitionStandIn.state)")) as {
    starts: number;
    running: boolean;
  };
}

/** Opens one browser for the whole file, and closes what each test opened. Every spec calls it once. */
export function setUpCalls(): void {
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
}
