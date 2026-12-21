import type { BrowserContext, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { pageLocators as ids } from "../client/locators.ts";
import {
  startTestServer,
  until,
  type TestServer,
  type TestServerOptions,
} from "../server/testing/harness.ts";
import { buildPageAndBrowser, TINY_JPEG, type BuiltPage } from "./page-harness.ts";

const ACCESS_CODE = "c0de-for-the-reviewers-2026";
const VISITOR_KEY = "sk-ant-visitor-key-for-this-test-only";
const VIDEO_URL = "https://video.example.org/demo";
const MARKUP = "<img src=x onerror=alert(1)>";

let built: BuiltPage;
let server: TestServer | undefined;
let context: BrowserContext | undefined;

/** Starts a server with these options and opens the page, optionally from a link's fragment. */
async function open(
  options: TestServerOptions = {},
  fragment = "",
): Promise<{ page: Page; server: TestServer }> {
  const started = await startTestServer({ ...options, publicDir: built.publicDir });
  server = started;
  context = await built.browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto(`${started.address}/${fragment}`);
  return { page, server: started };
}

function $(page: Page, id: string) {
  return page.locator(`#${id}`);
}

async function startCall(page: Page, started: TestServer): Promise<void> {
  await $(page, ids.startCall).click();
  await until(() => started.agents[0]?.started === true);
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
      const { page, server: started } = await open(
        { environment: { ACCESS_CODE } },
        `#code=${ACCESS_CODE}`,
      );

      expect(page.url()).toBe(`${started.address}/`);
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
        `#code=${ACCESS_CODE}`,
      );

      await startCall(page, started);
      started.crmCalls[0]?.repaint(TINY_JPEG);

      await $(page, ids.frame).waitFor({ state: "visible" });
      expect(await $(page, ids.startPanel).isHidden()).toBe(true);
      expect(await $(page, ids.textInput).isEnabled()).toBe(true);
      expect(await storedValues(page)).not.toContain(ACCESS_CODE);
    });
  });
});

describe("Given the page opened from a link without the code", () => {
  describe("when the user presses Start call", () => {
    it("then the page says why the call cannot start and offers no field to type a code or key", async () => {
      const { page, server: started } = await open({ environment: { ACCESS_CODE } });

      await $(page, ids.startCall).click();

      await $(page, ids.startMessage).waitFor({ state: "visible" });
      expect(await $(page, ids.key).isVisible()).toBe(false);
      expect(await $(page, ids.startPanel).isVisible()).toBe(true);
      expect(started.crmCalls).toHaveLength(0);
    });
  });
});

describe("Given a call in progress", () => {
  describe("when the window is 1440 px wide", () => {
    it("then the CRM view, the transcript and the four controls show without scrolling", async () => {
      const { page, server: started } = await open();
      await startCall(page, started);
      started.crmCalls[0]?.repaint(TINY_JPEG);
      await $(page, ids.frame).waitFor({ state: "visible" });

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

  describe("when the user presses End call", () => {
    it("then the call closes on the server and the controls are off again", async () => {
      const { page, server: started } = await open();
      await startCall(page, started);

      await $(page, ids.endCall).click();

      await until(() => started.crmCalls[0]?.closed === true);
      expect(await $(page, ids.textInput).isDisabled()).toBe(true);
      expect(await $(page, ids.endCall).isDisabled()).toBe(true);
      expect(await $(page, ids.startPanel).isVisible()).toBe(true);
    });
  });

  describe("when the user moves through the page with Tab", () => {
    it("then every control is reached, in the order it appears", async () => {
      const { page, server: started } = await open();
      await startCall(page, started);
      const reached: string[] = [];

      for (let presses = 0; presses < 6; presses += 1) {
        await page.keyboard.press("Tab");
        reached.push(await page.evaluate("document.activeElement.id"));
      }

      // The microphone is off in a browser without speech recognition, so Tab skips it.
      expect(reached.slice(0, 4)).toEqual([
        ids.textInput,
        ids.sendText,
        ids.interrupt,
        ids.endCall,
      ]);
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
      expect(await page.locator("body").innerText()).not.toContain(VISITOR_KEY);
      expect(started.crmCalls).toHaveLength(0);
    });
  });

  describe("when a call on the user's own key ends", () => {
    it("then the field is empty and nothing of the key is in the browser's storage", async () => {
      const { page, server: started } = await open({ hasServerCredential: false });
      await $(page, ids.ownKeyToggle).click();
      await $(page, ids.key).fill(VISITOR_KEY);
      await startCall(page, started);
      expect(started.agents[0]?.context.visitorKey).toBe(VISITOR_KEY);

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
});
