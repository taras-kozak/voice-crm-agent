// The evals script, run as a process without a model key, so it can play nothing: `--compare`, and
// `--call` with names no call has. The comparison reads the run files committed to the repository,
// of which there is at least one, and nothing is written there.
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { CALLS } from "./agent-check/calls.ts";
import type { RunRecord } from "./agent-check/run-record.ts";

const SCRIPT = fileURLToPath(new URL("check-evals.ts", import.meta.url));
const MARKER = "a-marker-commit";

let directory = "";

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "check-evals-"));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

function evals(...args: string[]) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: "utf8",
    env: { PATH: process.env["PATH"] },
  });
}

async function compareWith(time: string) {
  const run: RunRecord = {
    time,
    commit: MARKER,
    model: "a-model",
    runs: 1,
    stopped: false,
    plays: [],
  };
  const file = path.join(directory, "run.json");
  await writeFile(file, JSON.stringify(run));
  return evals("--compare", file);
}

describe("Given the comparison of a run's file with the newest one of the repository", () => {
  describe("when the given run is the later of the two", () => {
    it("then it fails with a reason and compares nothing", async () => {
      const { status, stdout, stderr } = await compareWith("9999-01-01T00-00-00");

      expect(status).toBe(1);
      expect(stdout).toBe("");
      expect(stderr).not.toBe("");
    });
  });

  describe("when the given run is the earlier of the two", () => {
    it("then it shows the given run as the one before", async () => {
      const { status, stdout } = await compareWith("0000-01-01T00-00-00");

      expect(status).toBe(0);
      expect(stdout.split("\n")[0]).toContain(MARKER);
    });
  });
});

describe("Given no model key", () => {
  describe("when the evals are asked for two calls that do not exist", () => {
    it("then it fails, naming both and every call there is", () => {
      const { status, stdout, stderr } = evals("--call", "nope", "--call", "nada");

      expect(status).toBe(1);
      expect(stdout).toBe("");
      for (const id of ["nope", "nada", ...CALLS.map((call) => call.id)]) {
        expect(stderr).toContain(id);
      }
    });
  });
});
