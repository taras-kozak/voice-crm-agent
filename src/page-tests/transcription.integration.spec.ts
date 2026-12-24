import { describe, expect, it } from "vitest";

import { pageLocators as ids } from "../client/locators.ts";
import { hold, until } from "../server/testing/harness.ts";
import {
  GEMINI_KEY,
  MISHEARD,
  RECORDED,
  SOME_AUDIO_MS,
  BYTES_PER_MS,
  LOUD,
  callWith,
  hear,
  say,
  server,
  setUpCalls,
  sound,
  userLines,
  wait,
} from "./recorded-call.ts";

setUpCalls();

describe("Given a call in a desktop browser", () => {
  describe("when the browser mishears what the user says", () => {
    it("then the agent gets the text of the recording, and the transcript shows it", async () => {
      const { page, asked, texts } = await callWith(async () => RECORDED);

      await sound(page);
      await say(page, MISHEARD);

      await until(() => texts().length === 1);
      expect(texts()).toEqual([RECORDED]);
      expect(await userLines(page)).toEqual([RECORDED]);
      expect(asked).toHaveLength(1);
      expect(asked[0]?.key).toBe(GEMINI_KEY);
      expect(asked[0]?.bytes).toBeGreaterThan((SOME_AUDIO_MS / 2) * BYTES_PER_MS);
      // About as much audio as time has passed: at 44.1 or 48 kHz it would be almost three times that.
      const openMs = await page.evaluate<number>("performance.now() - window.microphoneAskedAt");
      expect(asked[0]?.bytes).toBeLessThan(1.5 * openMs * BYTES_PER_MS);
      expect(asked[0]?.loudest).toBeGreaterThan(LOUD);
    });
  });

  describe("when the user is done and the browser has not ended its result yet", () => {
    it("then the agent gets the words at once, and the late result does not repeat them", async () => {
      const { page, asked, texts } = await callWith(async () => RECORDED);

      await hear(page, "create a contact", "interim");
      await sound(page);
      await hear(page, MISHEARD, "interim");
      await until(() => texts().length === 1);
      await hear(page, `${MISHEARD} please`);
      await hear(page, "yes");

      await until(() => texts().includes("yes"));
      expect(texts()).toEqual([RECORDED, "yes"]);
      expect(asked).toHaveLength(1);
    });

    it("then the agent gets the browser's last version when the recording gives no text", async () => {
      const writing = hold();
      const { page, asked, texts } = await callWith(async () => {
        await writing.wait;
        throw new Error("no");
      });

      await sound(page);
      await hear(page, "create a contact", "interim");
      await until(() => asked.length === 1);
      await wait(500);
      await hear(page, "create a contact for Anna");
      writing.release();

      await until(() => texts().length === 1);
      expect(texts()).toEqual(["create a contact for Anna"]);
    });

    it("then what they say next is a message of its own, without the words already sent", async () => {
      const answers = [RECORDED, "Her phone is 555 0100."];
      const { page, texts } = await callWith(async () => answers.shift() ?? "");
      await sound(page);
      await hear(page, MISHEARD, "interim");
      await until(() => texts().length === 1);

      await sound(page);
      await hear(page, `${MISHEARD} her phone is 555 0100`, "interim");

      await until(() => texts().length === 2);
      expect(texts()).toEqual([RECORDED, "Her phone is 555 0100."]);
      expect(await userLines(page)).toEqual(texts());
      // Its real pauses alone take almost the 5 seconds a test has by default.
    }, 10_000);
  });

  describe("when the user is done in a room with a steady noise", () => {
    it("then the agent gets the words though the browser never ends its result", async () => {
      // Louder than the lowest level that counts as speech in a silent room.
      const { page, texts } = await callWith(async () => RECORDED, { noise: 0.015 });

      await sound(page);
      await hear(page, MISHEARD, "interim");

      await until(() => texts().length === 1);
      expect(texts()).toEqual([RECORDED]);
    });
  });

  describe("when the recording cannot be written down", () => {
    it("then the agent gets what the browser heard", async () => {
      const { page, texts } = await callWith(async () => {
        throw new Error("no");
      });

      await say(page, MISHEARD);

      await until(() => texts().length === 1);
      expect(texts()).toEqual([MISHEARD]);
    });
  });

  describe("when the recording held only the agent's voice", () => {
    it("then its line is removed and nothing is sent", async () => {
      const question = "Shall I create this contact?";
      const { page, texts } = await callWith(async () => question);
      server?.agents[0]?.context.port.say("s1", question);
      await until(() => server?.agents[0]?.received.includes("speech_done:s1:true") === true);

      await say(page, "Charlotte great discount");
      await page.locator(`#${ids.transcript} li.user`).waitFor({ state: "detached" });

      expect(await userLines(page)).toEqual([]);
      expect(texts()).toEqual([]);
    });
  });
});
