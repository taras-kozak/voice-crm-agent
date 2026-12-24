import { describe, expect, it } from "vitest";

import { pageLocators as ids } from "../client/locators.ts";
import { MICROPHONE } from "../client/messages.ts";
import { until } from "../server/testing/harness.ts";
import {
  MISHEARD,
  RECORDED,
  SOME_AUDIO_MS,
  agentSpeaking,
  callWith,
  endFirstTrack,
  hear,
  pageUntil,
  server,
  setUpCalls,
  sound,
  untilListeningTo,
  untilTracks,
  userLines,
  wait,
} from "./recorded-call.ts";

setUpCalls();

describe("Given a call in a desktop browser", () => {
  describe("when recognition reports that it lost the sound before the track is replaced", () => {
    it("then the microphone stays on, and the user is heard through the new track", async () => {
      const { page, texts } = await callWith(async () => RECORDED);

      await page.evaluate(`{
        const [track] = window.microphoneTracks;
        track.stop();
        window.recognitionStandIn.fail("audio-capture");
        track.dispatchEvent(new Event("ended"));
      }`);
      await untilListeningTo(page, 1);
      await hear(page, "create a contact");

      await until(() => texts().length === 1);
      expect(await page.locator(`#${ids.microphone}`).getAttribute("aria-pressed")).toBe("true");
    });
  });

  describe("when another track takes a while to replace one that ended", () => {
    it("then the page says so, and recognition waits for it", async () => {
      const { page } = await callWith(async () => RECORDED);
      const reason = page.locator(`#${ids.microphoneReason}`);
      const starts = await page.evaluate("window.recognitionStandIn.state.starts");
      await page.evaluate(`{
        window.holdMicrophone();
        const [track] = window.microphoneTracks;
        track.stop();
        track.dispatchEvent(new Event("ended"));
        window.recognitionStandIn.fail("audio-capture");
      }`);
      // Longer than the listener waits before it starts again after a failure.
      await wait(400);

      expect(await reason.textContent()).toBe(MICROPHONE.opening);
      expect(await page.locator(`#${ids.microphone}`).getAttribute("aria-pressed")).toBe("true");
      expect(await page.evaluate("window.recognitionStandIn.state.starts")).toBe(starts);
      await page.evaluate("window.releaseMicrophone()");
      await pageUntil(page, "window.recognitionStandIn.state.running");
      expect(await reason.textContent()).toBe("");
    });

    it("then recognition that failed just before the end waits for it too", async () => {
      const { page } = await callWith(async () => RECORDED);
      const starts = Number(await page.evaluate("window.recognitionStandIn.state.starts"));

      // The next run after a failure would begin sooner than this track opens.
      await page.evaluate(`{
        window.microphoneDelayMs = 700;
        window.recognitionStandIn.fail("audio-capture");
        const [track] = window.microphoneTracks;
        track.stop();
        track.dispatchEvent(new Event("ended"));
      }`);
      await pageUntil(
        page,
        "window.microphoneTracks.length === 2 && window.recognitionStandIn.track === window.microphoneTracks[1]",
      );

      expect(await page.evaluate("window.recognitionStandIn.state.starts")).toBe(starts + 1);
    });

    it("then turning the microphone off and on meanwhile leaves it working after a silence", async () => {
      const { page } = await callWith(async () => RECORDED);
      const button = page.locator(`#${ids.microphone}`);
      await page.evaluate(`{
        window.microphoneDelayMs = 600;
        const [track] = window.microphoneTracks;
        track.stop();
        track.dispatchEvent(new Event("ended"));
      }`);
      await button.click();
      await button.click();
      await pageUntil(page, "window.recognitionStandIn.state.running");
      const starts = Number(await page.evaluate("window.recognitionStandIn.state.starts"));
      // A run that ends sooner counts as failed.
      await wait(1100);

      await page.evaluate("window.recognitionStandIn.end()");

      expect(await page.evaluate("window.recognitionStandIn.state.starts")).toBe(starts + 1);
      await untilTracks(page, 1);
    });
  });

  describe("when recognition failed twice on a track that then ended, and once on the next", () => {
    it("then the microphone stays on", async () => {
      const { page } = await callWith(async () => RECORDED);
      const fail = async (run: number) => {
        await pageUntil(page, `window.recognitionStandIn.state.starts === ${String(run)}`);
        await page.evaluate('window.recognitionStandIn.fail("audio-capture")');
      };
      await fail(1);
      await fail(2);
      await pageUntil(page, "window.recognitionStandIn.state.starts === 3");
      await page.evaluate(`{
        const [track] = window.microphoneTracks;
        track.stop();
        track.dispatchEvent(new Event("ended"));
      }`);

      await fail(4);

      await pageUntil(page, "window.recognitionStandIn.state.starts === 5");
      expect(await page.locator(`#${ids.microphone}`).getAttribute("aria-pressed")).toBe("true");
    });
  });

  describe("when recognition cannot capture the track again and again, each time after a while", () => {
    it("then the microphone goes off, and the page says why", async () => {
      const { page } = await callWith(async () => RECORDED);

      for (let run = 1; run <= 3; run += 1) {
        await pageUntil(page, "window.recognitionStandIn.state.running");
        await wait(1100);
        await page.evaluate('window.recognitionStandIn.fail("audio-capture")');
      }

      expect(await page.locator(`#${ids.microphone}`).getAttribute("aria-pressed")).toBe("false");
      expect(await page.locator(`#${ids.microphoneReason}`).textContent()).toBe(MICROPHONE.failing);
    }, 15_000);
  });

  describe("when the user says one word over the agent's voice", () => {
    const interrupts = () =>
      (server?.agents[0]?.received ?? []).filter((entry) => entry.startsWith("interrupt:"));

    it("then the agent stops at once when the browser takes the computer's sound out", async () => {
      const { page } = await callWith(() => new Promise(() => undefined));
      await agentSpeaking(page);

      await sound(page);
      await hear(page, "Testenko", "interim");

      await expect.poll(() => interrupts().length, { timeout: 2000 }).toBe(1);
    });

    it("then it speaks on when the browser takes out less than that", async () => {
      const { page } = await callWith(() => new Promise(() => undefined));
      await page.evaluate(`{
        const [track] = window.microphoneTracks;
        track.stop();
        track.dispatchEvent(new Event("ended"));
      }`);
      await pageUntil(
        page,
        "window.recognitionStandIn.state.running && window.recognitionStandIn.track === window.microphoneTracks[1]",
      );
      await wait(SOME_AUDIO_MS);
      await agentSpeaking(page);

      await sound(page);
      await hear(page, "Testenko", "interim");
      await wait(200);
      const afterOne = interrupts().length;
      await hear(page, "Testenko please", "interim");

      await until(() => interrupts().length === 1);
      expect(afterOne).toBe(0);
    });
  });

  describe("when the system does not let the browser take its sound out", () => {
    it("then the microphone opens in the plain way, and the user is heard through it", async () => {
      const { page, asked, texts } = await callWith(async () => RECORDED);

      await endFirstTrack(page);
      await untilListeningTo(page, 1);
      await wait(SOME_AUDIO_MS);
      await sound(page);
      await hear(page, MISHEARD, "interim");
      // The browser ends a result only after a silence.
      await wait(300);
      await hear(page, MISHEARD);
      await until(() => texts().length === 1);

      expect(texts()).toEqual([RECORDED]);
      expect(asked[0]?.loudest).toBeGreaterThan(0);
      expect(await page.evaluate("window.cancellations")).toEqual(["all", true]);
    });

    it("then the words that were not final yet leave the transcript", async () => {
      const { page } = await callWith(async () => RECORDED);
      await hear(page, "create a", "interim");
      expect(await userLines(page)).toEqual(["create a"]);

      await endFirstTrack(page);
      await untilListeningTo(page, 1);

      expect(await userLines(page)).toEqual([]);
    });

    it("then recognition on the old track is over before it starts on the new one", async () => {
      const { page } = await callWith(async () => RECORDED);

      await endFirstTrack(page);
      await untilListeningTo(page, 1);

      expect(await page.evaluate("window.recognitionStandIn.state.overlaps")).toBe(0);
    });

    it("then the recognizer opens the microphone itself when that ends too", async () => {
      const { page, texts } = await callWith(async () => RECORDED);
      const end = (index: number) =>
        page.evaluate(`{
          const track = window.microphoneTracks[${String(index)}];
          track.stop();
          track.dispatchEvent(new Event("ended"));
        }`);
      await end(0);
      await untilTracks(page, 1);

      await end(1);
      await pageUntil(
        page,
        "window.recognitionStandIn.state.running && window.recognitionStandIn.track === undefined",
      );
      await hear(page, "create a contact");
      await until(() => texts().length === 1);

      expect(texts()).toEqual(["create a contact"]);
    });
  });
});
