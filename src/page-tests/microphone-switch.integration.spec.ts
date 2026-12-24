import { describe, expect, it } from "vitest";

import { pageLocators as ids } from "../client/locators.ts";
import { MICROPHONE } from "../client/messages.ts";
import { SERVER_KEY, until } from "../server/testing/harness.ts";
import {
  MISHEARD,
  RECORDED,
  SOME_AUDIO_MS,
  callWith,
  hear,
  pageUntil,
  say,
  server,
  setUpCalls,
  sound,
  untilListeningTo,
  untilTracks,
  wait,
} from "./recorded-call.ts";

setUpCalls();

describe("Given a call in a desktop browser", () => {
  describe("when the browser's recognition is refused", () => {
    it("then the microphone is released", async () => {
      const { page } = await callWith(async () => RECORDED);
      await untilTracks(page, 1);

      await page.evaluate("window.recognitionStandIn.fail('service-not-allowed')");

      await untilTracks(page, 0);
    });
  });

  describe("when the user turns the microphone off while the browser still opens it", () => {
    it("then it is released as soon as it opens", async () => {
      const { page } = await callWith(async () => RECORDED);
      const button = page.locator(`#${ids.microphone}`);
      await button.click();
      await untilTracks(page, 0);
      await page.evaluate("window.microphoneDelayMs = 300");
      await button.click();
      await button.click();

      await pageUntil(page, "window.microphoneTracks.length === 2");

      await untilTracks(page, 0);
      expect(await page.evaluate("window.recognitionStandIn.state.running")).toBe(false);
    });
  });

  describe("when the microphone takes a while to open", () => {
    it("then the page says so until words are heard", async () => {
      const { page } = await callWith(async () => RECORDED);
      const button = page.locator(`#${ids.microphone}`);
      const reason = page.locator(`#${ids.microphoneReason}`);
      await button.click();
      await untilTracks(page, 0);
      await page.evaluate("window.holdMicrophone()");

      await button.click();

      expect(await reason.textContent()).toBe(MICROPHONE.opening);
      expect(await button.getAttribute("aria-pressed")).toBe("true");
      expect(await page.evaluate("window.recognitionStandIn.state.running")).toBe(false);
      await page.evaluate("window.releaseMicrophone()");
      await pageUntil(page, "window.recognitionStandIn.state.running");
      expect(await reason.textContent()).toBe("");
      expect(await button.getAttribute("aria-pressed")).toBe("true");
    });
  });

  describe("when the recorder cannot load", () => {
    it("then the user is heard all the same", async () => {
      const { page, texts } = await callWith(async () => RECORDED);
      const button = page.locator(`#${ids.microphone}`);
      await button.click();
      await untilTracks(page, 0);
      await page.evaluate(
        "void (AudioWorklet.prototype.addModule = () => new Promise(() => undefined))",
      );

      await button.click();
      await pageUntil(page, "window.recognitionStandIn.state.running");
      await hear(page, "create a contact");

      await until(() => texts().length === 1);
      expect(texts()).toEqual(["create a contact"]);
    });
  });

  describe("when the microphone is on", () => {
    it("then the browser recognizes the sound without the computer's own", async () => {
      const { page } = await callWith(async () => RECORDED);

      expect(await page.evaluate("window.cancellations")).toEqual(["all"]);
      expect(
        await page.evaluate("window.recognitionStandIn.track === window.microphoneTracks[0]"),
      ).toBe(true);
    });
  });

  describe("when the user turns the microphone off right after a sentence", () => {
    it("then the agent still gets the text of the recording", async () => {
      const { page, texts } = await callWith(async () => RECORDED);
      await sound(page);
      await say(page, MISHEARD);

      await page.locator(`#${ids.microphone}`).click();

      await until(() => texts().length === 1);
      expect(texts()).toEqual([RECORDED]);
    });
  });

  describe("when the user turns the microphone off, on and speaks as soon as it opens", () => {
    it("then the agent gets all the browser heard, and the old microphone is released", async () => {
      const { page, asked, texts } = await callWith(async () => "Testenko.");
      const button = page.locator(`#${ids.microphone}`);
      await page.evaluate("window.microphoneDelayMs = 1200");
      await button.click();
      await untilTracks(page, 0);
      await button.click();
      await untilTracks(page, 1);
      await pageUntil(page, "window.recognitionStandIn.state.running");

      await say(page, "the last name is Testenko");

      await until(() => texts().length === 1);
      expect(texts()).toEqual(["the last name is Testenko"]);
      expect(asked).toEqual([]);
    });
  });
});

describe("Given a call on a visitor's key that the user ended", () => {
  describe("when the user speaks in a next call without the key", () => {
    it("then the new call records with a track of its own, and its speech is written down on the server's key", async () => {
      const { page, asked } = await callWith(async () => RECORDED);
      await untilTracks(page, 1);
      await page.locator(`#${ids.endCall}`).click();
      await page.locator(`#${ids.startCall}`).click();
      await page.locator(`#${ids.interrupt}:enabled`).waitFor();
      await untilListeningTo(page, 1);
      await wait(SOME_AUDIO_MS);

      await sound(page);
      await say(page, MISHEARD);

      await until(() => server?.agents[1]?.received.includes(`user_text:${RECORDED}`) === true);
      expect(
        await page.evaluate("window.microphoneTracks.map((track) => track.readyState)"),
      ).toEqual(["ended", "live"]);
      expect(new Set(asked.map(({ key }) => key))).toEqual(new Set([SERVER_KEY]));
    });
  });
});

describe.each([
  { title: "a browser that gives no recording", options: { microphone: false } },
  { title: "a phone", options: { phone: true } },
])("Given a call in $title", ({ options }) => {
  describe("when the user speaks", () => {
    it("then the agent gets what the browser heard, and no recording is sent", async () => {
      const { page, asked, texts } = await callWith(async () => RECORDED, options);

      await say(page, MISHEARD);

      await until(() => texts().length === 1);
      expect(texts()).toEqual([MISHEARD]);
      expect(asked).toEqual([]);
    });
  });
});

describe("Given a call on a phone", () => {
  describe("when the microphone is on", () => {
    it("then only the recognizer opens it, and the page shows it as on", async () => {
      const { page } = await callWith(async () => RECORDED, { phone: true });

      expect(await page.evaluate("window.recognitionStandIn.state.running")).toBe(true);
      expect(await page.evaluate("window.recognitionStandIn.track === undefined")).toBe(true);
      expect(await page.evaluate("window.cancellations")).toEqual([]);
      expect(await page.locator(`#${ids.microphoneReason}`).textContent()).toBe("");
      expect(await page.locator(`#${ids.microphone}`).getAttribute("aria-pressed")).toBe("true");
    });
  });
});
