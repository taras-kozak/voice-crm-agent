import { setTimeout as sleep } from "node:timers/promises";

import { describe, expect, it } from "vitest";

import { until } from "../testing/harness.ts";
import {
  type Answer,
  DAY_QUOTA,
  estimateOf,
  givenApi,
  KEY,
  MINUTE_QUOTA,
  modelAt,
  outcomeOf,
  piece,
  QUESTION,
  quotaSpent,
  SETTINGS,
  setUpApi,
  UNCOUNTED,
} from "./gemini-api-stand-in.ts";
import { geminiModel } from "./gemini-model.ts";

setUpApi();

describe("Given a call on a Gemini API that keeps the user waiting", () => {
  describe("when the copy of a slow request ends without a reply that can be used", () => {
    it.each([
      ["cut at the token limit", piece([{ text: "H" }], "MAX_TOKENS", 5)],
      ["empty", piece([], "STOP", 5)],
      ["blank", piece([{ text: " \n" }], "STOP", 5)],
    ])(
      "then the reply to the first request is used (%s), and both are counted",
      async (_, unusable) => {
        const { url } = await givenApi(
          { chunks: [piece([{ text: "Hi" }], "STOP", 30)], afterMs: 2600 },
          { chunks: [unusable] },
        );

        const reply = await modelAt(url).request([QUESTION]).reply;

        expect(reply.stopReason).toBe("end_turn");
        expect(reply.content).toContainEqual({ type: "text", text: "Hi" });
        expect(reply.tokens).toBe(35);
      },
      15_000,
    );
  });

  describe("when neither a slow request nor its copy ends with a reply that can be used", () => {
    it("then the agent learns how the first one ended, and both are counted", async () => {
      const { url } = await givenApi(
        { chunks: [piece([{ text: "H" }], "MAX_TOKENS", 30)], afterMs: 2600 },
        { chunks: [piece([], "STOP", 5)] },
      );

      const reply = await modelAt(url).request([QUESTION]).reply;

      expect(reply.stopReason).toBe("max_tokens");
      expect(reply.tokens).toBe(35);
    }, 15_000);

    it("then a copy that ended without a count counts for the estimate", async () => {
      const { url, requests } = await givenApi(
        { chunks: [piece([{ text: "H" }], "MAX_TOKENS", 30)], afterMs: 2600 },
        { chunks: [UNCOUNTED] },
      );

      const reply = await modelAt(url).request([QUESTION]).reply;

      expect(requests).toHaveLength(2);
      expect(reply.stopReason).toBe("max_tokens");
      // The copy sends the same conversation. That it asks for priority is no text for the model.
      expect(reply.tokens).toBe(30 + estimateOf(requests[0]));
    }, 15_000);
  });

  describe("when a slow request and its copy both fail", () => {
    it("then the error of the first one is reported", async () => {
      const { url, requests } = await givenApi(
        { status: 429, type: "RESOURCE_EXHAUSTED", afterMs: 2500 },
        { status: 400, type: "INVALID_ARGUMENT" },
      );

      const outcome = await outcomeOf(modelAt(url).request([QUESTION]).reply);

      expect(requests).toHaveLength(2);
      expect(outcome).toMatchObject({ status: 429 });
    }, 15_000);
  });

  describe("when a slow request fails, and its copy is refused for the rest of the day", () => {
    it.each<{ failure: string; first: Answer; timeoutMs?: number }>([
      {
        failure: "it is refused for another reason",
        first: { status: 400, type: "INVALID_ARGUMENT", afterMs: 2500 },
      },
      { failure: "its time runs out", first: { silent: true }, timeoutMs: 3500 },
    ])(
      "then the refusal of the copy is what is reported: $failure",
      async ({ first, timeoutMs }) => {
        const { url } = await givenApi(first, { ...quotaSpent, violations: [DAY_QUOTA] });
        const model = geminiModel(KEY, SETTINGS, url, timeoutMs);

        const outcome = await outcomeOf(model.request([QUESTION]).reply);

        expect(outcome).toEqual({
          errorType: "RESOURCE_EXHAUSTED",
          status: 429,
          spentForTheDay: true,
        });
      },
      15_000,
    );
  });

  describe("when a slow request fails, and its copy is refused for a minute", () => {
    it("then the error of the first one is reported", async () => {
      const { url, requests } = await givenApi(
        { status: 400, type: "INVALID_ARGUMENT", afterMs: 2500 },
        { ...quotaSpent, violations: [MINUTE_QUOTA] },
      );

      const outcome = await outcomeOf(modelAt(url).request([QUESTION]).reply);

      expect(requests).toHaveLength(2);
      expect(outcome).toEqual({ errorType: "INVALID_ARGUMENT", status: 400 });
    }, 15_000);
  });

  describe("when a slow request is refused after its copy went out, and the copy never answers", () => {
    it("then the time limit ends the wait, the refusal is what is reported, and the copy counts alone", async () => {
      const { url, requests } = await givenApi(
        { status: 429, type: "RESOURCE_EXHAUSTED", afterMs: 2500 },
        { silent: true },
      );
      const model = geminiModel(KEY, SETTINGS, url, 3500);

      const request = model.request([QUESTION]);
      const outcome = await outcomeOf(request.reply);

      expect(requests).toHaveLength(2);
      expect(outcome).toMatchObject({ status: 429 });
      // Both sent the model the same. The tier the copy also asks for is nothing the model reads.
      expect(request.tokensSoFar()).toBe(estimateOf(requests[0]));
    }, 15_000);
  });

  describe("when a slow request is refused after its copy went out, and the copy calls a tool", () => {
    it("then that call is the reply, and only the copy's tokens count", async () => {
      const args = { say: "Opening." };
      const { url, requests } = await givenApi(
        { status: 429, type: "RESOURCE_EXHAUSTED", afterMs: 2500 },
        {
          chunks: [
            piece([{ functionCall: { id: "call-1", name: "open_contacts", args } }], "STOP", 30),
          ],
          // The refusal comes first.
          afterMs: 1200,
        },
      );

      const reply = await modelAt(url).request([QUESTION]).reply;

      expect(requests).toHaveLength(2);
      expect(reply.stopReason).toBe("tool_use");
      expect(reply.content).toContainEqual({
        type: "tool_use",
        id: "call-1",
        name: "open_contacts",
        input: args,
      });
      expect(reply.tokens).toBe(30);
    }, 15_000);
  });

  describe("when the agent stops a slow request while its copy is open", () => {
    it("then the tokens both used so far are known, and those spent on thinking", async () => {
      const { url, requests } = await givenApi(
        // Begins well after the copy did.
        { chunks: [piece([{ text: "Who" }], undefined, 7, 3)], staysOpen: true, afterMs: 2600 },
        // Silent for a moment, to read what both count for before they report anything.
        { chunks: [piece([{ text: "Who" }], undefined, 12, 5)], staysOpen: true, afterMs: 300 },
      );
      const open = modelAt(url).request([QUESTION]);
      const outcome = outcomeOf(open.reply);
      await until(() => requests.length === 2);
      expect(open.tokensSoFar()).toBe(2 * estimateOf(requests[0]));
      await until(() => open.tokensSoFar() === 19);

      open.abort();

      expect(await outcome).not.toBe("replied");
      expect(open.tokensSoFar()).toBe(19);
      expect(open.effortSoFar().thinkingTokens).toBe(8);
      expect(open.effortSoFar()).not.toHaveProperty("copyTier");
    }, 15_000);

    it("then a reply that ended before that and cannot be used is not given to it", async () => {
      const { url, requests } = await givenApi(
        { chunks: [piece([{ text: "H" }], "MAX_TOKENS", 30)], afterMs: 2300 },
        { silent: true },
      );
      const open = modelAt(url).request([QUESTION]);
      const outcome = outcomeOf(open.reply);
      await until(
        () => open.effortSoFar().thinkingTokens !== undefined && requests[0]?.closed === true,
      );
      // The end of the reply has left the API; let the model read it.
      await sleep(50);

      open.abort();

      expect(await outcome).not.toBe("replied");
    }, 15_000);
  });
});
