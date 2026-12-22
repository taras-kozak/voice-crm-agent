import type { BrowserContext, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { pageLocators as ids } from "../client/locators.ts";
import {
  hold,
  startTestServer,
  until,
  type TestServer,
  type TestServerOptions,
} from "../server/testing/harness.ts";
import { buildPageAndBrowser, PLAIN_HTTP_HOST, TINY_JPEG, type BuiltPage } from "./page-harness.ts";

const ACCESS_CODE = "c0de-for-the-reviewers-2026";
const VISITOR_KEY = "sk-ant-visitor-key-for-this-test-only";
const VIDEO_URL = "https://video.example.org/demo";
const MARKUP = "<img src=x onerror=alert(1)>";
/** Too short to be a Claude key: the page must not send it. */
const MALFORMED_KEY = "sk-short";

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

async function showFrame(page: Page, started: TestServer): Promise<string | null> {
  const before = await $(page, ids.frame).getAttribute("src");
  started.crmCalls.at(-1)?.repaint(TINY_JPEG);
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

      await $(page, ids.startCall).click();

      await $(page, ids.startMessage).waitFor({ state: "visible" });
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
      const screen = hold();
      const { page, server: started } = await open({ screenStart: screen.wait });
      await $(page, ids.startCall).click();
      await until(() => started.crmCalls[0]?.screenRequested === true);
      await pageUntil(page, `!document.getElementById(${JSON.stringify(ids.endCall)}).disabled`);
      const opening = await $(page, ids.callStatus).textContent();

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

describe("Given a call in progress", () => {
  describe("when the window is 1440 px wide", () => {
    it("then the CRM view, the transcript and the four controls show without scrolling", async () => {
      const { page, server: started } = await open();
      await startCall(page, started);
      await showFrame(page, started);

      const visible = await Promise.all(
        [ids.frame, ids.transcript, ids.microphone, ids.textInput, ids.interrupt, ids.endCall].map(
          (id) => $(page, id).isVisible(),
        ),
      );

      expect(visible).toEqual([true, true, true, true, true, true]);
      expect(
        await page.evaluate(
          "document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth",
        ),
      ).toBe(true);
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
    it("then the memory of that frame and of the one on screen is released", async () => {
      const { page, server: started } = await open(
        {},
        { initScript: TRACK_OBJECT_URLS + STALL_FRAMES },
      );
      await startCall(page, started);
      await showFrame(page, started);
      await page.evaluate("window.stallFrames = true");
      started.crmCalls[0]?.repaint(TINY_JPEG);
      await pageUntil(page, "window.objectUrls.created.length === 2");

      await $(page, ids.endCall).click();

      expect(
        await page.evaluate(
          "window.objectUrls.created.every((url) => window.objectUrls.revoked.includes(url))",
        ),
      ).toBe(true);
    });
  });

  describe("when the connection to the server is lost", () => {
    it("then the transcript says so and Start call works again", async () => {
      const { page, server: started } = await open();
      await startCall(page, started);

      await started.close();
      server = undefined;

      await $(page, ids.startPanel).waitFor({ state: "visible" });
      expect(await $(page, ids.transcript).locator("li.system").count()).toBe(1);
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

  describe("when the user types a line and presses Enter", () => {
    it("then the server receives it and the transcript shows it as the user's line", async () => {
      const { page, server: started } = await open();
      await startCall(page, started);
      const line = "Create a contact called Anna Kovalenko";

      await $(page, ids.textInput).fill(line);
      await $(page, ids.textInput).press("Enter");

      await until(() => started.agents[0]?.received.includes(`user_text:${line}`) === true);
      await $(page, ids.transcript).getByText(line).waitFor();
      expect(await $(page, ids.textInput).inputValue()).toBe("");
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
      await $(page, ids.textInput).fill("The last turn");
      await $(page, ids.textInput).press("Enter");

      await pageUntil(page, `document.getElementById(${JSON.stringify(ids.textInput)}).disabled`);

      expect(await $(page, ids.interrupt).isDisabled()).toBe(true);
      expect(await focusedId(page)).toBe(ids.callStatus);
      await page.keyboard.press("Space");
      await page.keyboard.press("Enter");
      expect(await $(page, ids.startPanel).isHidden()).toBe(true);
      await $(page, ids.endCall).click();
      await until(() => started.crmCalls[0]?.closed === true);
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
    it("then the call closes on the server, the controls are off again and focus is on Start call", async () => {
      const { page, server: started } = await open();
      await startCall(page, started);

      await $(page, ids.endCall).click();

      await until(() => started.crmCalls[0]?.closed === true);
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

describe("Given a server without a Claude credential of its own", () => {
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

  describe("when the user enters a key the Claude API refuses", () => {
    it("then the page says so and keeps the field open, still masked", async () => {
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
      expect(await $(page, ids.key).getAttribute("aria-invalid")).toBeNull();
    });
  });

  describe("when the user enters something that cannot be a Claude key", () => {
    it("then the page says so at once, keeps the field open and opens no connection", async () => {
      const { page, sockets } = await open({ hasServerCredential: false });
      await $(page, ids.ownKeyToggle).click();
      await $(page, ids.key).fill(MALFORMED_KEY);

      await $(page, ids.startCall).click();

      await $(page, ids.startMessage).waitFor({ state: "visible", timeout: 1000 });
      expect(await $(page, ids.key).isVisible()).toBe(true);
      expect(await $(page, ids.startCall).isEnabled()).toBe(true);
      expect(await $(page, ids.key).getAttribute("aria-invalid")).toBe("true");
      expect(sockets).toEqual([]);
    });
  });

  describe("when the user presses Enter in the key field", () => {
    it("then the call starts on that key", async () => {
      const { page, server: started } = await open({ hasServerCredential: false });
      await $(page, ids.ownKeyToggle).click();
      await $(page, ids.key).fill(VISITOR_KEY);

      await $(page, ids.key).press("Enter");

      await until(() => started.agents[0]?.started === true);
      expect(started.agents[0]?.context.visitorKey).toBe(VISITOR_KEY);
    });
  });

  describe("when the user closes the key field and opens it again", () => {
    it("then the key typed before is gone", async () => {
      const { page } = await open({ hasServerCredential: false });
      await $(page, ids.ownKeyToggle).click();
      await $(page, ids.key).fill(VISITOR_KEY);

      await $(page, ids.ownKeyToggle).click();
      await $(page, ids.ownKeyToggle).click();

      expect(await $(page, ids.key).isVisible()).toBe(true);
      expect(await $(page, ids.key).inputValue()).toBe("");
    });
  });

  describe("when a call on the user's own key starts and ends", () => {
    it("then the field is empty from the start and nothing of the key is in the browser's storage", async () => {
      const { page, server: started } = await open({ hasServerCredential: false });
      await $(page, ids.ownKeyToggle).click();
      await $(page, ids.key).fill(VISITOR_KEY);
      await startCall(page, started);
      expect(started.agents[0]?.context.visitorKey).toBe(VISITOR_KEY);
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
      expect(await $(page, ids.startMessage).textContent()).toMatch(/recorded/i);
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
    it("then the page shows no video link and does not speak of a video", async () => {
      const { page } = await open({ budgetSpent: true, environment });

      await $(page, ids.startCall).click();

      await $(page, ids.key).waitFor({ state: "visible" });
      expect(await $(page, ids.videoLink).isVisible()).toBe(false);
      expect(await $(page, ids.startMessage).textContent()).not.toMatch(/recorded/i);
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
