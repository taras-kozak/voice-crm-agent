import type { BrowserContext, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import type { KeyCheck } from "../server/model-api.ts";
import { pageLocators as ids } from "../client/locators.ts";
import { MAX_USER_TEXT, type EndReason } from "../server/protocol.ts";
import {
  GOODBYE_ID,
  hold,
  startTestServer,
  until,
  type TestServer,
  type TestServerOptions,
} from "../server/testing/harness.ts";
import { buildPageAndBrowser, PLAIN_HTTP_HOST, TINY_JPEG, type BuiltPage } from "./page-harness.ts";
import { NO_SPEECH_RECOGNITION, SPEECH_STAND_IN } from "./speech-stand-in.ts";

const ACCESS_CODE = "c0de-for-the-reviewers-2026";
const VISITOR_KEY = "sk-ant-visitor-key-for-this-test-only";
const GEMINI_KEY = "AIza-visitor-key-for-this-test-only";
const VIDEO_URL = "https://video.example.org/demo";
const MARKUP = "<img src=x onerror=alert(1)>";
/** Too short to be a key: the page must not send it. */
const MALFORMED_KEY = "sk-short";

/** The page's address in production: requests to it are answered from the test server. */
const HTTPS_ORIGIN = "https://voice.test";

/** Records the object URLs the page makes and releases, before any page script runs. */
const TRACK_OBJECT_URLS = `
  window.objectUrls = { created: [], revoked: [] };
  const create = URL.createObjectURL.bind(URL);
  const revoke = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = (blob) => {
    const url = create(blob);
    window.objectUrls.created.push(url);
    return url;
  };
  URL.revokeObjectURL = (url) => {
    window.objectUrls.revoked.push(url);
    revoke(url);
  };
`;

/** Lets a test stop frames from loading: while `stallFrames` is set, a new `src` is ignored. */
const STALL_FRAMES = `
  const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
  Object.defineProperty(HTMLImageElement.prototype, "src", {
    get: src.get,
    set(value) {
      if (window.stallFrames !== true) {
        src.set.call(this, value);
      }
    },
  });
`;

let built: BuiltPage;
let server: TestServer | undefined;
let context: BrowserContext | undefined;

interface PageOptions {
  /** The link's fragment, such as `#code=…`. */
  fragment?: string;
  viewport?: { width: number; height: number };
  initScript?: string;
  /** Open the page under this name instead of the loopback address. */
  host?: string;
}

/** Starts a server with these options and opens the page; `sockets` lists every WebSocket it opens. */
async function open(
  options: TestServerOptions = {},
  { fragment = "", viewport = { width: 1440, height: 900 }, initScript, host }: PageOptions = {},
): Promise<{ page: Page; server: TestServer; sockets: string[] }> {
  const started = await startTestServer({ ...options, publicDir: built.publicDir });
  server = started;
  context = await built.browser.newContext({ viewport });
  // These tests are about the page without a microphone; `voice.integration.spec.ts` has one.
  await context.addInitScript(SPEECH_STAND_IN + NO_SPEECH_RECOGNITION);
  if (initScript !== undefined) {
    await context.addInitScript(initScript);
  }
  const page = await context.newPage();
  const sockets: string[] = [];
  page.on("websocket", (socket) => {
    sockets.push(socket.url());
  });
  const address = host === undefined ? started.address : started.address.replace("127.0.0.1", host);
  await page.goto(`${address}/${fragment}`);
  return { page, server: started, sockets };
}

function $(page: Page, id: string) {
  return page.locator(`#${id}`);
}

/** Presses Start call and waits until both ends are in the call: the agent runs, the page heard `call_open`. */
async function startCall(page: Page, started: TestServer): Promise<void> {
  const call = started.agents.length;
  await $(page, ids.startCall).click();
  await until(() => started.agents[call]?.started === true);
  await untilListening(page);
}

async function untilListening(page: Page): Promise<void> {
  await pageUntil(page, `!document.getElementById(${JSON.stringify(ids.interrupt)}).disabled`);
}

/** The page turns Start call on again once a refused or failed start is over. */
async function untilStartCallWorks(page: Page): Promise<void> {
  await pageUntil(page, `!document.getElementById(${JSON.stringify(ids.startCall)}).disabled`);
}

/** Polls an expression in the page until it is true. The page's policy forbids `eval`, so no `waitForFunction`. */
async function pageUntil(page: Page, expression: string): Promise<void> {
  while ((await page.evaluate(expression)) !== true) {
    await new Promise((resolve) => {
      setTimeout(resolve, 10);
    });
  }
}

async function focusedId(page: Page): Promise<string> {
  return page.evaluate("document.activeElement.id");
}

/** True when no part of the element is outside its container, the window by default. */
async function isInside(page: Page, id: string, container?: string): Promise<boolean> {
  return page.evaluate(
    `(() => {
      const box = document.getElementById(${JSON.stringify(id)}).getBoundingClientRect();
      const around = ${
        container === undefined
          ? "{ left: 0, top: 0, right: innerWidth, bottom: innerHeight }"
          : `document.querySelector(${JSON.stringify(container)}).getBoundingClientRect()`
      };
      return box.left >= around.left && box.top >= around.top &&
        box.right <= around.right && box.bottom <= around.bottom;
    })()`,
  );
}

async function pageFitsWindow(page: Page): Promise<boolean> {
  return page.evaluate(
    "document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth",
  );
}

async function showFrame(
  page: Page,
  started: TestServer,
  jpeg: Buffer = TINY_JPEG,
): Promise<string | null> {
  const before = await $(page, ids.frame).getAttribute("src");
  started.crmCalls.at(-1)?.repaint(jpeg);
  await pageUntil(
    page,
    `(() => {
      const frame = document.getElementById(${JSON.stringify(ids.frame)});
      return frame.complete && frame.naturalWidth > 0 && frame.getAttribute("src") !== ${JSON.stringify(before)};
    })()`,
  );
  return $(page, ids.frame).getAttribute("src");
}

async function storedValues(page: Page): Promise<string> {
  return page.evaluate("JSON.stringify([{ ...localStorage }, { ...sessionStorage }])");
}

/** What the page says when this server refuses the call. Leaves no page and no server open. */
async function refusalText(options: TestServerOptions, key?: string): Promise<string | null> {
  const { page } = await open(options);
  if (key !== undefined) {
    await $(page, ids.ownKeyToggle).click();
    await $(page, ids.key).fill(key);
  }
  await $(page, ids.startCall).click();
  await $(page, ids.startMessage).waitFor({ state: "visible" });
  const text = await $(page, ids.startMessage).textContent();
  await closeAll();
  return text;
}

async function closeAll(): Promise<void> {
  await context?.close();
  await server?.close();
  context = undefined;
  server = undefined;
}

beforeAll(async () => {
  built = await buildPageAndBrowser();
});

afterAll(async () => {
  await built.dispose();
});

afterEach(closeAll);

describe("Given the page opened from the reviewers' link", () => {
  describe("when it has loaded", () => {
    it("then the code is gone from the address bar, nothing is stored, and no call is open", async () => {
      const {
        page,
        server: started,
        sockets,
      } = await open({ environment: { ACCESS_CODE } }, { fragment: `#code=${ACCESS_CODE}` });

      expect(page.url()).toBe(`${started.address}/`);
      expect(sockets).toEqual([]);
      expect(await storedValues(page)).not.toContain(ACCESS_CODE);
      expect(await $(page, ids.notice).isVisible()).toBe(true);
      expect(started.crmCalls).toHaveLength(0);
      expect(started.logs).toHaveLength(0);
    });
  });

  describe("when the user presses Start call", () => {
    it("then the call opens with the code and the CRM appears", async () => {
      const { page, server: started } = await open(
        { environment: { ACCESS_CODE } },
        { fragment: `#code=${ACCESS_CODE}` },
      );

      await startCall(page, started);

      await showFrame(page, started);
      expect(await $(page, ids.startPanel).isHidden()).toBe(true);
      expect(await $(page, ids.textInput).isEnabled()).toBe(true);
      expect(await storedValues(page)).not.toContain(ACCESS_CODE);
    });
  });
});

describe("Given the page opened from the reviewers' link and then moved to another fragment", () => {
  describe("when the new fragment carries no code", () => {
    it("then Start call still opens the call with the first code", async () => {
      const { page, server: started } = await open(
        { environment: { ACCESS_CODE } },
        { fragment: `#code=${ACCESS_CODE}` },
      );

      await page.goto(`${started.address}/#transcript`);

      await startCall(page, started);
      expect(await $(page, ids.startPanel).isHidden()).toBe(true);
    });
  });
});

describe("Given the page opened from a link without the code", () => {
  describe("when the user presses Start call", () => {
    it("then the page says why the call cannot start and opens no field for a key", async () => {
      const { page, server: started } = await open({ environment: { ACCESS_CODE } });
      const beforeCall = await page.getByRole("status").textContent();

      await $(page, ids.startCall).click();

      await page.getByRole("alert").waitFor();
      await untilStartCallWorks(page);
      expect(await $(page, ids.callStatus).textContent()).toBe(beforeCall);
      expect(await $(page, ids.key).isVisible()).toBe(false);
      expect(await $(page, ids.startPanel).isVisible()).toBe(true);
      expect(started.crmCalls).toHaveLength(0);
    });
  });

  describe("when the user then pastes the full link into the same tab", () => {
    it("then the code leaves the address bar and Start call opens the call", async () => {
      const { page, server: started } = await open({ environment: { ACCESS_CODE } });
      await $(page, ids.startCall).click();
      await $(page, ids.startMessage).waitFor({ state: "visible" });

      // Only the fragment differs, so the browser does not load the page again.
      await page.goto(`${started.address}/#code=${ACCESS_CODE}`);

      await pageUntil(page, `location.hash === ""`);
      expect(await $(page, ids.startMessage).isHidden()).toBe(true);
      await startCall(page, started);
      expect(await $(page, ids.startPanel).isHidden()).toBe(true);
    });
  });
});

describe("Given servers that refuse a call for different reasons", () => {
  describe("when the user presses Start call on each", () => {
    it("then every reason has a message of its own", async () => {
      const messages = [
        await refusalText({ environment: { ACCESS_CODE } }),
        await refusalText({ config: { maxConcurrentCalls: 0 } }),
        await refusalText({ hasServerCredential: false }),
        await refusalText({ keyCheck: () => "rejected" }, VISITOR_KEY),
        await refusalText({ budgetSpent: true }),
      ];

      expect(new Set(messages).size).toBe(messages.length);
    });
  });
});

describe("Given the page opened over plain HTTP from another host", () => {
  describe.each([
    { title: "with the code in the link", fragment: `#code=${ACCESS_CODE}`, key: "" },
    { title: "with the user's own key only", fragment: "", key: VISITOR_KEY },
    { title: "without a code or a key", fragment: "", key: "" },
  ])("when the user presses Start call $title", ({ fragment, key }) => {
    it("then the page says why, sends nothing and opens no connection", async () => {
      const {
        page,
        server: started,
        sockets,
      } = await open({ environment: { ACCESS_CODE } }, { fragment, host: PLAIN_HTTP_HOST });
      if (key !== "") {
        await $(page, ids.ownKeyToggle).click();
        await $(page, ids.key).fill(key);
      }

      await $(page, ids.startCall).click();

      await $(page, ids.startMessage).waitFor({ state: "visible" });
      expect(sockets).toEqual([]);
      expect(started.logs).toHaveLength(0);
    });
  });
});

describe("Given the page served over HTTPS", () => {
  describe("when the user presses Start call", () => {
    it("then the call opens over an encrypted socket on the same host, with the link's code", async () => {
      const started = await startTestServer({ publicDir: built.publicDir });
      server = started;
      context = await built.browser.newContext();
      await context.route(`${HTTPS_ORIGIN}/**`, async (route) => {
        const { pathname } = new URL(route.request().url());
        await route.fulfill({ response: await route.fetch({ url: started.address + pathname }) });
      });
      const sent: { url: string; message: unknown }[] = [];
      await context.routeWebSocket(/./, (socket) => {
        socket.onMessage((data) => {
          sent.push({ url: socket.url(), message: JSON.parse(data.toString()) });
        });
      });
      const page = await context.newPage();
      await page.goto(`${HTTPS_ORIGIN}/#code=${ACCESS_CODE}`);

      await $(page, ids.startCall).click();

      await until(() => sent.length > 0);
      expect(sent).toEqual([
        { url: "wss://voice.test/ws", message: { type: "start_call", code: ACCESS_CODE } },
      ]);
    });
  });
});

describe("Given a call whose CRM is still opening", () => {
  describe("when the server has started the call but does not listen yet", () => {
    it("then typing and Interrupt wait, while End call already ends it", async () => {
      const screen = hold();
      const { page, server: started } = await open({ screenStart: screen.wait });
      await $(page, ids.startCall).click();
      await until(() => started.crmCalls[0]?.screenRequested === true);
      await pageUntil(page, `!document.getElementById(${JSON.stringify(ids.endCall)}).disabled`);

      expect(await $(page, ids.textInput).isDisabled()).toBe(true);
      expect(await $(page, ids.interrupt).isDisabled()).toBe(true);
      await $(page, ids.endCall).click();
      await $(page, ids.startPanel).waitFor({ state: "visible" });
      screen.release();
      await until(() => started.crmCalls[0]?.closed === true);
    });
  });
});

describe("Given a call whose CRM is on screen before the server listens", () => {
  describe("when the server starts to listen", () => {
    it("then the status changes at that moment, not with the first frame", async () => {
      const check = hold();
      const screen = hold();
      const { page, server: started } = await open({
        screenStart: screen.wait,
        keyCheck: () => check.wait.then(() => "ok" as const),
      });
      await $(page, ids.ownKeyToggle).click();
      await $(page, ids.key).fill(VISITOR_KEY);
      await $(page, ids.startCall).click();
      const connecting = await $(page, ids.callStatus).textContent();
      check.release();
      await until(() => started.crmCalls[0]?.screenRequested === true);
      await pageUntil(page, `!document.getElementById(${JSON.stringify(ids.endCall)}).disabled`);
      const opening = await $(page, ids.callStatus).textContent();
      expect(opening).not.toBe(connecting);

      await showFrame(page, started);
      expect(await $(page, ids.callStatus).textContent()).toBe(opening);
      screen.release();

      await untilListening(page);
      expect(await $(page, ids.callStatus).textContent()).not.toBe(opening);
    });
  });
});

describe("Given the user typing before the server listens", () => {
  describe("when a space and Enter arrive while the CRM opens", () => {
    it("then they do not end the call", async () => {
      const screen = hold();
      const { page, server: started } = await open({ screenStart: screen.wait });
      await $(page, ids.startCall).click();
      await pageUntil(page, `!document.getElementById(${JSON.stringify(ids.endCall)}).disabled`);

      expect(await focusedId(page)).toBe(ids.callStatus);
      await page.keyboard.press("Space");
      await page.keyboard.press("Enter");
      screen.release();

      await untilListening(page);
      expect(started.crmCalls).toHaveLength(1);
      expect(started.crmCalls[0]?.closed).toBe(false);
    });
  });
});

describe("Given a server that is gone by the time the user presses Start call", () => {
  describe("when the user presses Start call", () => {
    it("then the page says the call could not start and Start call works again", async () => {
      const { page, server: started } = await open();
      await started.close();
      server = undefined;

      await $(page, ids.startCall).click();

      await $(page, ids.startMessage).waitFor({ state: "visible" });
      expect(await $(page, ids.startCall).isEnabled()).toBe(true);
    });
  });
});

describe("Given a call whose agent cannot be started", () => {
  describe("when the server fails the call after it started", () => {
    it("then the call ends and the server's reason stays on screen", async () => {
      const { page } = await open({
        createAgent: () => {
          throw new Error("The model is not available.");
        },
      });

      await $(page, ids.startCall).click();

      await $(page, ids.startMessage).waitFor({ state: "visible" });
      expect(await $(page, ids.startPanel).isVisible()).toBe(true);
      expect(await $(page, ids.textInput).isDisabled()).toBe(true);
    });
  });
});

describe("Given every place for a call is taken", () => {
  describe("when the user presses Start call, and again once the other call has closed", () => {
    it("then the page first says why, without asking for a key, and then opens the call", async () => {
      const { page, server: started } = await open({ environment: { MAX_CONCURRENT_CALLS: "1" } });
      const other = await started.connect();
      other.send({ type: "start_call" });
      await other.next("call_open");

      await $(page, ids.startCall).click();

      await $(page, ids.startMessage).waitFor({ state: "visible" });
      expect(await $(page, ids.key).isVisible()).toBe(false);
      other.close();
      // The refused connection and the other call: the place is free once both are closed.
      await until(() => started.logs.filter(({ event }) => event === "call_closed").length === 2);
      await startCall(page, started);
    });
  });
});

describe("Given an agent that says goodbye", () => {
  describe("when the server ends the call", () => {
    it("then the goodbye is in the transcript and the call ends once the page has spoken it", async () => {
      // The server's own limit on a goodbye is far beyond this test's timeout.
      const { page, server: started } = await open({
        agentSaysGoodbye: true,
        goodbyeTimeoutMs: 60_000,
      });
      await startCall(page, started);

      started.agents[0]?.context.requestEnd("turns");

      await $(page, ids.startPanel).waitFor({ state: "visible" });
      expect(await $(page, ids.transcript).locator("li.agent").count()).toBe(1);
      expect(started.agents[0]?.received).toEqual([`speech_done:${GOODBYE_ID}:true`]);
    });
  });
});

describe("Given a call in progress", () => {
  describe.each([
    { title: "1440 px wide", viewport: { width: 1440, height: 900 } },
    { title: "as narrow as a phone", viewport: { width: 390, height: 844 } },
  ])("when the window is $title", ({ viewport }) => {
    it("then the CRM view, the transcript and the controls show without scrolling", async () => {
      const { page, server: started } = await open({}, { viewport });
      await startCall(page, started);
      // As large as the window, so larger than the panel it is shown in.
      await showFrame(page, started, await page.screenshot({ type: "jpeg" }));

      const outOfSight: string[] = [];
      for (const id of [
        ids.frame,
        ids.transcript,
        ids.microphone,
        ids.microphoneReason,
        ids.textInput,
        ids.interrupt,
        ids.endCall,
      ]) {
        if (!(await $(page, id).isVisible()) || !(await isInside(page, id))) {
          outOfSight.push(id);
        }
      }

      expect(outOfSight).toEqual([]);
      expect(await isInside(page, ids.frame, "section.screen")).toBe(true);
      expect(await pageFitsWindow(page)).toBe(true);
    });
  });

  describe("when the CRM repaints after the page showed a frame", () => {
    it("then the page shows the newer frame", async () => {
      const { page, server: started } = await open();
      await startCall(page, started);
      const first = await showFrame(page, started);

      const second = await showFrame(page, started);

      expect(second).not.toBe(first);
    });
  });

  describe("when a frame arrives that is not an image", () => {
    it("then the next frame still appears", async () => {
      const { page, server: started } = await open();
      await startCall(page, started);

      started.crmCalls[0]?.repaint("not a jpeg");

      await showFrame(page, started);
      expect(await $(page, ids.frame).isVisible()).toBe(true);
    });
  });

  describe("when frames follow each other and the call ends", () => {
    it("then each frame's memory is released once the next is on screen, the last at the end", async () => {
      const { page, server: started } = await open({}, { initScript: TRACK_OBJECT_URLS });
      await startCall(page, started);
      const first = await showFrame(page, started);

      await showFrame(page, started);
      await pageUntil(page, `window.objectUrls.revoked.includes(${JSON.stringify(first)})`);
      await $(page, ids.endCall).click();

      const urls = await page.evaluate<{ created: string[]; revoked: string[] }>(
        "window.objectUrls",
      );
      expect(urls.created).toHaveLength(2);
      expect([...urls.revoked].sort()).toEqual([...urls.created].sort());
    });
  });

  describe("when the call ends while a frame is still loading", () => {
    it("then that frame was not confirmed, and its memory and that of the one on screen is released", async () => {
      const { page, server: started } = await open(
        {},
        { initScript: TRACK_OBJECT_URLS + STALL_FRAMES },
      );
      await startCall(page, started);
      await showFrame(page, started);
      await until(() => started.crmCalls[0]?.acks === 1);
      await page.evaluate("window.stallFrames = true");
      started.crmCalls[0]?.repaint(TINY_JPEG);
      await pageUntil(page, "window.objectUrls.created.length === 2");
      // A confirmation sent too early would reach the server before this line.
      await $(page, ids.textInput).fill("done");
      await $(page, ids.textInput).press("Enter");
      await until(() => started.agents[0]?.received.includes("user_text:done") === true);
      expect(started.crmCalls[0]?.acks).toBe(1);

      await $(page, ids.endCall).click();

      expect(
        await page.evaluate(
          "window.objectUrls.created.every((url) => window.objectUrls.revoked.includes(url))",
        ),
      ).toBe(true);
    });
  });

  describe("when the server ends it for one reason and the next call for another", () => {
    it("then each transcript gets one line about the end, and the two lines differ", async () => {
      const { page, server: started } = await open();
      const endWith = async (reason: EndReason) => {
        await startCall(page, started);
        started.agents.at(-1)?.context.requestEnd(reason);
        await $(page, ids.startPanel).waitFor({ state: "visible" });
        return $(page, ids.transcript).locator("li.system").allTextContents();
      };

      const idle = await endWith("idle");
      const duration = await endWith("duration");

      expect(idle).toHaveLength(1);
      expect(duration).toHaveLength(1);
      expect(duration).not.toEqual(idle);
    });
  });

  describe("when the connection to the server is lost", () => {
    it("then the transcript says so, unlike after End call, and Start call works again", async () => {
      const { page, server: started } = await open();
      const endings = $(page, ids.transcript).locator("li.system");
      await startCall(page, started);
      await $(page, ids.endCall).click();
      const endedByUser = await endings.allTextContents();
      await startCall(page, started);

      await started.close();
      server = undefined;

      await $(page, ids.startPanel).waitFor({ state: "visible" });
      expect(await endings.count()).toBe(1);
      expect(await endings.allTextContents()).not.toEqual(endedByUser);
      expect(await $(page, ids.startCall).isEnabled()).toBe(true);
    });
  });

  describe("when the user and the agent say the same words", () => {
    it("then the text of each line tells who spoke", async () => {
      const { page, server: started } = await open();
      await startCall(page, started);
      const words = "Anna Kovalenko";
      await $(page, ids.textInput).fill(words);
      await $(page, ids.textInput).press("Enter");

      started.agents[0]?.context.port.say("s1", words);

      await $(page, ids.transcript).locator("li.agent").waitFor();
      const [typed, said] = await $(page, ids.transcript).locator("li").allTextContents();
      expect(typed).toContain(words);
      expect(said).toContain(words);
      expect(said).not.toBe(typed);
    });
  });

  describe("when the agent says a sentence", () => {
    it("then the transcript shows it in a live region and the server learns it was spoken", async () => {
      const { page, server: started } = await open();
      await startCall(page, started);
      const sentence = "I'm opening the Contacts list.";

      started.agents[0]?.context.port.say("s1", sentence);

      await $(page, ids.transcript).getByText(sentence).waitFor();
      expect(await $(page, ids.transcript).getAttribute("aria-live")).toBe("polite");
      await until(() => started.agents[0]?.received.includes("speech_done:s1:true") === true);
    });
  });

  describe("when an action line carries markup from the CRM", () => {
    it("then the characters are shown as text and no element is made from them", async () => {
      const { page, server: started } = await open();
      await startCall(page, started);

      started.agents[0]?.context.port.action(`Linked the account ${MARKUP}`);

      await $(page, ids.transcript).getByText(MARKUP).waitFor();
      expect(await $(page, ids.transcript).locator("img").count()).toBe(0);
    });
  });

  describe("when the transcript grows longer than its panel", () => {
    it("then the newest line is in view and the page does not grow past the window", async () => {
      const { page, server: started } = await open();
      await startCall(page, started);
      const lines = 60;

      for (let line = 1; line <= lines; line += 2) {
        started.agents[0]?.context.port.action(`Step ${line}`);
        started.agents[0]?.context.port.say(`s${line}`, `Step ${line} is done.`);
      }

      await $(page, ids.transcript)
        .locator("li")
        .nth(lines - 1)
        .waitFor();
      const edges = await page.evaluate<Record<"newest" | "panel" | "endCallTop", number>>(
        `(() => {
          const panel = document.getElementById(${JSON.stringify(ids.transcript)});
          const endCall = document.getElementById(${JSON.stringify(ids.endCall)});
          return {
            newest: panel.lastElementChild.getBoundingClientRect().bottom,
            panel: panel.getBoundingClientRect().bottom,
            endCallTop: endCall.getBoundingClientRect().top,
          };
        })()`,
      );
      // A scroll position is a whole number of pixels, a line's height is not.
      expect(edges.newest).toBeLessThanOrEqual(edges.panel + 1);
      expect(edges.newest).toBeLessThanOrEqual(edges.endCallTop);
      expect(await isInside(page, ids.endCall)).toBe(true);
      expect(await pageFitsWindow(page)).toBe(true);
    });
  });

  describe("when the user presses Enter on an empty and a blank input, then types a line", () => {
    it("then the server receives only that line and the transcript shows it as the user's", async () => {
      const { page, server: started } = await open();
      await startCall(page, started);
      const line = "Create a contact called Anna Kovalenko";

      for (const typed of ["", "  ", line]) {
        await $(page, ids.textInput).fill(typed);
        await $(page, ids.textInput).press("Enter");
      }

      await until(() => started.agents[0]?.received.includes(`user_text:${line}`) === true);
      expect(started.agents[0]?.received).toEqual([`user_text:${line}`]);
      const shown = await $(page, ids.transcript).locator("li.user").allTextContents();
      expect(shown).toEqual([expect.stringContaining(line)]);
      expect(await $(page, ids.textInput).inputValue()).toBe("");
    });
  });

  describe("when the user enters a line longer than the server takes", () => {
    it("then the server receives exactly what the transcript shows", async () => {
      const { page, server: started } = await open();
      await startCall(page, started);
      await $(page, ids.textInput).focus();

      await page.keyboard.insertText("a".repeat(MAX_USER_TEXT + 1));
      await page.keyboard.press("Enter");

      await until(() => started.agents[0]?.received.length === 1);
      const shown = await $(page, ids.transcript).locator("li.user > span").last().textContent();
      expect(started.agents[0]?.received).toEqual([`user_text:${shown}`]);
    });
  });

  describe.each([
    { title: "presses Escape", act: (page: Page) => page.keyboard.press("Escape") },
    { title: "presses Interrupt", act: (page: Page) => $(page, ids.interrupt).click() },
  ])("when the user $title", ({ act }) => {
    it("then the server receives an interrupt", async () => {
      const { page, server: started } = await open();
      await startCall(page, started);

      await act(page);

      await until(
        () => started.agents[0]?.received.some((entry) => entry.startsWith("interrupt:")) === true,
      );
    });
  });

  describe("when the user holds Escape down", () => {
    it("then the server receives one interrupt, not one per repeat", async () => {
      const { page, server: started } = await open();
      await startCall(page, started);

      await page.keyboard.down("Escape");
      await page.keyboard.down("Escape");
      await page.keyboard.up("Escape");
      await $(page, ids.textInput).fill("done");
      await $(page, ids.textInput).press("Enter");

      await until(() => started.agents[0]?.received.includes("user_text:done") === true);
      const interrupts = started.agents[0]?.received.filter((entry) =>
        entry.startsWith("interrupt:"),
      );
      expect(interrupts).toHaveLength(1);
    });
  });

  describe("when the user presses Escape to cancel a text composition", () => {
    it("then the server receives no interrupt", async () => {
      const { page, server: started } = await open();
      await startCall(page, started);
      await $(page, ids.textInput).focus();
      const devtools = await page.context().newCDPSession(page);
      await devtools.send("Input.imeSetComposition", {
        text: "に",
        selectionStart: 1,
        selectionEnd: 1,
      });

      await page.keyboard.press("Escape");
      await $(page, ids.textInput).fill("done");
      await $(page, ids.textInput).press("Enter");

      await until(() => started.agents[0]?.received.includes("user_text:done") === true);
      expect(started.agents[0]?.received).toEqual(["user_text:done"]);
    });
  });

  describe("when the server ends the call and the agent still says goodbye", () => {
    it("then typing and Interrupt are off, a line still being typed presses nothing, and End call works", async () => {
      // A goodbye that takes its time: it lasts until the page closes the connection.
      const { page, server: started } = await open({
        createAgent: (agentContext) => ({
          start: () => undefined,
          userText: () => {
            agentContext.requestEnd("turns");
          },
          interrupt: () => undefined,
          activity: () => undefined,
          speechDone: () => undefined,
          end: () => hold().wait,
          close: () => undefined,
        }),
      });
      await $(page, ids.startCall).click();
      await untilListening(page);
      const listening = await $(page, ids.callStatus).textContent();
      await $(page, ids.textInput).fill("The last turn");
      await $(page, ids.textInput).press("Enter");

      await pageUntil(page, `document.getElementById(${JSON.stringify(ids.textInput)}).disabled`);

      expect(await $(page, ids.interrupt).isDisabled()).toBe(true);
      expect(await $(page, ids.callStatus).textContent()).not.toBe(listening);
      expect(await focusedId(page)).toBe(ids.callStatus);
      await page.keyboard.press("Space");
      await page.keyboard.press("Enter");
      expect(await $(page, ids.startPanel).isHidden()).toBe(true);
      await $(page, ids.endCall).click();
      await until(() => started.crmCalls[0]?.closed === true);
    });
  });

  describe("when the goodbye starts while focus is on End call", () => {
    it("then focus stays there", async () => {
      const { page, server: started } = await open();
      await startCall(page, started);
      const agent = started.agents[0]!;
      // A goodbye that lasts until the page closes the connection.
      agent.end = () => hold().wait;
      await $(page, ids.endCall).focus();

      agent.context.requestEnd("turns");

      await pageUntil(page, `document.getElementById(${JSON.stringify(ids.textInput)}).disabled`);
      expect(await focusedId(page)).toBe(ids.endCall);
    });
  });

  describe("when the user presses End call with Enter and keeps the key down", () => {
    it("then the repeats start no new call", async () => {
      const { page, server: started } = await open();
      await startCall(page, started);
      await $(page, ids.endCall).focus();

      await page.keyboard.down("Enter");
      expect(await focusedId(page)).toBe(ids.startCall);
      await page.keyboard.down("Enter");
      await page.keyboard.down("Enter");
      await page.keyboard.up("Enter");

      // Start call turns itself off when it is pressed.
      expect(await $(page, ids.startCall).isEnabled()).toBe(true);
      expect(started.crmCalls).toHaveLength(1);
    });
  });

  describe("when the server has ended the call and the user is still typing", () => {
    it("then the keys start no new call", async () => {
      const { page, server: started } = await open();
      await startCall(page, started);
      await $(page, ids.textInput).pressSequentially("Her name");

      started.agents[0]?.context.requestEnd("idle");
      await $(page, ids.startPanel).waitFor({ state: "visible" });
      await page.keyboard.press("Space");
      await page.keyboard.press("Enter");

      // Start call turns itself off when it is pressed.
      expect(await $(page, ids.startCall).isEnabled()).toBe(true);
      expect(await focusedId(page)).toBe(ids.callStatus);
      expect(started.crmCalls).toHaveLength(1);
    });
  });

  describe("when the user presses End call", () => {
    it("then the call closes on the server, the CRM view and the controls are off and focus is on Start call", async () => {
      const { page, server: started } = await open();
      await startCall(page, started);
      await showFrame(page, started);
      const listening = await $(page, ids.callStatus).textContent();

      await $(page, ids.endCall).click();

      await until(() => started.crmCalls[0]?.closed === true);
      expect(started.agents[0]?.endedFor).toBe("user");
      expect(await $(page, ids.callStatus).textContent()).not.toBe(listening);
      expect(await $(page, ids.frame).isHidden()).toBe(true);
      expect(await $(page, ids.textInput).isDisabled()).toBe(true);
      expect(await $(page, ids.endCall).isDisabled()).toBe(true);
      expect(await $(page, ids.startPanel).isVisible()).toBe(true);
      expect(await focusedId(page)).toBe(ids.startCall);
    });
  });

  describe("when the user ends the call and starts the next one at once", () => {
    it("then the new call opens and stays open", async () => {
      const { page, server: started } = await open();
      await startCall(page, started);

      // Both clicks in one task: the ended call's socket closes while the next one opens.
      await page.evaluate(
        `document.getElementById(${JSON.stringify(ids.endCall)}).click();
         document.getElementById(${JSON.stringify(ids.startCall)}).click();`,
      );

      await until(() => started.agents[1]?.started === true);
      await until(() => started.crmCalls[0]?.closed === true);
      await untilListening(page);
      expect(started.crmCalls[1]?.closed).toBe(false);
      expect(await $(page, ids.textInput).isEnabled()).toBe(true);
    });
  });

  describe("when the user starts a second call after the first ended", () => {
    it("then the transcript holds only the new call's lines and the text input is empty", async () => {
      const { page, server: started } = await open();
      await startCall(page, started);
      const sentence = "I'm opening the Contacts list.";
      started.agents[0]?.context.port.say("s1", sentence);
      await $(page, ids.transcript).getByText(sentence).waitFor();
      await $(page, ids.textInput).fill("Half a li");
      await $(page, ids.endCall).click();

      await startCall(page, started);

      expect(await $(page, ids.textInput).inputValue()).toBe("");
      expect(await $(page, ids.transcript).locator("li").count()).toBe(0);
    });
  });

  describe("when the user moves through the page with Tab", () => {
    it("then focus starts in the text input and every control is reached, in the order it appears", async () => {
      const { page, server: started } = await open();
      await startCall(page, started);
      await pageUntil(page, `document.activeElement.id === ${JSON.stringify(ids.textInput)}`);
      const reached: string[] = [];

      for (let presses = 0; presses < 3; presses += 1) {
        await page.keyboard.press("Tab");
        reached.push(await focusedId(page));
      }

      // The microphone is off in this build, so it holds no focus.
      expect(reached).toEqual([ids.sendText, ids.interrupt, ids.endCall]);
    });
  });
});

describe("Given a server without a credential of its own", () => {
  describe("when the user presses Start call", () => {
    it("then the field for their own key appears, as a password field with its notice", async () => {
      const { page } = await open({ hasServerCredential: false });

      await $(page, ids.startCall).click();

      await $(page, ids.key).waitFor({ state: "visible" });
      expect(await $(page, ids.key).getAttribute("type")).toBe("password");
      expect(await $(page, ids.keyNotice).isVisible()).toBe(true);
      await pageUntil(page, `document.activeElement.id === ${JSON.stringify(ids.key)}`);
    });
  });

  describe("when the user enters a key its API refuses", () => {
    it("then the page says so and keeps the key in the open field, still masked", async () => {
      const { page, server: started } = await open({
        hasServerCredential: false,
        keyCheck: () => "rejected",
      });
      await $(page, ids.ownKeyToggle).click();
      await $(page, ids.key).fill(VISITOR_KEY);

      await $(page, ids.startCall).click();

      await $(page, ids.startMessage).waitFor({ state: "visible" });
      expect(await $(page, ids.key).isVisible()).toBe(true);
      expect(await $(page, ids.key).getAttribute("type")).toBe("password");
      expect(await $(page, ids.key).getAttribute("aria-invalid")).toBe("true");
      expect(started.crmCalls).toHaveLength(0);
      await $(page, ids.key).press("End");
      await $(page, ids.key).pressSequentially("x");
      expect(await $(page, ids.key).inputValue()).toBe(`${VISITOR_KEY}x`);
      expect(await $(page, ids.startMessage).isVisible()).toBe(false);
      expect(await $(page, ids.key).getAttribute("aria-invalid")).toBeNull();
    });
  });

  describe("when the user's key cannot be checked because its API does not answer", () => {
    it("then the page says why no call started, without blaming the key, and Start call works again", async () => {
      const { page, server: started } = await open({ keyCheck: () => "unreachable" });
      await $(page, ids.ownKeyToggle).click();
      await $(page, ids.key).fill(VISITOR_KEY);

      await $(page, ids.startCall).click();

      await $(page, ids.startMessage).waitFor({ state: "visible" });
      await untilStartCallWorks(page);
      expect(await $(page, ids.startMessage).isVisible()).toBe(true);
      expect(await $(page, ids.key).getAttribute("aria-invalid")).toBeNull();
      expect(started.crmCalls).toHaveLength(0);
    });
  });

  describe("when a refused key is tried again and its API does not answer", () => {
    it("then the field is no longer marked, and what the page says stays while the key is edited, the provider switched and the field closed", async () => {
      const checks: KeyCheck[] = ["rejected", "unreachable"];
      const { page } = await open({ keyCheck: () => checks.shift() ?? "ok" });
      await $(page, ids.ownKeyToggle).click();
      await $(page, ids.key).fill(VISITOR_KEY);
      await $(page, ids.startCall).click();
      await $(page, ids.startMessage).waitFor({ state: "visible" });
      const refusal = await $(page, ids.startMessage).textContent();
      await untilStartCallWorks(page);

      await $(page, ids.startCall).click();
      await untilStartCallWorks(page);
      const unanswered = await $(page, ids.startMessage).textContent();

      expect(unanswered).not.toBe(refusal);
      expect(await $(page, ids.key).getAttribute("aria-invalid")).toBeNull();
      await $(page, ids.key).press("End");
      await $(page, ids.key).pressSequentially("x");
      expect(await $(page, ids.startMessage).textContent()).toBe(unanswered);
      await $(page, ids.providerGemini).check();
      expect(await $(page, ids.startMessage).textContent()).toBe(unanswered);
      await $(page, ids.ownKeyToggle).click();
      expect(await $(page, ids.startMessage).isVisible()).toBe(true);
      expect(await $(page, ids.startMessage).textContent()).toBe(unanswered);
    });
  });

  describe("when the user enters something that cannot be a key", () => {
    it("then the page says so at once, keeps the field open and opens no connection", async () => {
      const { page, sockets } = await open({ hasServerCredential: false });
      await $(page, ids.ownKeyToggle).click();
      await $(page, ids.key).fill(MALFORMED_KEY);

      await $(page, ids.startCall).click();

      await $(page, ids.startMessage).waitFor({ state: "visible", timeout: 1000 });
      expect(await $(page, ids.key).isVisible()).toBe(true);
      expect(await $(page, ids.startCall).isEnabled()).toBe(true);
      expect(await $(page, ids.key).getAttribute("aria-invalid")).toBe("true");
      expect(await focusedId(page)).toBe(ids.key);
      expect(sockets).toEqual([]);
    });
  });

  describe("when the user chooses Gemini and enters a key for it", () => {
    it("then the page shows what a Gemini key means, and the call runs on that key at Gemini", async () => {
      const { page, server: started } = await open({ hasServerCredential: false });
      await $(page, ids.ownKeyToggle).click();
      expect(await $(page, ids.geminiNotice).isVisible()).toBe(false);

      await $(page, ids.providerGemini).check();
      expect(await $(page, ids.geminiNotice).isVisible()).toBe(true);
      expect(await $(page, ids.claudeNotice).isVisible()).toBe(false);
      expect(await $(page, ids.providerGemini).getAttribute("aria-describedby")).toBe(
        ids.geminiNotice,
      );
      await $(page, ids.key).fill(GEMINI_KEY);
      await startCall(page, started);

      expect(started.agents[0]?.context.visitorKey).toEqual({
        provider: "gemini",
        key: GEMINI_KEY,
      });
    });
  });

  describe.each([
    { title: "a Claude key while Gemini is chosen", choice: ids.providerGemini, key: VISITOR_KEY },
    { title: "a Gemini key while Claude is chosen", choice: ids.providerClaude, key: GEMINI_KEY },
    {
      title: "a new Gemini key while Claude is chosen",
      choice: ids.providerClaude,
      key: "AQ.visitor-key-for-this-test-only",
    },
  ])("when the user enters $title", ({ choice, key }) => {
    it("then the key never leaves the page, which marks the field", async () => {
      const { page, sockets } = await open({ hasServerCredential: false });
      await $(page, ids.ownKeyToggle).click();
      await $(page, choice).check();
      await $(page, ids.key).fill(key);

      await $(page, ids.startCall).click();

      await $(page, ids.startMessage).waitFor({ state: "visible", timeout: 1000 });
      expect(await $(page, ids.key).getAttribute("aria-invalid")).toBe("true");
      expect(sockets).toEqual([]);
    });
  });

  describe("when the user enters each kind of key that cannot be right", () => {
    it("then the page tells them apart: a key of the other provider either way, and no key at all", async () => {
      const { page } = await open({ hasServerCredential: false });
      await $(page, ids.ownKeyToggle).click();
      const remarkOn = async (choice: string, key: string) => {
        await $(page, choice).check();
        await $(page, ids.key).fill(key);
        await $(page, ids.startCall).click();
        await $(page, ids.startMessage).waitFor({ state: "visible" });
        return (await $(page, ids.startMessage).textContent()) ?? "";
      };

      const claudeKey = await remarkOn(ids.providerGemini, VISITOR_KEY);
      const geminiKey = await remarkOn(ids.providerClaude, GEMINI_KEY);
      const noKey = await remarkOn(ids.providerClaude, MALFORMED_KEY);

      expect(new Set([claudeKey, geminiKey, noKey]).size).toBe(3);
      // Each names first whose key it is.
      expect(claudeKey.indexOf("Claude")).toBeLessThan(claudeKey.indexOf("Gemini"));
      expect(geminiKey.indexOf("Gemini")).toBeLessThan(geminiKey.indexOf("Claude"));
    });
  });

  describe("when the user closes the field after the page refused the key in it", () => {
    it("then the page takes back what it said about that key", async () => {
      const { page } = await open({ hasServerCredential: false });
      await $(page, ids.ownKeyToggle).click();
      await $(page, ids.key).fill(GEMINI_KEY);
      await $(page, ids.startCall).click();
      await $(page, ids.startMessage).waitFor({ state: "visible" });

      await $(page, ids.ownKeyToggle).click();

      expect(await $(page, ids.startMessage).isVisible()).toBe(false);
    });
  });

  describe("when the user then chooses the provider the key belongs to", () => {
    it("then the page takes back what it said, and the call starts on the same key", async () => {
      const { page, server: started } = await open({ hasServerCredential: false });
      await $(page, ids.ownKeyToggle).click();
      await $(page, ids.key).fill(GEMINI_KEY);
      await $(page, ids.startCall).click();
      await $(page, ids.startMessage).waitFor({ state: "visible" });

      await $(page, ids.providerGemini).check();

      expect(await $(page, ids.startMessage).isVisible()).toBe(false);
      expect(await $(page, ids.key).getAttribute("aria-invalid")).toBeNull();
      await startCall(page, started);
    });
  });

  describe("when the user pastes a key with spaces around it and presses Enter twice in the field", () => {
    it("then Start call is off while the page connects and one call starts on that key", async () => {
      const check = hold();
      const {
        page,
        server: started,
        sockets,
      } = await open({
        hasServerCredential: false,
        keyCheck: () => check.wait.then(() => "ok" as const),
      });
      await $(page, ids.ownKeyToggle).click();
      await $(page, ids.key).fill(` ${VISITOR_KEY} `);

      await $(page, ids.key).press("Enter");
      await $(page, ids.key).press("Enter");

      expect(await $(page, ids.startCall).isDisabled()).toBe(true);
      check.release();
      // The page follows its newest connection: once that one listens, every socket is counted.
      await untilListening(page);
      expect(sockets).toHaveLength(1);
      expect(started.agents[0]?.context.visitorKey).toEqual({
        provider: "claude",
        key: VISITOR_KEY,
      });
    });
  });

  describe("when the user closes the key field and opens it again", () => {
    it("then the button tells the field's state, and the field has focus and no key", async () => {
      const { page } = await open({ hasServerCredential: false });
      const toggle = $(page, ids.ownKeyToggle);
      await toggle.click();
      await $(page, ids.key).fill(VISITOR_KEY);

      await toggle.click();
      expect(await toggle.getAttribute("aria-expanded")).toBe("false");
      await toggle.click();

      expect(await toggle.getAttribute("aria-expanded")).toBe("true");
      expect(await focusedId(page)).toBe(ids.key);
      expect(await $(page, ids.key).inputValue()).toBe("");
    });
  });

  describe("when a call on the user's own key starts and ends", () => {
    it("then the field is empty from the start and nothing of the key is in the browser's storage", async () => {
      const { page, server: started } = await open({ hasServerCredential: false });
      await $(page, ids.ownKeyToggle).click();
      await $(page, ids.key).fill(VISITOR_KEY);
      await startCall(page, started);
      expect(started.agents[0]?.context.visitorKey).toEqual({
        provider: "claude",
        key: VISITOR_KEY,
      });
      expect(await $(page, ids.key).inputValue()).toBe("");

      await $(page, ids.endCall).click();

      await $(page, ids.startPanel).waitFor({ state: "visible" });
      expect(await $(page, ids.key).inputValue()).toBe("");
      expect(await storedValues(page)).not.toContain(VISITOR_KEY);
    });
  });
});

describe("Given a server whose daily budget is spent", () => {
  describe("when the user presses Start call", () => {
    it("then the page links to the recorded video and offers the field for their own key", async () => {
      const { page } = await open({ budgetSpent: true, environment: { VIDEO_URL } });

      await $(page, ids.startCall).click();

      await $(page, ids.videoLink).waitFor({ state: "visible" });
      expect(await $(page, ids.videoLink).getAttribute("href")).toBe(VIDEO_URL);
      expect(await $(page, ids.key).isVisible()).toBe(true);
    });
  });

  describe("when the user then opens a link with a code in the same tab", () => {
    it("then the page still says why the key is needed", async () => {
      const { page, server: started } = await open({ budgetSpent: true });
      await $(page, ids.startCall).click();
      await $(page, ids.startMessage).waitFor({ state: "visible" });

      await page.goto(`${started.address}/#code=${ACCESS_CODE}`);

      await pageUntil(page, `location.hash === ""`);
      expect(await $(page, ids.startMessage).isVisible()).toBe(true);
    });
  });

  describe.each<{ title: string; environment: Record<string, string> }>([
    { title: "has no video address", environment: {} },
    {
      title: "has a video address that is not a web address",
      environment: { VIDEO_URL: "javascript:alert(1)" },
    },
  ])("when the server $title", ({ environment }) => {
    it("then the page shows no video link and its message is not the one that speaks of a video", async () => {
      const withVideo = await refusalText({ budgetSpent: true, environment: { VIDEO_URL } });
      const { page } = await open({ budgetSpent: true, environment });

      await $(page, ids.startCall).click();

      await $(page, ids.key).waitFor({ state: "visible" });
      expect(await $(page, ids.videoLink).isVisible()).toBe(false);
      expect(await $(page, ids.startMessage).textContent()).not.toBe(withVideo);
    });
  });

  describe.each([
    { title: "as narrow as a phone", viewport: { width: 390, height: 844 } },
    { title: "a small laptop window", viewport: { width: 800, height: 600 } },
  ])("when the page is $title", ({ viewport }) => {
    it("then the start panel scrolls: up to its heading, down to the key notice", async () => {
      const { page } = await open({ budgetSpent: true, environment: { VIDEO_URL } }, { viewport });
      await $(page, ids.startCall).click();
      await $(page, ids.key).waitFor({ state: "visible" });
      const screen = page.locator("section.screen");
      await screen.hover();

      await page.mouse.wheel(0, -2000);
      await pageUntil(
        page,
        `document.querySelector("#${ids.startPanel} h2").getBoundingClientRect().top >=
         document.querySelector("section.screen").getBoundingClientRect().top`,
      );
      await page.mouse.wheel(0, 2000);

      await pageUntil(
        page,
        `document.getElementById(${JSON.stringify(ids.keyNotice)}).getBoundingClientRect().bottom <=
         document.querySelector("section.screen").getBoundingClientRect().bottom`,
      );
    });
  });
});
