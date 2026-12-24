import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadConfig } from "../config.ts";
import { runningBrowsers, signalBrowser, untilGone } from "../testing/chromium-processes.ts";
import { inTime, until } from "../testing/harness.ts";
import { crmOpener, type CrmCall } from "./call.ts";

/**
 * As much of the CRM as logging in needs. Once logged in it keeps repainting: Chromium sends a
 * frame only when the page changes. It also keeps asking the server, which shows it still runs.
 */
const CRM_PAGE = `<!doctype html>
<button id="btn-login">Log in</button>
<script>
  document.querySelector("#btn-login").addEventListener("click", () => {
    document.body.insertAdjacentHTML(
      "beforeend",
      '<div id="navbar"><a href="#Contact">Contacts</a></div>',
    );
    let step = 0;
    setInterval(() => {
      step += 1;
      document.body.style.backgroundColor = step % 2 === 0 ? "white" : "teal";
      fetch("/poll");
    }, 30);
  });
</script>`;

/** The first two bytes of every JPEG file. */
const JPEG_START = "ffd8";
/** Many repaints long: a stream or a page that still runs would show within it. */
const QUIET_MS = 300;
/** Much longer than opening or closing a page takes, and short enough to wait for in a test. */
const ANSWER_MS = 2500;

let crm: Server;
let opener: ReturnType<typeof crmOpener>;
/** How often logged-in pages asked the server. */
let polls: number;
/** How long the CRM takes to answer. */
let answerDelayMs: number;
/** The names of the events the opener logged. */
let events: string[];
/** Every browser a test saw running, to check that none of them is left. */
let seenBrowsers: Set<number>;

beforeEach(async () => {
  polls = 0;
  answerDelayMs = 0;
  events = [];
  seenBrowsers = new Set();
  crm = createServer((request, response) => {
    if (request.url === "/poll") {
      polls += 1;
    }
    setTimeout(() => {
      response.writeHead(200, { "content-type": "text/html" }).end(CRM_PAGE);
    }, answerDelayMs);
  });
  await new Promise<void>((resolve) => crm.listen(0, "127.0.0.1", resolve));
  opener = openerFor();
});

afterEach(async () => {
  vi.unstubAllEnvs();
  try {
    // A test that failed may leave a browser stopped, and a stopped one does not close.
    for (const browser of browsers()) {
      signalBrowser(browser, "SIGCONT");
    }
    await opener.shutdown();
    await untilGone(seenBrowsers);
  } finally {
    for (const browser of seenBrowsers) {
      signalBrowser(browser, "SIGKILL");
    }
    await new Promise((resolve) => {
      crm.close(resolve);
      crm.closeAllConnections();
    });
  }
});

function openerFor(browserAnswerMs?: number): ReturnType<typeof crmOpener> {
  const { port } = crm.address() as AddressInfo;
  return crmOpener(
    loadConfig({ ESPOCRM_URL: `http://127.0.0.1:${port}/`, ACTION_TIMEOUT_MS: "4000" }),
    { browserAnswerMs, log: (event) => events.push(event) },
  );
}

/** The browsers that run now. */
function browsers(): number[] {
  const running = runningBrowsers();
  for (const browser of running) {
    seenBrowsers.add(browser);
  }
  return running;
}

/** The one browser that runs, stopped: it is alive and answers nothing. */
function freezeBrowser(): number {
  const [browser, ...others] = browsers();
  if (browser === undefined || others.length > 0) {
    throw new Error(
      `Expected one browser, found ${others.length + (browser === undefined ? 0 : 1)}.`,
    );
  }
  signalBrowser(browser, "SIGSTOP");
  return browser;
}

async function openCall(): Promise<CrmCall> {
  const opened = await opener.open();
  if (!opened.ok) {
    throw new Error(opened.error);
  }
  return opened.call;
}

/** Two calls that start at the same moment, as two visitors would. */
function openTwo(): Promise<[CrmCall, CrmCall]> {
  return Promise.all([openCall(), openCall()]);
}

describe("Given two calls opened at the same time", () => {
  describe("when the first one ends", () => {
    it("then the second still streams its screen until it stops, and neither is reported lost", async () => {
      const lost: string[] = [];
      const [first, second] = await openTwo();
      first.onLost(() => lost.push("first"));
      second.onLost(() => lost.push("second"));

      await first.close();
      const frames: Buffer[] = [];
      const screen = await second.startScreen((frame) => {
        frames.push(frame);
        return true;
      });
      for (let count = 1; count <= 6; count += 1) {
        await until(() => frames.length >= count);
        screen.ack();
      }
      await screen.stop();
      // The page may still confirm a frame it got before the stop: that must not bring another.
      screen.ack();
      const sent = frames.length;
      await delay(QUIET_MS);

      const starts = frames.map((frame) => frame.subarray(0, 2).toString("hex"));
      expect(new Set(starts)).toEqual(new Set([JPEG_START]));
      expect(frames).toHaveLength(sent);
      expect(lost).toEqual([]);
    });
  });
});

describe("Given an open call", () => {
  describe("when it ends", () => {
    it("then its page no longer runs", async () => {
      const call = await openCall();
      await until(() => polls > 0);

      await call.close();
      // A request already on its way may still arrive.
      await delay(50);
      const seen = polls;
      await delay(QUIET_MS);

      expect(polls).toBe(seen);
    });
  });
});

describe("Given a browser that could not start", () => {
  describe("when the next call opens", () => {
    it("then the first got an error and the next one opens", async () => {
      // Playwright makes the browser's profile there.
      vi.stubEnv("TMPDIR", "/nonexistent-dir");
      const failed = await opener.open();
      vi.unstubAllEnvs();

      const next = await opener.open();

      expect([failed.ok, next.ok]).toEqual([false, true]);
    });
  });
});

describe("Given two open calls", () => {
  describe("when the browser under them dies", () => {
    it("then each is told once, and the next two calls share a new browser", async () => {
      const lost: string[] = [];
      const [first, second] = await openTwo();
      first.onLost(() => lost.push("first"));
      second.onLost(() => lost.push("second"));

      await opener.shutdown();
      await until(() => lost.includes("first") && lost.includes("second"));
      await Promise.all([first.close(), second.close()]);
      const [third, fourth] = await openTwo();
      third.onLost(() => lost.push("third"));
      fourth.onLost(() => lost.push("fourth"));
      // It closes one browser: both are lost only if they share it.
      await opener.shutdown();
      await until(() => lost.includes("third") && lost.includes("fourth"));

      expect(lost.toSorted()).toEqual(["first", "fourth", "second", "third"]);
    });
  });
});

describe("Given two open calls on a browser that froze", () => {
  let first: CrmCall;
  let second: CrmCall;
  let frozen: number;
  let lost: string[];

  beforeEach(async () => {
    opener = openerFor(ANSWER_MS);
    [first, second] = await openTwo();
    lost = [];
    first.onLost(() => lost.push("first"));
    second.onLost(() => lost.push("second"));
    frozen = freezeBrowser();
  });

  describe("when one of them ends", () => {
    it.each(["SIGKILL", "SIGCONT"] as const)(
      "then the next call runs in a new browser, and both are over once the old one gets %s",
      async (signal) => {
        let isClosed = false;
        const closed = first.close().then(() => {
          isClosed = true;
        });
        await until(() => events.length > 0);
        const next = await openCall();
        next.onLost(() => lost.push("next"));
        const running = browsers();
        const closedTooEarly = isClosed;

        signalBrowser(frozen, signal);
        await inTime(closed, "the close of the first call");
        await until(() => lost.length > 0);
        await untilGone([frozen]);
        const before = polls;
        await until(() => polls > before);

        expect(closedTooEarly).toBe(false);
        expect(running).toHaveLength(2);
        expect(browsers()).toEqual(running.filter((browser) => browser !== frozen));
        expect(lost).toEqual(["second"]);
        expect(events).toEqual(["browser_frozen"]);
      },
      15_000,
    );
  });

  describe("when a third call starts on it", () => {
    it("then that call gets an error once the old browser is gone, and the next one opens", async () => {
      const third = opener.open();
      await until(() => events.length > 0);
      const next = await opener.open();
      signalBrowser(frozen, "SIGKILL");

      expect((await inTime(third, "the answer to the third call")).ok).toBe(false);
      expect(next.ok).toBe(true);
      expect(events).toEqual(["browser_frozen"]);
    }, 15_000);
  });

  describe("when the screen stream of one of them starts", () => {
    it("then the browser is replaced, and the start fails once the old one is gone", async () => {
      const started = first
        .startScreen(() => true)
        .then(
          () => "started",
          () => "failed",
        );
      await until(() => events.length > 0);
      const next = await opener.open();
      signalBrowser(frozen, "SIGKILL");

      expect(await inTime(started, "the end of the start")).toBe("failed");
      expect(next.ok).toBe(true);
      expect(events).toEqual(["browser_frozen"]);
    }, 15_000);
  });

  describe("when both end at once and two other calls start", () => {
    it("then those two share one new browser, and the log names the frozen one once", async () => {
      const closed = Promise.all([first.close(), second.close()]);
      await until(() => events.length > 0);

      await openTwo();
      const running = browsers();
      signalBrowser(frozen, "SIGKILL");
      await inTime(closed, "the close of both calls");

      expect(running).toHaveLength(2);
      expect(events).toEqual(["browser_frozen"]);
    }, 15_000);
  });
});

describe("Given two open calls on a browser that answers", () => {
  describe("when one ends and the time to answer has passed", () => {
    it("then the other goes on, and the next call uses the same browser", async () => {
      opener = openerFor(ANSWER_MS);
      const [first, second] = await openTwo();
      let lost = false;
      second.onLost(() => {
        lost = true;
      });
      const before = browsers();

      await first.close();
      await delay(ANSWER_MS + QUIET_MS);
      await openCall();

      expect(before).toHaveLength(1);
      expect(browsers()).toEqual(before);
      expect(lost).toBe(false);
      expect(events).toEqual([]);
    }, 15_000);
  });

  describe("when a third logs in to a CRM that answers slower than the browser may", () => {
    it("then it opens, and the browser and the calls on it stay", async () => {
      opener = openerFor(ANSWER_MS);
      const [first] = await openTwo();
      let lost = false;
      first.onLost(() => {
        lost = true;
      });
      answerDelayMs = ANSWER_MS + QUIET_MS;

      const third = await opener.open();

      expect(third.ok).toBe(true);
      expect(lost).toBe(false);
      expect(events).toEqual([]);
    }, 15_000);
  });
});
