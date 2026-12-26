// The files of a run on a real disk, formatted by the repository's formatter.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { newestRun, readRun, writeRun } from "./run-files.ts";
import type { PlayRecord, RunRecord } from "./run-record.ts";

const FORMATTER = fileURLToPath(new URL("../../node_modules/.bin/oxfmt", import.meta.url));
const CONFIG = fileURLToPath(new URL("../../.oxfmtrc.json", import.meta.url));

const PLAY: PlayRecord = {
  call: "a-call-with-a-rather-long-name-that-widens-the-table",
  verdict: "pass",
  asWritten: true,
  interrupted: false,
  refusedSaves: 0,
  turns: 2,
  firstSentenceMs: [],
  tokens: 100,
};

const RUN: RunRecord = {
  time: "2026-12-27T10-00-00",
  commit: "abc1234+changes",
  model: "google/a-model, minimal reasoning",
  runs: 3,
  stopped: false,
  plays: [
    PLAY,
    { ...PLAY, verdict: "no_contact", firstSentenceMs: [1200, 2400, 900] },
    { ...PLAY, call: "b", verdict: "server_error", asWritten: false, problem: "It | broke." },
  ],
};

let directory = "";

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "run-files-"));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe("Given the files of a run", () => {
  describe("when a finished or a stopped run is written", () => {
    it.each([false, true])("then both files pass the format check (stopped: %s)", (stopped) => {
      const file = writeRun(directory, { ...RUN, stopped });

      expect(() =>
        execFileSync(
          FORMATTER,
          ["--config", CONFIG, "--check", file, path.join(directory, "latest.md")],
          { stdio: "pipe" },
        ),
      ).not.toThrow();
    });

    it("then the file reads back as the run that was written", () => {
      expect(readRun(writeRun(directory, RUN))).toEqual(RUN);
    });

    it("then a run with a very long problem reads back whole", () => {
      const long = { ...RUN, plays: [{ ...PLAY, problem: "x".repeat(2 * 1024 * 1024) }] };

      expect(readRun(writeRun(directory, long))).toEqual(long);
    });
  });

  describe("when a later write is cut off", () => {
    const MORE: RunRecord = { ...RUN, plays: [...RUN.plays, PLAY] };

    it("then the run's file still reads as the run written before", () => {
      const file = writeRun(directory, RUN);
      // A directory in the draft's place makes the write fail.
      mkdirSync(`${file}.draft`);

      expect(() => writeRun(directory, MORE)).toThrow();
      expect(readRun(file)).toEqual(RUN);
    });

    it("then the summary stays as it was", () => {
      writeRun(directory, RUN);
      const summary = path.join(directory, "latest.md");
      const before = readFileSync(summary, "utf8");
      mkdirSync(`${summary}.draft`);

      expect(() => writeRun(directory, MORE)).toThrow();
      expect(readFileSync(summary, "utf8")).toBe(before);
    });
  });

  describe("when a run written as stopped reaches its end", () => {
    it("then only the file of the finished run is left", () => {
      writeRun(directory, { ...RUN, stopped: true });
      const file = writeRun(directory, RUN);

      expect(readdirSync(path.join(directory, "runs"))).toEqual([path.basename(file)]);
    });
  });

  describe("when the newest other run is looked for", () => {
    it("then it is the latest one that is not the given file, and none when alone", () => {
      const first = writeRun(directory, RUN);
      expect(newestRun(directory, first)).toBeUndefined();

      const second = writeRun(directory, { ...RUN, time: "2026-12-28T10-00-00" });
      const third = writeRun(directory, { ...RUN, time: "2026-12-29T10-00-00" });

      expect(newestRun(directory, first)).toBe(third);
      expect(newestRun(directory, third)).toBe(second);
    });

    it("then a draft left behind is not taken for a run", () => {
      const first = writeRun(directory, RUN);
      writeFileSync(path.join(directory, "runs", "2027-01-01T10-00-00-a-model-3.json.draft"), "{");
      expect(newestRun(directory, first)).toBeUndefined();

      const second = writeRun(directory, { ...RUN, time: "2026-12-28T10-00-00" });

      expect(newestRun(directory, first)).toBe(second);
    });
  });
});
