import { readdir, readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";

import type { Browser, BrowserContext, Page } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { loadConfig } from "../config.ts";
import { until } from "../testing/harness.ts";
import { launchBrowser, openContext } from "./browser.ts";

type Handler = (request: IncomingMessage, response: ServerResponse) => void;

interface Site {
  origin: string;
  /** Every path asked for, in order. */
  asked: string[];
  close(): Promise<void>;
}

async function serve(handler: Handler): Promise<Site> {
  const asked: string[] = [];
  const server: Server = createServer((request, response) => {
    asked.push(request.url ?? "");
    handler(request, response);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${port}`,
    asked,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

function redirect(response: ServerResponse, location: string): void {
  response.writeHead(302, { location }).end();
}

function page(response: ServerResponse, title: string, body = ""): void {
  response.writeHead(200, { "content-type": "text/html" }).end(`<title>${title}</title>${body}`);
}

describe("Given a call's browser, whose CRM lives on one site, and another site", () => {
  let outside: Site;
  let crm: Site;
  // Undefined when Chromium did not start: that failure is the one to report.
  let browser: Browser | undefined;
  let context: BrowserContext;
  let tab: Page;
  let nextAnswers = 0;
  /** What the fifth hop of the endless chain waits for before it answers. */
  let fifthHop = Promise.resolve();

  beforeAll(async () => {
    outside = await serve((_, response) => page(response, "outside"));
    crm = await serve((request, response) => {
      const path = request.url ?? "";
      const loop = /^\/espo\/loop\/(\d+)$/.exec(path);
      if (path === "/espo/a") {
        redirect(response, "/espo/b");
      } else if (path === "/espo/start") {
        redirect(response, "/espo/next");
      } else if (path === "/espo/next") {
        // Inside the CRM the first time it is asked, outside every time after.
        nextAnswers += 1;
        redirect(response, nextAnswers === 1 ? "/espo/landing" : `${outside.origin}/`);
      } else if (path === "/espo/two") {
        redirect(response, "/espo/out");
      } else if (path === "/espo/out") {
        redirect(response, `${outside.origin}/`);
      } else if (path === "/espo/to-broken") {
        redirect(response, "/espo/broken");
      } else if (path === "/espo/broken") {
        response.destroy();
      } else if (path === "/espo/embeds") {
        page(response, "embeds", `<iframe src="/elsewhere"></iframe>`);
      } else if (path === "/elsewhere") {
        page(response, "elsewhere");
      } else if (path === "/espo/hangs") {
        // Never answers.
      } else if (loop !== null) {
        const hop = Number(loop[1]);
        void (hop === 5 ? fifthHop : Promise.resolve()).then(() => {
          redirect(response, `/espo/loop/${hop + 1}`);
        });
      } else {
        page(response, path.slice("/espo/".length));
      }
    });
    browser = await launchBrowser(loadConfig({ ESPOCRM_URL: `${crm.origin}/espo/` }));
  });

  afterAll(async () => {
    await browser?.close();
    await Promise.all([crm.close(), outside.close()]);
  });

  beforeEach(async () => {
    nextAnswers = 0;
    fifthHop = Promise.resolve();
    outside.asked.length = 0;
    crm.asked.length = 0;
    const config = loadConfig({ ESPOCRM_URL: `${crm.origin}/espo/`, ACTION_TIMEOUT_MS: "5000" });
    if (browser === undefined) {
      throw new Error("Chromium did not start");
    }
    ({ context, page: tab } = await openContext(browser, config));
  });

  afterEach(async () => {
    await context.close();
  });

  describe("when a CRM page redirects to another CRM page", () => {
    it("then the browser arrives there", async () => {
      await tab.goto(`${crm.origin}/espo/a`);
      await tab.waitForURL(`${crm.origin}/espo/b`);

      expect(await tab.title()).toBe("b");
    });

    it("then it arrives each time, however often the call opens such a page", async () => {
      const visits = 6;
      for (let visit = 0; visit < visits; visit += 1) {
        await tab.goto(`${crm.origin}/espo/a`);
        await tab.waitForURL(`${crm.origin}/espo/b`);
      }

      expect(crm.asked.filter((path) => path === "/espo/b")).toHaveLength(visits);
    });

    it("then it arrives also after five others that led to a page that failed", async () => {
      for (let visit = 0; visit < 5; visit += 1) {
        const failed = tab.waitForEvent("requestfailed", {
          predicate: (request) => request.url() === `${crm.origin}/espo/broken`,
          timeout: 2000,
        });
        // The next navigation, to the page that fails, may cut this one short.
        await Promise.all([failed, tab.goto(`${crm.origin}/espo/to-broken`).catch(() => null)]);
        // Chromium's error page; a navigation before it is there would be cut short.
        await tab.waitForURL("chrome-error://chromewebdata/");
      }

      await tab.goto(`${crm.origin}/espo/a`);
      await tab.waitForURL(`${crm.origin}/espo/b`, { timeout: 2000 });

      expect(await tab.title()).toBe("b");
    });
  });

  describe("when a CRM page embeds a page from outside the CRM's path", () => {
    it("then the embedded page loads", async () => {
      await tab.goto(`${crm.origin}/espo/embeds`);

      const titles = await Promise.all(tab.frames().map((frame) => frame.title()));
      expect(titles).toEqual(["embeds", "elsewhere"]);
    });
  });

  describe("when a CRM page redirects to the other site", () => {
    it("then the navigation is blocked and the other site is never asked", async () => {
      await expect(tab.goto(`${crm.origin}/espo/out`)).rejects.toThrow();

      expect(outside.asked).toEqual([]);
    });
  });

  describe("when a CRM page redirects to a CRM page that redirects to the other site", () => {
    it("then the second hop is blocked and the other site is never asked", async () => {
      const blocked = tab.waitForEvent(
        "requestfailed",
        (request) => request.url() === `${crm.origin}/espo/out`,
      );
      const going = tab.goto(`${crm.origin}/espo/two`).catch(() => null);
      await blocked;
      await going;

      expect(outside.asked).toEqual([]);
    });
  });

  describe("when a hop answers inside the CRM once and outside the next time", () => {
    it("then the browser follows the answer that was checked, and never leaves", async () => {
      await tab.goto(`${crm.origin}/espo/start`);
      await tab.waitForURL(`${crm.origin}/espo/landing`);

      expect(await tab.title()).toBe("landing");
      expect(crm.asked.filter((path) => path === "/espo/next")).toHaveLength(1);
      expect(outside.asked).toEqual([]);
    });
  });

  describe("when CRM pages redirect to each other without end", () => {
    it("then the chain is stopped after five forwards", async () => {
      const stopped = tab.waitForEvent("requestfailed");
      await tab.goto(`${crm.origin}/espo/loop/0`);

      expect((await stopped).url()).toBe(`${crm.origin}/espo/loop/5`);
      expect(crm.asked).not.toContain("/espo/loop/6");
    });
  });

  describe("when the call's page opens a window", () => {
    // Vitest fails the run for one of these, but not the test it belongs to.
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };

    beforeEach(async () => {
      unhandled.length = 0;
      process.on("unhandledRejection", onUnhandled);
      await tab.goto(`${crm.origin}/espo/b`);
    });

    afterEach(() => {
      process.off("unhandledRejection", onUnhandled);
    });

    async function openWindow(address: string): Promise<Page> {
      const opened = tab.waitForEvent("popup", { timeout: 2000 });
      await tab.evaluate(`void window.open(${JSON.stringify(address)})`);
      return opened;
    }

    /** The other site was never asked, and the call's own page still works. */
    async function expectCallGoesOn(): Promise<void> {
      await tab.goto(`${crm.origin}/espo/c`);
      expect(await tab.title()).toBe("c");
      expect(outside.asked).toEqual([]);
      expect(unhandled).toEqual([]);
    }

    it("then a CRM page that redirects to another CRM page arrives there, and the call goes on", async () => {
      const opened = await openWindow(`${crm.origin}/espo/a`);
      await opened.waitForURL(`${crm.origin}/espo/b`, { timeout: 2000 });

      expect(crm.asked.filter((path) => path === "/espo/a")).toHaveLength(1);
      await expectCallGoesOn();
    });

    it("then an endless chain in it is stopped, whatever the call's page opens meanwhile", async () => {
      let answerFifthHop: () => void = () => undefined;
      fifthHop = new Promise((resolve) => {
        answerFifthHop = resolve;
      });
      await openWindow(`${crm.origin}/espo/loop/0`);
      await until(() => crm.asked.includes("/espo/loop/5"));
      // Two forwards of the call's own page.
      await tab.goto(`${crm.origin}/espo/start`);
      await tab.waitForURL(`${crm.origin}/espo/landing`);

      const stopped = context.waitForEvent("requestfailed", { timeout: 2000 });
      answerFifthHop();

      expect((await stopped).url()).toContain("/espo/loop/");
      // One hop more than in the call's page: a window's first request has no frame to count for.
      expect(crm.asked).not.toContain("/espo/loop/7");
      await expectCallGoesOn();
    });

    it("then the call can close while a page in it still waits for its answer", async () => {
      // Not `openWindow`: the window is reported only once its page answers.
      await tab.evaluate('void window.open("/espo/hangs")');
      await until(() => crm.asked.includes("/espo/hangs"));

      await context.close();

      // Nothing tells that no rejection comes, so this gives one the time to show.
      await sleep(200);
      expect(unhandled).toEqual([]);
    });

    it.each([
      { title: "the other site", address: () => `${outside.origin}/direct` },
      { title: "a CRM page that redirects there", address: () => `${crm.origin}/espo/out` },
      { title: "a CRM page that does not answer", address: () => `${crm.origin}/espo/broken` },
    ])("then $title does not load in it, and the call goes on", async ({ address }) => {
      const url = address();
      const failed = context.waitForEvent("requestfailed", {
        predicate: (request) => request.url() === url,
        timeout: 2000,
      });

      await Promise.all([failed, openWindow(url)]);

      await expectCallGoesOn();
    });
  });

  describe("when a second call opens on the same CRM", () => {
    it("then it shares no login and no stored data with the first", async () => {
      const config = loadConfig({ ESPOCRM_URL: `${crm.origin}/espo/` });
      if (browser === undefined) {
        throw new Error("Chromium did not start");
      }
      const second = await openContext(browser, config);
      try {
        await Promise.all([tab, second.page].map((each) => each.goto(`${crm.origin}/espo/b`)));
        await tab.evaluate(
          `document.cookie = "login=first"; localStorage.setItem("draft", "first");`,
        );

        const seen = `[document.cookie, localStorage.getItem("draft")]`;

        expect(await tab.evaluate(seen)).toEqual(["login=first", "first"]);
        expect(await second.page.evaluate(seen)).toEqual(["", null]);
      } finally {
        await second.context.close();
      }
    });
  });
});

/** The environments of the running processes that this user may read and that hold `mark`. */
async function environmentsWith(mark: string): Promise<string[][]> {
  const processes = (await readdir("/proc")).filter((name) => /^\d+$/.test(name));
  const texts = await Promise.all(
    processes.map((id) => readFile(`/proc/${id}/environ`, "utf8").catch(() => "")),
  );
  return texts.map((text) => text.split("\0")).filter((variables) => variables.includes(mark));
}

// Only Linux, where the server is deployed, shows a process's environment as a file.
describe.runIf(process.platform === "linux")("Given a server with secrets of its own", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe("when it starts the browser", () => {
    it("then the browser gets the server's environment without them", async () => {
      const mark = "BROWSER_OF_THIS_TEST=yes";
      const secrets = ["ACCESS_CODE", "GEMINI_API_KEY"];
      vi.stubEnv("BROWSER_OF_THIS_TEST", "yes");
      for (const name of secrets) {
        vi.stubEnv(name, "a-secret-for-this-test-only");
      }

      const launching = launchBrowser(loadConfig({}));
      let launched = false;
      const settled = launching.finally(() => {
        launched = true;
      });
      // Read while it starts: Chromium soon overwrites the environment that /proc shows of it.
      const started: string[][] = [];
      do {
        started.push(...(await environmentsWith(mark)));
      } while (!launched);
      await (await settled).close();

      // Names only: a failure must not print the environment of whoever runs the test.
      const held = started.map((variables) =>
        secrets.filter((name) => variables.some((variable) => variable.startsWith(`${name}=`))),
      );
      expect(held.length).toBeGreaterThan(0);
      expect(held.flat()).toEqual([]);
    });
  });
});
