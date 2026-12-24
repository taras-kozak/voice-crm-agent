import { afterEach, describe, expect, it, vi } from "vitest";

import { loadConfig } from "../config.ts";
import { chosenModels } from "./providers.ts";

const KEY = "AIza-visitor-key-for-this-test-only";

interface Sent {
  url: string;
  headers: unknown;
  body: unknown;
}

/** The network under every company's API. It keeps each request and refuses it. */
function givenNetwork(): Sent[] {
  const sent: Sent[] = [];
  vi.stubGlobal("fetch", async (url: string, init: { headers: unknown; body: string }) => {
    sent.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return new Response("{}", { status: 400 });
  });
  return sent;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Given an environment that names the models", () => {
  const environment = {
    AGENT_MODEL: "google/gemini-x",
    AGENT_REASONING: "high",
    TRANSCRIBE_MODEL: "google/gemini-y",
  };

  describe("when the agent requests a reply", () => {
    it("then Google is asked for that model with that reasoning, on the call's key", async () => {
      const sent = givenNetwork();
      const { modelFor } = chosenModels(loadConfig(environment));

      await expect(modelFor(KEY).request([]).reply).rejects.toThrow();

      expect(sent).toHaveLength(1);
      expect(sent[0]?.headers).toMatchObject({ "x-goog-api-key": KEY });
      expect(sent[0]?.url).toContain("googleapis.com/v1beta/models/gemini-x:");
      expect(sent[0]?.body).toMatchObject({
        generationConfig: { thinkingConfig: { thinkingLevel: "HIGH" } },
      });
    });
  });

  describe("when an utterance is written down", () => {
    it("then Google is asked for the model of that setting, on the call's key", async () => {
      const sent = givenNetwork();
      const { transcribe } = chosenModels(loadConfig(environment));

      await expect(
        transcribe?.(KEY, Buffer.alloc(2), AbortSignal.any([]), () => undefined),
      ).rejects.toThrow();

      expect(sent).toHaveLength(1);
      expect(sent[0]?.headers).toMatchObject({ "x-goog-api-key": KEY });
      expect(sent[0]?.body).toMatchObject({ model: "gemini-y" });
    });
  });
});
