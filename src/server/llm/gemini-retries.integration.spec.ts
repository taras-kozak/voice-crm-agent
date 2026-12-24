import { describe, expect, it } from "vitest";

import { until } from "../testing/harness.ts";
import {
  type Answer,
  estimateOf,
  firstRequest,
  givenApi,
  modelAt,
  outcomeOf,
  overloaded,
  piece,
  QUESTION,
  servedOn,
  setUpApi,
} from "./gemini-api-stand-in.ts";

setUpApi();

describe("Given a call on a Gemini API that keeps the user waiting", () => {
  describe("when it was overloaded twice before it replied", () => {
    it("then the log holds the time, both new tries and the thinking", async () => {
      const answer = piece([{ text: "Hi" }], "STOP", 30, 12);
      const { url } = await givenApi(overloaded, overloaded, { chunks: [answer] });

      const { logged } = await firstRequest(url);

      expect(logged).toMatchObject({ outcome: "replied", retries: 2, thinkingTokens: 12 });
      // The two pauses, less what a timer may be early.
      expect(logged?.["ms"]).toBeGreaterThanOrEqual(1900);
    }, 15_000);
  });

  describe("when it stays overloaded", () => {
    it("then the log holds the time and the new tries of the request that failed", async () => {
      const { url } = await givenApi(overloaded);

      const { logged } = await firstRequest(url);

      expect(logged).toMatchObject({ outcome: "failed", retries: 3 });
      expect(logged?.["thinkingTokens"]).toBeUndefined();
      expect(logged?.["ms"]).toBeGreaterThanOrEqual(4900);
    }, 15_000);
  });

  describe.each<{ failure: string; answer: Answer }>([
    { failure: "refuses the request", answer: { ...overloaded, afterMs: 1700 } },
    { failure: "drops the connection", answer: { drops: true, afterMs: 1700 } },
  ])("when it $failure just before a copy is due", ({ answer }) => {
    it("then the request is tried again, and no copy is sent", async () => {
      const { url, requests } = await givenApi(
        answer,
        // Slow, so that a copy sent by mistake does not answer before the new try goes out.
        { chunks: [servedOn("standard", piece([{ text: "Hi" }], "STOP"))], afterMs: 800 },
      );

      const { logged } = await firstRequest(url);

      expect(logged).toMatchObject({ outcome: "replied", retries: 1 });
      expect(logged?.["copy"]).toBeUndefined();
      expect(logged).not.toHaveProperty("copyTier");
      expect(requests).toHaveLength(2);
    }, 15_000);
  });

  describe("when the user speaks before it replied", () => {
    it("then the log holds the request that was stopped, with its new try", async () => {
      const { url, requests } = await givenApi(overloaded, { silent: true });

      const { logged } = await firstRequest(url, () => requests.length === 2);

      expect(logged).toMatchObject({ outcome: "stopped", retries: 1 });
      // One pause, less what a timer may be early.
      expect(logged?.["ms"]).toBeGreaterThanOrEqual(400);
      expect(logged?.["thinkingTokens"]).toBeUndefined();
    }, 15_000);
  });
});

describe("Given an API that refuses a request", () => {
  describe.each([408, 500, 502, 503, 504])("when it answers %d once", (status) => {
    it("then the second try gets the reply", async () => {
      const { url, requests } = await givenApi(
        { status, type: "UNAVAILABLE" },
        { chunks: [piece([{ text: "Hi" }], "STOP")] },
      );

      const reply = await modelAt(url).request([QUESTION]).reply;

      expect(reply.stopReason).toBe("end_turn");
      expect(requests).toHaveLength(2);
    });
  });

  describe("when it stays overloaded for three tries", () => {
    it("then the fourth gets the reply", async () => {
      const overloaded = { status: 503, type: "UNAVAILABLE" };
      const { url, requests } = await givenApi(overloaded, overloaded, overloaded, {
        chunks: [piece([{ text: "Hi" }], "STOP")],
      });

      const reply = await modelAt(url).request([QUESTION]).reply;

      expect(reply.stopReason).toBe("end_turn");
      expect(requests).toHaveLength(4);
      expect(requests.map(({ body }) => body["service_tier"])).toEqual([
        undefined,
        undefined,
        undefined,
        undefined,
      ]);
    }, 15_000);
  });

  describe("when the connection drops before an answer", () => {
    it("then the second try gets the reply", async () => {
      const { url, requests } = await givenApi(
        { drops: true },
        { chunks: [piece([{ text: "Hi" }], "STOP")] },
      );

      const reply = await modelAt(url).request([QUESTION]).reply;

      expect(reply.stopReason).toBe("end_turn");
      expect(requests).toHaveLength(2);
    });
  });

  describe("when the connection drops after an overload, and drops again", () => {
    it("then one more try follows the first drop, none the second, and none of them counts", async () => {
      const { url, requests } = await givenApi(
        { status: 503, type: "UNAVAILABLE" },
        { drops: true },
        { drops: true },
        { chunks: [piece([{ text: "Hi" }], "STOP")] },
      );

      const request = modelAt(url).request([QUESTION]);

      await expect(request.reply).rejects.toThrow();

      expect(requests).toHaveLength(3);
      expect(request.tokensSoFar()).toBe(0);
    }, 15_000);
  });

  describe("when the agent stops the new try after an overload before the API answers it", () => {
    it("then the refusal counts for nothing, and the stopped try for the estimate", async () => {
      const { url, requests } = await givenApi(
        { status: 503, type: "UNAVAILABLE" },
        { silent: true },
      );
      const open = modelAt(url).request([QUESTION]);
      const outcome = outcomeOf(open.reply);
      await until(() => open.tokensSoFar() === 0);
      await until(() => requests.length === 2);

      open.abort();

      expect(await outcome).not.toBe("replied");
      expect(open.tokensSoFar()).toBe(estimateOf(requests[1]));
    });
  });
});
