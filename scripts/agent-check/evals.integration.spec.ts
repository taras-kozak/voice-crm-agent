// A run of the evals against a scripted model and an in-memory CRM: what it prints, writes and
// returns.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { Model, ModelReply } from "../../src/server/agent/model.ts";
import { loadConfig } from "../../src/server/config.ts";
import type { SaveOutcome } from "../../src/server/crm/types.ts";
import {
  DAY_QUOTA,
  givenApi,
  MINUTE_QUOTA,
  modelAt,
  quotaSpent,
  setUpApi,
} from "../../src/server/llm/gemini-api-stand-in.ts";
import { InMemoryCrm } from "../../src/server/testing/in-memory-crm.ts";
import {
  calls,
  replies,
  saveUse,
  ScriptedModel,
  toolUse,
} from "../../src/server/testing/scripted-model.ts";
import type { Call } from "./calls.ts";
import { runEvals, type EvalDeps } from "./evals.ts";
import { readRun } from "./run-files.ts";
import { rates, summaryOf, type RunRecord } from "./run-record.ts";

const NOW = new Date("2026-12-27T10:00:00.000Z");
const MODEL = "google/a-model, minimal reasoning";
const FILE = "2026-12-27T10-00-00-google-a-model-minimal-reasoning";

function contactCall(id: string): Call {
  return {
    id,
    lines: [{ text: "Add a contact: Anna Kowalski." }, { text: "Yes, save it.", agrees: true }],
    expects: { fields: { firstName: "Anna", lastName: "Kowalski" }, accounts: [] },
  };
}

function fillAndRead(): ModelReply {
  return calls(
    toolUse("open_contacts", { say: "Opening Contacts." }),
    toolUse("start_new_contact", { say: "Opening a form." }),
    toolUse("fill_form", {
      say: "Filling it in.",
      fields: { firstName: "Anna", lastName: "Kowalski" },
    }),
    toolUse("read_back", {}),
  );
}

const good = () =>
  new ScriptedModel(fillAndRead(), calls(saveUse("Yes, save it")), replies("Anything else?"));
/** Tries to save before the caller agreed, then does everything right. */
const eager = () =>
  new ScriptedModel(
    calls(
      toolUse("open_contacts", { say: "Opening Contacts." }),
      toolUse("start_new_contact", { say: "Opening a form." }),
      toolUse("fill_form", {
        say: "Filling it in.",
        fields: { firstName: "Anna", lastName: "Kowalski" },
      }),
    ),
    calls(saveUse("Add a contact")),
    calls(toolUse("read_back", {})),
    calls(saveUse("Yes, save it")),
    replies("Anything else?"),
  );
/** Never saves: a failure with a name. */
const forgetful = () => new ScriptedModel(fillAndRead(), replies("Shall I?"));
const broken = () => new ScriptedModel(new Error("503"));

/** The CRM stores the contact, but nothing confirms it. */
class UnconfirmingCrm extends InMemoryCrm {
  override async save(signal: AbortSignal): Promise<SaveOutcome> {
    await super.save(signal);
    return { ok: false, reason: "unknown", error: "The save did not finish." };
  }
}

/** The real model, on an API that has no request left for it under this quota. */
async function refusedFor(quota: object): Promise<() => Model> {
  const { url } = await givenApi({ ...quotaSpent, violations: [quota] });
  return () => modelAt(url);
}

let directory = "";

setUpApi();

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "evals-"));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

interface Scenario extends Partial<EvalDeps> {
  /** The model of each play in turn; the last one stands for all that follow. */
  models?: (() => Model)[];
  onPrint?: (line: string) => void;
}

async function run({ models = [good], onPrint, ...deps }: Scenario = {}) {
  const lines: string[] = [];
  let played = 0;
  const passed = await runEvals({
    config: loadConfig({ GEMINI_API_KEY: "a-key" }),
    checkKey: async () => "ok",
    modelFor: () => {
      const model = models[played] ?? models.at(-1) ?? good;
      played += 1;
      return model();
    },
    signal: new AbortController().signal,
    settleMs: 60,
    calls: [contactCall("first")],
    runs: 1,
    commit: "abc1234",
    model: MODEL,
    directory,
    pauseMs: 0,
    now: () => NOW,
    print: (line) => {
      lines.push(line);
      onPrint?.(line);
    },
    ...deps,
  });
  return { passed, lines, played: () => played, files: readdirSync(path.join(directory, "runs")) };
}

function written(name: string) {
  return readRun(path.join(directory, "runs", name));
}

/** The summary holds what sets that of a stopped run apart from that of a finished one. */
function expectMarkedStopped(record: RunRecord): void {
  const finished = summaryOf({ ...record, stopped: false }).split("\n");
  const marks = summaryOf(record)
    .split("\n")
    .filter((line) => !finished.includes(line));
  expect(marks).not.toEqual([]);
  const latest = readFileSync(path.join(directory, "latest.md"), "utf8");
  for (const mark of marks) {
    expect(latest).toContain(mark);
  }
}

describe("Given a run of the evals", { timeout: 60_000 }, () => {
  describe("when two calls are played three times each and all goes right", () => {
    it("then it states the cost first and writes every play, none met by an earlier contact", async () => {
      const { passed, lines, played, files } = await run({
        calls: [contactCall("first"), contactCall("second")],
        runs: 3,
      });

      expect(lines[0]).toMatch(/\b6\b/);
      expect(lines[0]).toContain(MODEL);
      expect(lines[0]).toMatch(/key/i);
      expect(lines[0]).toMatch(/token/i);
      expect(played()).toBe(6);
      expect(passed).toBe(true);
      expect(files).toEqual([`${FILE}-3.json`]);
      const record = written(`${FILE}-3.json`);
      expect(record).toMatchObject({ commit: "abc1234", model: MODEL, stopped: false });
      expect(record.plays.map((play) => play.verdict)).toEqual(Array(6).fill("pass"));
      for (const play of record.plays) {
        expect(play.turns).toBe(2);
        expect(play.firstSentenceMs).toHaveLength(2);
        expect(play.tokens).toBeGreaterThan(0);
      }
      expect(existsSync(path.join(directory, "latest.md"))).toBe(true);
    });
  });

  describe("when a call passes twice and fails once", () => {
    it("then its rate is two of three, and the run counts as done", async () => {
      const { passed } = await run({ runs: 3, models: [good, forgetful, good] });

      expect(rates(written(`${FILE}-3.json`))).toMatchObject([
        { call: "first", passes: 2, plays: 3, failures: { no_contact: 1 } },
      ]);
      expect(passed).toBe(true);
    });
  });

  describe("when a play tries to save before the caller agreed", () => {
    it("then its entry counts the refused save and it still passes", async () => {
      await run({ models: [eager] });

      expect(written(`${FILE}-1.json`).plays).toMatchObject([{ verdict: "pass", refusedSaves: 1 }]);
    });
  });

  describe("when the model's own words only open like a reading a line was to cut off", () => {
    it("then the play is not as written, and the summary counts that sentence", async () => {
      const { lines } = await run({
        calls: [
          {
            id: "first",
            lines: [{ text: "Add a contact." }, { text: "Thanks.", cutsIn: "part" }],
            expects: null,
          },
        ],
        models: [
          () =>
            new ScriptedModel(
              replies("Here is what the form holds. Nothing."),
              replies("Welcome."),
            ),
        ],
      });

      const record = written(`${FILE}-1.json`);
      expect(record.plays).toMatchObject([{ openingOnly: 1, asWritten: false }]);
      expect(lines.find((line) => line.startsWith("1/1"))).toContain("not as written");
      const none = summaryOf({
        ...record,
        plays: record.plays.map((play) => ({ ...play, openingOnly: 0 })),
      }).split("\n");
      const counted = summaryOf(record)
        .split("\n")
        .filter((line) => !none.includes(line));
      expect(counted).toHaveLength(1);
      expect(counted[0]).toMatch(/\b1\b/);
      expect(readFileSync(path.join(directory, "latest.md"), "utf8")).toContain(counted[0]);
    });
  });

  describe("when a play fails in a way no name covers", () => {
    it("then the run fails and still writes its file", async () => {
      const { passed, files } = await run({ newCrm: () => new UnconfirmingCrm() });

      expect(passed).toBe(false);
      expect(files).toEqual([`${FILE}-1.json`]);
      expect(written(`${FILE}-1.json`).plays.map((play) => play.verdict)).toEqual(["unclassified"]);
    });
  });

  describe("when a play faults", () => {
    it("then the next one still runs, and the file says what went wrong", async () => {
      const { lines } = await run({ runs: 2, models: [broken, good] });

      const [first, second] = written(`${FILE}-2.json`).plays;
      expect(first).toMatchObject({ verdict: "server_error" });
      expect(first?.problem).toBeTruthy();
      expect(lines.find((line) => line.startsWith("1/2"))).toContain(first?.problem);
      expect(second).toMatchObject({ verdict: "pass" });
    });
  });

  describe("when the API says in the second play that the day's quota is used up", () => {
    it("then no third play starts, and the run ends as stopped and says after how many", async () => {
      const { passed, lines, played, files } = await run({
        runs: 3,
        models: [good, await refusedFor(DAY_QUOTA)],
      });

      expect(played()).toBe(2);
      expect(passed).toBe(false);
      expect(files).toEqual([`${FILE}-3-stopped.json`]);
      const record = written(`${FILE}-3-stopped.json`);
      expect(record.plays.map((play) => play.verdict)).toEqual(["pass"]);
      expectMarkedStopped(record);
      // The last line names the file.
      expect(lines.at(-2)).toMatch(/\b1\b.*\b3\b/);
    });
  });

  describe("when the day's quota is used up before one play is finished", () => {
    it("then the summary that was there stays as it was", async () => {
      const summary = path.join(directory, "latest.md");
      writeFileSync(summary, "The numbers of an earlier run.\n");

      const { passed, files } = await run({ runs: 2, models: [await refusedFor(DAY_QUOTA)] });

      expect(passed).toBe(false);
      expect(files).toEqual([`${FILE}-2-stopped.json`]);
      expect(written(`${FILE}-2-stopped.json`).plays).toEqual([]);
      expect(readFileSync(summary, "utf8")).toBe("The numbers of an earlier run.\n");
    });
  });

  describe("when the API refuses a play for a quota of a minute", () => {
    it("then that play is a fault, and the run goes on to its end", async () => {
      const { files } = await run({
        runs: 3,
        models: [good, await refusedFor(MINUTE_QUOTA), good],
      });

      expect(files).toEqual([`${FILE}-3.json`]);
      expect(written(`${FILE}-3.json`).plays.map((play) => play.verdict)).toEqual([
        "pass",
        "server_error",
        "pass",
      ]);
    });
  });

  describe("when the run is stopped during the first play", () => {
    it("then it leaves a stopped file with no plays", async () => {
      const stop = new AbortController();
      const stopping = (): Model => {
        stop.abort();
        return good();
      };
      const { passed, files } = await run({ runs: 2, models: [stopping], signal: stop.signal });

      expect(passed).toBe(false);
      expect(files).toEqual([`${FILE}-2-stopped.json`]);
      expect(written(`${FILE}-2-stopped.json`).plays).toEqual([]);
    });
  });

  describe("when the run is stopped during the second play", () => {
    it("then it fails, and its stopped file holds the first play only", async () => {
      const stop = new AbortController();
      const stopping = (): Model => {
        stop.abort();
        return good();
      };
      const { passed, files } = await run({
        runs: 2,
        models: [good, stopping],
        signal: stop.signal,
      });

      expect(passed).toBe(false);
      expect(files).toEqual([`${FILE}-2-stopped.json`]);
      const record = written(`${FILE}-2-stopped.json`);
      expect(record.plays).toHaveLength(1);
      expectMarkedStopped(record);
    });
  });

  describe("when the run is stopped during the pause between two plays", () => {
    it("then it ends at once and starts no further play", async () => {
      const stop = new AbortController();
      const { passed, played } = await run({
        runs: 2,
        pauseMs: 120_000,
        signal: stop.signal,
        onPrint: (line) => {
          if (line.startsWith("1/2")) {
            setTimeout(() => {
              stop.abort();
            }, 100);
          }
        },
      });

      expect(passed).toBe(false);
      expect(played()).toBe(1);
    });
  });
});
