import { setTimeout as sleep } from "node:timers/promises";

import { describe, expect, it, vi } from "vitest";

import {
  estimateOf,
  firstRequest,
  givenApi,
  KEY,
  modelAt,
  outcomeOf,
  overloaded,
  piece,
  QUESTION,
  server,
  servedOn,
  SETTINGS,
  setUpApi,
  UNCOUNTED,
} from "./gemini-api-stand-in.ts";
import { geminiModel } from "./gemini-model.ts";

setUpApi();

describe("Given a call on a Gemini API that keeps the user waiting", () => {
  describe("when it leaves the request without an answer", () => {
    it("then the same request goes out once more, and the user hears the reply to that one once", async () => {
      const { url, requests } = await givenApi(
        { silent: true },
        {
          chunks: [
            servedOn("standard", piece([{ text: "H" }])),
            piece([{ text: "i" }], "STOP", 30, 12),
          ],
        },
      );

      const { logged, page } = await firstRequest(url);
      await page.sentence(2);

      expect(logged).toMatchObject({
        outcome: "replied",
        retries: 0,
        copy: "answered",
        copyTier: "standard",
        thinkingTokens: 12,
      });
      expect(requests).toHaveLength(2);
      expect(requests[0]?.body).not.toHaveProperty("service_tier");
      expect(requests[1]?.body).toEqual({ ...requests[0]?.body, service_tier: "priority" });
      await vi.waitFor(() => {
        expect(requests[0]?.closed).toBe(true);
      });
      expect(page.said().filter(({ text: said }) => said === "Hi")).toHaveLength(1);
    }, 15_000);

    it("then the request that was given up counts as much as the reply", async () => {
      const { url } = await givenApi(
        { silent: true },
        { chunks: [piece([{ text: "Hi" }], "STOP", 30)] },
      );

      const reply = await modelAt(url).request([QUESTION]).reply;

      expect(reply.tokens).toBe(60);
    }, 15_000);

    it("then a tier that is not a short word is left out, and the reply is used all the same", async () => {
      const { url } = await givenApi(
        { silent: true },
        {
          chunks: [
            servedOn(7, piece([{ text: "H" }])),
            servedOn("no tier but a whole sentence", piece([{ text: "i" }], "STOP", 30)),
          ],
        },
      );
      // A short limit: a copy that failed would leave only the silent request to wait for.
      const request = geminiModel(KEY, SETTINGS, url, 3500).request([QUESTION]);

      const reply = await request.reply;

      expect(reply.content).toContainEqual({ type: "text", text: "Hi" });
      expect(reply.tokens).toBe(60);
      expect(request.effortSoFar()).toMatchObject({ copy: "answered" });
      expect(request.effortSoFar()).not.toHaveProperty("copyTier");
    }, 15_000);

    it("then both requests stop when the user speaks", async () => {
      const { url, requests } = await givenApi({ silent: true });

      const { logged } = await firstRequest(url, () => requests.length === 2);

      expect(logged).toMatchObject({ outcome: "stopped", copy: "sent" });
      await vi.waitFor(() => {
        expect(requests.slice(0, 2).map(({ closed }) => closed)).toEqual([true, true]);
      });
    }, 15_000);
  });

  describe("when a slow request is answered before its copy", () => {
    it("then its reply is used, the copy stops, and the log still names the copy's tier", async () => {
      const { url, requests } = await givenApi(
        { chunks: [servedOn("standard", piece([{ text: "Hi" }], "STOP"))], afterMs: 2600 },
        { chunks: [servedOn("priority", piece([{ text: "Who" }]))], staysOpen: true },
      );

      const { logged, page } = await firstRequest(url);

      expect((await page.sentence(2)).text).toBe("Hi");
      expect(logged).toMatchObject({ outcome: "replied", copy: "sent", copyTier: "priority" });
      expect(requests).toHaveLength(2);
      await vi.waitFor(() => {
        expect(requests[1]?.closed).toBe(true);
      });
    }, 15_000);
  });

  describe("when a slow request is refused after its copy went out, and is tried again", () => {
    it("then the new try asks for no priority", async () => {
      const { url, requests } = await givenApi(
        { ...overloaded, afterMs: 2300 },
        { silent: true },
        { chunks: [piece([{ text: "Hi" }], "STOP")] },
      );

      const reply = await modelAt(url).request([QUESTION]).reply;

      expect(reply.content).toContainEqual({ type: "text", text: "Hi" });
      expect(requests.map(({ body }) => body["service_tier"])).toEqual([
        undefined,
        "priority",
        undefined,
      ]);
      // It never answered at all.
      await vi.waitFor(() => {
        expect(requests[1]?.closed).toBe(true);
      });
    }, 15_000);
  });

  describe("when the copy of a slow request is refused", () => {
    it("then it is not tried again, and the reply to the first request counts alone", async () => {
      const { url, requests } = await givenApi(
        // Long enough for a new try of the copy to show.
        { chunks: [piece([{ text: "Hi" }], "STOP", 30)], afterMs: 3000 },
        overloaded,
      );

      const reply = await modelAt(url).request([QUESTION]).reply;

      expect(requests).toHaveLength(2);
      expect(reply.content).toContainEqual({ type: "text", text: "Hi" });
      expect(reply.tokens).toBe(30);
    }, 15_000);
  });

  describe("when the API refuses the copy of a slow request because of its tier", () => {
    it("then the user hears the reply to the first request, and no error", async () => {
      const { url, requests } = await givenApi(
        { chunks: [servedOn("standard", piece([{ text: "Hi" }], "STOP"))], afterMs: 2600 },
        { status: 400, type: "INVALID_ARGUMENT" },
      );

      const { logged, page } = await firstRequest(url);

      expect((await page.sentence(2)).text).toBe("Hi");
      expect(logged).toMatchObject({ outcome: "replied", copy: "sent" });
      // The tier the first request ran on is not the copy's.
      expect(logged).not.toHaveProperty("copyTier");
      expect(server?.logs.map(({ event }) => event)).not.toContain("model_error");
      expect(requests).toHaveLength(2);
      expect(requests[1]?.body["service_tier"]).toBe("priority");
    }, 15_000);
  });

  describe("when a slow request ends without a count before its copy is answered", () => {
    it("then the copy's reply is used, and the first request counts for the estimate", async () => {
      const { url, requests } = await givenApi(
        { chunks: [UNCOUNTED], afterMs: 2500 },
        // The first request ends before this.
        { chunks: [piece([{ text: "Hi" }], "STOP", 30)], afterMs: 1000 },
      );

      const reply = await modelAt(url).request([QUESTION]).reply;

      expect(requests).toHaveLength(2);
      expect(reply.content).toContainEqual({ type: "text", text: "Hi" });
      expect(reply.tokens).toBe(30 + estimateOf(requests[0]));
    }, 15_000);
  });

  describe("when it refuses the request at once, but the body of the refusal takes long", () => {
    it("then no copy is sent, and the refusal is reported", async () => {
      const { url, requests } = await givenApi({
        status: 429,
        type: "RESOURCE_EXHAUSTED",
        bodyAfterMs: 2500,
      });

      const outcome = await outcomeOf(modelAt(url).request([QUESTION]).reply);

      expect(requests).toHaveLength(1);
      expect(outcome).toMatchObject({ status: 429, errorType: "RESOURCE_EXHAUSTED" });
    }, 15_000);
  });

  describe("when the model may think longer than the least", () => {
    it("then its silence brings no copy", async () => {
      const { url, requests } = await givenApi({
        chunks: [piece([{ text: "Hi" }], "STOP")],
        afterMs: 2500,
      });

      await modelAt(url, { reasoning: "low" }).request([QUESTION]).reply;

      expect(requests).toHaveLength(1);
      expect(requests[0]?.body).not.toHaveProperty("service_tier");
    }, 15_000);
  });

  describe("when a reply began but takes long to end", () => {
    it("then no copy is sent", async () => {
      const { url, requests } = await givenApi({
        chunks: [piece([{ text: "Hi" }])],
        staysOpen: true,
      });

      const open = modelAt(url).request([QUESTION]);
      const outcome = outcomeOf(open.reply);
      await sleep(2400);
      const sent = requests.length;
      open.abort();
      await outcome;

      expect(sent).toBe(1);
    }, 15_000);
  });
});
