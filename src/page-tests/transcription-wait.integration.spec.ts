import type { Page } from "playwright";
import { describe, expect, it } from "vitest";

import { pageLocators as ids } from "../client/locators.ts";
import { hold, until } from "../server/testing/harness.ts";
import {
  MISHEARD,
  RECORDED,
  AFTER_LATE_WORDS_MS,
  HEARING,
  agentSpeaking,
  callWith,
  hear,
  line,
  say,
  server,
  setUpCalls,
  sound,
  untilTracks,
  userLines,
  wait,
} from "./recorded-call.ts";

setUpCalls();

describe("Given a call in a desktop browser", () => {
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
      server?.agents[0]?.context.port.action("Filled the first name", "open");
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

  describe("when the user asks for 'a new one' after the agent named a similar contact, and corrects it", () => {
    it.each([
      {
        title: "after a warning about that form",
        about: "similar_contact",
        next: "open",
        interrupts: 1,
      },
      {
        title: "after a warning about the form before",
        about: "similar_contact",
        next: "new",
        interrupts: 0,
      },
      {
        title: "after a sentence that only reads like it",
        about: undefined,
        next: "open",
        interrupts: 0,
      },
    ] as const)(
      "then $title the agent is interrupted $interrupts times",
      async ({ about, next, interrupts }) => {
        const { page, asked } = await callWith(() => new Promise(() => undefined));
        const port = server?.agents[0]?.context.port;
        port?.action("Filled the first name", "open");
        port?.say("s1", "The CRM already has a contact named Anna Testenko.", about);
        port?.action("The next step", next);
        await page.getByText("The next step").waitFor();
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
