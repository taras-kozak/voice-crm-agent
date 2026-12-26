// The evals' command line with a key, in process: which calls it plays. The model fails at its
// first request, which ends each play at once and still records it under its call's id.
import { existsSync, readdirSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Model } from "../../src/server/agent/model.ts";
import {
  DAY_QUOTA,
  givenApi,
  modelAt,
  quotaSpent,
  setUpApi,
} from "../../src/server/llm/gemini-api-stand-in.ts";
import { ScriptedModel } from "../../src/server/testing/scripted-model.ts";
import { CALLS } from "./calls.ts";
import { evalsCommand } from "./evals-command.ts";
import { readRun } from "./run-files.ts";

// Neither is the first of the list, so playing the head of the list would show.
const [, ONE = "", OTHER = ""] = CALLS.map(({ id }) => id);

let directory = "";

setUpApi();

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "evals-command-"));
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(directory, { recursive: true, force: true });
});

const failing = (): Model => new ScriptedModel(new Error("503"));

async function run(args: string[], model: () => Model = failing) {
  let modelsAsked = 0;
  const code = await evalsCommand(args, {
    environment: { GEMINI_API_KEY: "a-key" },
    edge: {
      checkKey: async () => "ok",
      modelFor: () => {
        modelsAsked += 1;
        return model();
      },
      directory,
      pauseMs: 0,
      settleMs: 10,
      signal: new AbortController().signal,
    },
  });
  return { code, modelsAsked };
}

/** How often each call stands in the one run file. */
function playsById(): Record<string, number> {
  const runs = path.join(directory, "runs");
  const files = readdirSync(runs);
  expect(files).toHaveLength(1);
  const counts: Record<string, number> = {};
  for (const { call } of readRun(path.join(runs, files[0] ?? "")).plays) {
    counts[call] = (counts[call] ?? 0) + 1;
  }
  return counts;
}

describe("Given a key and a model to play the calls on", { timeout: 60_000 }, () => {
  describe("when one named call exists and another does not", () => {
    it("then it fails before anything is played or written", async () => {
      const { code, modelsAsked } = await run(["--call", ONE, "--call", "nope"]);

      expect(code).toBe(1);
      expect(modelsAsked).toBe(0);
      expect(readdirSync(directory)).toEqual([]);
    });
  });

  describe("when two calls are named, one of them twice", () => {
    it("then only those two are played, three times each, and no summary replaces that of all calls", async () => {
      const { code } = await run(["--call", OTHER, "--call", ONE, "--call", OTHER]);

      expect(code).toBe(0);
      expect(playsById()).toEqual({ [ONE]: 3, [OTHER]: 3 });
      expect(existsSync(path.join(directory, "latest.md"))).toBe(false);
    });
  });

  describe("when the API says that the day's quota is used up", () => {
    it("then the command fails", async () => {
      const { url } = await givenApi({ ...quotaSpent, violations: [DAY_QUOTA] });

      const { code } = await run(["--runs", "1"], () => modelAt(url));

      expect(code).toBe(1);
    });
  });

  describe("when no call is named", () => {
    it("then every call is played", async () => {
      const { code } = await run(["--runs", "1"]);

      expect(code).toBe(0);
      expect(playsById()).toEqual(Object.fromEntries(CALLS.map(({ id }) => [id, 1])));
      expect(existsSync(path.join(directory, "latest.md"))).toBe(true);
    });
  });
});
