// The real page over a line that fails (`openLine`). The page's timers run on Playwright's clock,
// so half a minute without a network takes the test about a second.
import type { BrowserContext, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { pageLocators as ids } from "../client/locators.ts";
import { PING_MS } from "../server/resume.ts";
import {
  startTestServer,
  until,
  type TestServer,
  type TestServerOptions,
} from "../server/testing/harness.ts";
import { openLine, type Line } from "../server/testing/line.ts";
import { buildPageAndBrowser, TINY_JPEG, type BuiltPage } from "./page-harness.ts";
import { RECOGNITION_STAND_IN, SPEECH_STAND_IN } from "./speech-stand-in.ts";

const FIRST_LINE = "Create a contact, Anna Testenko";
const SECOND_LINE = "Her phone is 555 0100";
const THIRD_LINE = "Her city is Lviv";
const FOURTH_LINE = "Her title is Engineer";
const SENTENCE = "The contact is Anna Testenko";

/** Real sockets need real time between the ticks of the page's clock. */
const REAL_PAUSE_MS = 20;
const WAIT = { timeout: 4000, interval: 10 };
/** A little more than the page waits between two attempts. */
const NEXT_ATTEMPT_MS = 1100;
/** Longer than a new connection may take to bring the call back. */
const AFTER_AN_ATTEMPT_MS = 6000;
/** Within this the page notices that the server no longer answers. */
const NOTICED_MS = 12_000;
/** A failure of recognition that is this old when the page notices an outage has another cause. */
const ROUNDS_OF_16_S = 16_000 / PING_MS;
/** Longer than the page waits for more words after the last ones. */
const TURN_END_MS = 2000;
/** Recognition starts again this long after a run that failed. */
const NEXT_RUN_MS = 300;

interface OpenPage {
  page: Page;
  server: TestServer;
  line: Line;
  /** The messages the page received, as text, over all its connections. */
  arrived: string[];
}

let built: BuiltPage;
let server: TestServer | undefined;
let line: Line | undefined;
let context: BrowserContext | undefined;

/** Opens the page over a line of its own, and starts a call. */
async function openOverLine(options: TestServerOptions = {}): Promise<OpenPage> {
  const started = await startTestServer({ ...options, publicDir: built.publicDir });
  server = started;
  const opened = await openLine(started);
  line = opened;
  context = await built.browser.newContext();
  // The recognizer opens the microphone itself then, as in a browser that gives the page none.
  await context.addInitScript(`${SPEECH_STAND_IN}${RECOGNITION_STAND_IN}
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new Error());
  `);
  const page = await context.newPage();
  const arrived: string[] = [];
  page.on("websocket", (socket) => {
    socket.on("framereceived", ({ payload }) => {
      arrived.push(payload.toString());
    });
  });
  await page.clock.install();
  await page.goto(opened.address);
  await startCall(page, started);
  return { page, server: started, line: opened, arrived };
}

async function startCall(page: Page, started: TestServer): Promise<void> {
  const call = started.agents.length;
  await page.locator(`#${ids.startCall}`).click();
  await page.locator(`#${ids.interrupt}:enabled`).waitFor();
  await until(() => started.agents[call]?.started === true);
}

/** Lets this much time go by on the page, the time the test itself takes included. */
async function pass(page: Page, ms: number): Promise<void> {
  const now = () => page.evaluate<number>("performance.now()");
  const end = (await now()) + ms;
  for (let left = ms; left > 0; left = end - (await now())) {
    await page.clock.runFor(Math.ceil(Math.min(left, 1000)));
    await new Promise((resolve) => {
      setTimeout(resolve, REAL_PAUSE_MS);
    });
  }
}

/** Lets the page ask the server this often whether it is there, and waits for each answer. */
async function answered({ page, arrived }: OpenPage, rounds: number): Promise<void> {
  const pongs = () => arrived.filter((text) => text.includes('"pong"')).length;
  for (let round = 1; round <= rounds; round += 1) {
    const before = pongs();
    await page.clock.runFor(PING_MS);
    await until(() => pongs() > before);
  }
}

async function hear(page: Page, text: string, kind: "interim" | "final"): Promise<void> {
  await page.evaluate(
    `window.recognitionStandIn.hear(${JSON.stringify(text)}, ${String(kind === "final")})`,
  );
}

async function type(page: Page, text: string): Promise<void> {
  await page.locator(`#${ids.textInput}`).fill(text);
  await page.locator(`#${ids.textInput}`).press("Enter");
}

/** What this agent got as the user's words, in order. */
function userTexts(started: TestServer, call = 0): string[] {
  return (started.agents[call]?.received ?? [])
    .filter((entry) => entry.startsWith("user_text:"))
    .map((entry) => entry.slice("user_text:".length));
}

/** The transcript's lines of this speaker, without the name that screen readers hear first. */
function lines(page: Page, speaker: "user" | "agent"): Promise<string[]> {
  return page.locator(`#${ids.transcript} li.${speaker} span:last-child`).allTextContents();
}

function status(page: Page): Promise<string | null> {
  return page.locator(`#${ids.callStatus}`).textContent();
}

function logged(started: TestServer, event: string): number {
  return started.logs.filter((entry) => entry.event === event).length;
}

function microphoneIsOn(page: Page): Promise<string | null> {
  return page.locator(`#${ids.microphone}`).getAttribute("aria-pressed");
}

function recognitionRuns(page: Page): Promise<boolean> {
  return page.evaluate<boolean>("window.recognitionStandIn.state.running");
}

/** Recognition loses its service in this many runs, one after the other. */
async function failRuns(page: Page, runs: number): Promise<void> {
  for (let run = 1; run <= runs; run += 1) {
    await expect.poll(() => recognitionRuns(page), WAIT).toBe(true);
    await page.evaluate('window.recognitionStandIn.fail("network")');
    await page.clock.runFor(NEXT_RUN_MS);
  }
}

/** As often as it takes for the page to give it up. */
async function failRecognition(page: Page): Promise<void> {
  await failRuns(page, 3);
  expect(await microphoneIsOn(page)).toBe("false");
}

beforeAll(async () => {
  built = await buildPageAndBrowser();
});

afterAll(async () => {
  await built.dispose();
});

afterEach(async () => {
  await context?.close();
  await line?.close();
  await server?.close();
  context = undefined;
  line = undefined;
  server = undefined;
});

describe("Given a call whose connection is cut", () => {
  describe("when messages are lost both ways, and the first return is cut too", () => {
    it("then each arrives once and in order, and the call goes on as before", async () => {
      const { page, server: started, line: network } = await openOverLine();
      const inCall = await status(page);
      await type(page, FIRST_LINE);
      await until(() => userTexts(started).length === 1);

      network.hold("toPage");
      started.agents[0]?.context.port.say("s1", SENTENCE);
      network.hold("both");
      await type(page, SECOND_LINE);
      network.cut();
      // The server gives the call back, and the page never hears of it.
      network.hold("toPage", { afterHandshake: true });
      await until(() => logged(started, "call_resumed") === 1);
      network.cut();
      network.flow();
      await pass(page, NEXT_ATTEMPT_MS);

      await until(() => started.agents[0]?.received.includes("speech_done:s1:true") === true);
      await expect.poll(() => status(page), WAIT).toBe(inCall);
      await type(page, THIRD_LINE);
      await until(() => userTexts(started).includes(THIRD_LINE));
      expect(userTexts(started)).toEqual([FIRST_LINE, SECOND_LINE, THIRD_LINE]);

      // Both sides still count right after a return that worked.
      network.hold("both");
      await type(page, FOURTH_LINE);
      network.cut();
      network.flow();
      await pass(page, NEXT_ATTEMPT_MS);
      await until(() => userTexts(started).includes(FOURTH_LINE));

      expect(userTexts(started)).toEqual([FIRST_LINE, SECOND_LINE, THIRD_LINE, FOURTH_LINE]);
      expect(await lines(page, "user")).toEqual(userTexts(started));
      expect(await lines(page, "agent")).toEqual([SENTENCE]);
      expect(
        started.agents[0]?.received.filter((entry) => entry.startsWith("speech_done:")),
      ).toHaveLength(1);
      expect(started.agents).toHaveLength(1);
      const [crm] = started.crmCalls;
      crm?.repaint(TINY_JPEG);
      await until(() => crm?.acks === 1);
      expect(await page.locator(`#${ids.frame}`).isVisible()).toBe(true);
    });
  });

  describe("when the network is away for 25 seconds and the user types meanwhile", () => {
    it("then the page keeps trying, and the line arrives once as one said without the news", async () => {
      const { page, server: started, line: network } = await openOverLine();
      const inCall = await status(page);
      const before = network.connections();

      network.down();
      await expect.poll(() => status(page), WAIT).not.toBe(inCall);
      started.agents[0]?.context.port.say("s1", SENTENCE);
      await type(page, FIRST_LINE);
      expect(await lines(page, "user")).toEqual([FIRST_LINE]);
      await pass(page, 25_000);
      expect(network.connections()).toBeGreaterThan(before + 2);
      expect(await status(page)).not.toBe(inCall);
      network.up();
      await pass(page, NEXT_ATTEMPT_MS);

      await expect.poll(() => status(page), WAIT).toBe(inCall);
      await expect.poll(() => lines(page, "agent"), WAIT).toEqual([SENTENCE]);
      await type(page, SECOND_LINE);
      await until(() => userTexts(started).includes(SECOND_LINE));
      expect(userTexts(started)).toEqual([FIRST_LINE, SECOND_LINE]);
      expect(started.agents[0]?.saidBehind).toEqual([true, false]);
      expect(started.agents).toHaveLength(1);
    });
  });

  describe("when the user says yes during the outage and the page is back before they are done", () => {
    it("then it counts as said without the news, and a yes after the return does not", async () => {
      const { page, server: started, line: network } = await openOverLine();
      const inCall = await status(page);
      network.down();
      await expect.poll(() => status(page), WAIT).not.toBe(inCall);
      started.agents[0]?.context.port.say("s1", SENTENCE);
      await hear(page, "yes", "interim");
      network.up();
      await pass(page, NEXT_ATTEMPT_MS);
      await expect.poll(() => lines(page, "agent"), WAIT).toEqual([SENTENCE]);
      expect(userTexts(started)).toEqual([]);

      await hear(page, "yes", "final");
      await pass(page, TURN_END_MS);
      await until(() => userTexts(started).length === 1);
      await hear(page, "yes", "interim");
      await hear(page, "yes", "final");
      await pass(page, TURN_END_MS);
      await until(() => userTexts(started).length === 2);

      expect(started.agents[0]?.saidBehind).toEqual([true, false]);
    });
  });

  describe("when the user types a line while the server's answer to the return is on its way", () => {
    it("then the line arrives once and in order", async () => {
      const { page, server: started, line: network } = await openOverLine();
      const inCall = await status(page);
      network.delay();
      network.cut();
      await until(() => logged(started, "call_resumed") === 1);

      await type(page, FIRST_LINE);
      network.flow();

      await expect.poll(() => status(page), WAIT).toBe(inCall);
      await type(page, SECOND_LINE);
      await until(() => userTexts(started).includes(SECOND_LINE));
      expect(userTexts(started)).toEqual([FIRST_LINE, SECOND_LINE]);
    });
  });

  describe("when the page is back", () => {
    it("then it stays on that connection, and notices when it goes silent too", async () => {
      const { page, server: started, line: network } = await openOverLine();
      const inCall = await status(page);
      network.cut();
      await until(() => logged(started, "call_resumed") === 1);
      await expect.poll(() => status(page), WAIT).toBe(inCall);
      const connections = network.connections();

      await pass(page, AFTER_AN_ATTEMPT_MS);
      expect(await status(page)).toBe(inCall);
      expect(network.connections()).toBe(connections);

      network.hold("both");
      await pass(page, NOTICED_MS);
      expect(await status(page)).not.toBe(inCall);
      await until(() => network.connections() > connections);
    });
  });

  describe("when the call ends on the server before the page is back", () => {
    it("then the page can start a new call at its next attempt", async () => {
      const { page, server: started, line: network } = await openOverLine();
      const inCall = await status(page);
      network.down();
      await expect.poll(() => status(page), WAIT).not.toBe(inCall);
      await until(() => logged(started, "call_kept") === 1);
      started.agents[0]?.context.requestEnd("idle");
      await until(() => logged(started, "call_closed") === 1);

      network.up();
      await pass(page, NEXT_ATTEMPT_MS);

      const panel = page.locator(`#${ids.startPanel}`);
      await expect.poll(() => panel.isVisible(), WAIT).toBe(true);
      expect(logged(started, "resume_refused")).toBe(1);
    });
  });

  describe("when the user ends the call before it is back", () => {
    it("then the page stops trying, and the next call starts empty", async () => {
      const { page, server: started, line: network } = await openOverLine();
      await type(page, FIRST_LINE);
      await until(() => userTexts(started).length === 1);
      const before = network.connections();
      network.down();
      await until(() => network.connections() > before);

      await page.locator(`#${ids.endCall}`).click();

      expect(await page.locator(`#${ids.startPanel}`).isVisible()).toBe(true);
      const attempts = network.connections();
      network.up();
      await pass(page, 10_000);
      expect(network.connections()).toBe(attempts);
      await startCall(page, started);
      await type(page, SECOND_LINE);
      await until(() => userTexts(started, 1).length > 0);
      expect(userTexts(started, 1)).toEqual([SECOND_LINE]);
      expect(await lines(page, "user")).toEqual([SECOND_LINE]);
    });
  });
});

describe("Given a call whose line can go silent without closing", () => {
  describe("when the server stops answering", () => {
    it("then the page notices within 12 seconds, and gives up an attempt that hangs too", async () => {
      const opened = await openOverLine();
      const { page, server: started, line: network } = opened;
      const inCall = await status(page);
      const before = network.connections();
      await answered(opened, 4);
      expect(network.connections()).toBe(before);

      network.hold("both");
      await pass(page, 8000);
      expect(await status(page)).toBe(inCall);
      expect(network.connections()).toBe(before);
      await pass(page, 4000);
      await until(() => network.connections() === before + 1);
      expect(await status(page)).not.toBe(inCall);
      network.flow();
      await pass(page, 5000);

      await expect.poll(() => status(page), WAIT).toBe(inCall);
      expect(network.connections()).toBe(before + 2);
      await type(page, FIRST_LINE);
      await until(() => userTexts(started).length > 0);
      expect(userTexts(started)).toEqual([FIRST_LINE]);
      expect(started.agents).toHaveLength(1);
    });
  });

  describe("when the browser reports that it is offline", () => {
    it("then the page leaves its connection at once, and the server keeps the call for it", async () => {
      const { page, server: started, line: network } = await openOverLine();
      const inCall = await status(page);
      const before = network.connections();
      // The old connection still works: the server must hear that the page leaves it to return.
      network.refuse();

      await page.evaluate('void window.dispatchEvent(new Event("offline"))');

      await until(() => network.connections() > before);
      await until(() => logged(started, "call_kept") === 1);
      network.up();
      await pass(page, NEXT_ATTEMPT_MS);
      await expect.poll(() => status(page), WAIT).toBe(inCall);
      await type(page, FIRST_LINE);
      await until(() => userTexts(started).length === 1);
      expect(started.agents).toHaveLength(1);
    });
  });
});

describe("Given the only call the server has a place for", () => {
  describe.each([
    { leaves: "closes the tab", leave: (page: Page) => page.close() },
    { leaves: "reloads the page", leave: (page: Page) => page.reload() },
  ])("when the user $leaves", ({ leave }) => {
    it("then the call ends at once, and a new one can start", async () => {
      const {
        page,
        server: started,
        line: network,
      } = await openOverLine({ environment: { MAX_CONCURRENT_CALLS: "1" } });

      await leave(page);

      await until(() => logged(started, "call_closed") === 1);
      expect(started.crmCalls[0]?.closed).toBe(true);
      expect(logged(started, "call_kept")).toBe(0);
      const next = page.isClosed() ? await page.context().newPage() : page;
      await next.goto(network.address);
      await startCall(next, started);
      expect(started.agents).toHaveLength(2);
    });
  });
});

describe("Given an outage that stops speech recognition too", () => {
  /** The page notices the outage only after 12 seconds of silence. */
  const failsBeforeNotice = async ({ page, line: network }: OpenPage) => {
    network.hold("both");
    await failRecognition(page);
    await pass(page, NOTICED_MS);
    network.flow();
    await pass(page, 5000);
  };
  const goesDown = async ({ page, line: network }: OpenPage) => {
    const inCall = await status(page);
    network.down();
    await expect.poll(() => status(page), WAIT).not.toBe(inCall);
  };
  const comesBack = async ({ page, line: network }: OpenPage) => {
    network.up();
    await pass(page, NEXT_ATTEMPT_MS);
  };

  it.each([
    {
      when: "it failed before the page noticed the outage",
      comesOn: true,
      outage: failsBeforeNotice,
    },
    {
      when: "it failed during the outage",
      comesOn: true,
      outage: async (opened: OpenPage) => {
        await goesDown(opened);
        await failRecognition(opened.page);
        await comesBack(opened);
      },
    },
    {
      when: "it failed twice during the outage and once more after it",
      comesOn: true,
      outage: async (opened: OpenPage) => {
        const inCall = await status(opened.page);
        await goesDown(opened);
        await failRuns(opened.page, 2);
        await comesBack(opened);
        await expect.poll(() => status(opened.page), WAIT).toBe(inCall);
        await failRuns(opened.page, 1);
      },
    },
    {
      when: "it failed 16 seconds before a short cut",
      comesOn: false,
      outage: async (opened: OpenPage) => {
        await failRecognition(opened.page);
        await answered(opened, ROUNDS_OF_16_S);
        opened.line.cut();
      },
    },
    {
      when: "the browser blocked the microphone during the outage",
      comesOn: false,
      outage: async (opened: OpenPage) => {
        await goesDown(opened);
        await expect.poll(() => recognitionRuns(opened.page), WAIT).toBe(true);
        await opened.page.evaluate('window.recognitionStandIn.fail("not-allowed")');
        await comesBack(opened);
      },
    },
    {
      when: "the user then turned the microphone on and off",
      comesOn: false,
      outage: async (opened: OpenPage) => {
        await goesDown(opened);
        await failRecognition(opened.page);
        const button = opened.page.locator(`#${ids.microphone}`);
        await button.click();
        await expect.poll(() => recognitionRuns(opened.page), WAIT).toBe(true);
        await button.click();
        await comesBack(opened);
      },
    },
  ])(
    "when $when, then the microphone is on after the return: $comesOn",
    async ({ comesOn, outage }) => {
      const opened = await openOverLine();
      const inCall = await status(opened.page);

      await outage(opened);

      await until(() => logged(opened.server, "call_resumed") === 1);
      await expect.poll(() => status(opened.page), WAIT).toBe(inCall);
      expect(await microphoneIsOn(opened.page)).toBe(String(comesOn));
      await expect.poll(() => recognitionRuns(opened.page), WAIT).toBe(comesOn);
    },
  );
});
