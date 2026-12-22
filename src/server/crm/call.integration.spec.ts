import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadConfig } from "../config.ts";
import { until } from "../testing/harness.ts";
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

let crm: Server;
let opener: ReturnType<typeof crmOpener>;
/** How often logged-in pages asked the server. */
let polls: number;

beforeEach(async () => {
  polls = 0;
  crm = createServer((request, response) => {
    if (request.url === "/poll") {
      polls += 1;
    }
    response.writeHead(200, { "content-type": "text/html" }).end(CRM_PAGE);
  });
  await new Promise<void>((resolve) => crm.listen(0, "127.0.0.1", resolve));
  const { port } = crm.address() as AddressInfo;
  opener = crmOpener(
    loadConfig({ ESPOCRM_URL: `http://127.0.0.1:${port}/`, ACTION_TIMEOUT_MS: "4000" }),
  );
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await opener.shutdown();
  await new Promise((resolve) => {
    crm.close(resolve);
    crm.closeAllConnections();
  });
});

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
