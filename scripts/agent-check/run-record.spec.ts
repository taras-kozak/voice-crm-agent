// What the summary and the comparison count from the numbers of a run.
import { describe, expect, it } from "vitest";

import { comparisonOf } from "./compare.ts";
import { rates, summaryOf, type PlayRecord, type RunRecord } from "./run-record.ts";
import { TARGET_MS } from "./timing.ts";

function play(call: string, given: Partial<PlayRecord> = {}): PlayRecord {
  return {
    call,
    verdict: "pass",
    asWritten: true,
    interrupted: false,
    refusedSaves: 0,
    turns: 2,
    firstSentenceMs: [],
    tokens: 100,
    ...given,
  };
}

function runOf(plays: PlayRecord[], given: Partial<RunRecord> = {}): RunRecord {
  return {
    time: "2026-12-27T10-00-00",
    commit: "abc1234",
    model: "model-one",
    runs: 3,
    stopped: false,
    plays,
    ...given,
  };
}

const MIXED = runOf([
  play("steady", { refusedSaves: 2 }),
  play("steady", { verdict: "no_contact", refusedSaves: 3 }),
  play("steady", { asWritten: false, verdict: "no_contact" }),
  play("shaky", { verdict: "server_error" }),
]);

describe("Given the numbers of a run", () => {
  describe("when a play was not played as written", () => {
    it("then it stands outside the call's passes over plays and is counted apart", () => {
      expect(rates(MIXED)).toEqual([
        { call: "steady", passes: 1, plays: 2, notAsWritten: 1, failures: { no_contact: 2 } },
        { call: "shaky", passes: 0, plays: 1, notAsWritten: 0, failures: { server_error: 1 } },
      ]);
    });
  });

  describe("when the summary is written", () => {
    it("then it gives each call's passes, the failures worst first and the refused saves", () => {
      const summary = summaryOf(MIXED);

      expect(summary).toMatch(/\| steady \| 1 of 2 \| 1 \|/);
      expect(summary).toMatch(/\| shaky \| 0 of 1 \| 0 \|/);
      expect(summary).toMatch(/server_error 1, no_contact 2/);
      const noneRefused = summaryOf({
        ...MIXED,
        plays: MIXED.plays.map((given) => ({ ...given, refusedSaves: 0 })),
      }).split("\n");
      const counted = summary.split("\n").filter((line) => !noneRefused.includes(line));
      expect(counted).toHaveLength(1);
      expect(counted[0]).toMatch(/\b5\b/);
    });

    it("then it adds up the sentences that only began as a reading, also over older plays", () => {
      const counted = runOf([
        play("a", { openingOnly: 2 }),
        play("a", { openingOnly: 3 }),
        play("a"),
      ]);
      const none = summaryOf(runOf([play("a"), play("a"), play("a")])).split("\n");

      const added = summaryOf(counted)
        .split("\n")
        .filter((line) => !none.includes(line));

      expect(added).toHaveLength(1);
      expect(added[0]).toMatch(/\b5\b/);
    });

    it("then it says nothing of such sentences when there were none", () => {
      const summary = summaryOf(runOf([play("a", { openingOnly: 0 }), play("a")]));

      const withOne = summaryOf(runOf([play("a", { openingOnly: 1 }), play("a")]));
      expect(summary.split("\n")).toHaveLength(withOne.split("\n").length - 1);
      expect(summary).not.toContain("NaN");
    });

    it.each<[string, number[][], number]>([
      ["an odd number of turns", [[900, 3000], [100]], 900],
      [
        "an even number of turns",
        [
          [900, 3000],
          [100, 1100],
        ],
        1000,
      ],
    ])("then it gives the median against the target, for %s", (_what, times, median) => {
      const summary = summaryOf(
        runOf(times.map((firstSentenceMs) => play("a", { firstSentenceMs }))),
      );

      expect(summary).toContain(`${median} ms (target ${TARGET_MS} ms)`);
    });

    it("then it gives no time when no turn finished", () => {
      expect(summaryOf(runOf([play("a")]))).not.toMatch(/\d ms/);
    });

    it("then only a stopped run is marked as stopped", () => {
      const finished = summaryOf(runOf([])).split("\n");
      const stopped = summaryOf(runOf([], { stopped: true })).split("\n");

      expect(stopped).toEqual(expect.arrayContaining(finished));
      expect(stopped).toHaveLength(finished.length + 1);
    });
  });

  describe("when two runs are compared", () => {
    const before = runOf([play("same"), play("changed"), play("gone")]);
    const after = runOf(
      [
        play("same"),
        play("changed", { verdict: "no_contact" }),
        play("changed", { asWritten: false }),
        play("new"),
      ],
      { commit: "def5678", model: "model-two", runs: 5, time: "2026-12-28T10-00-00" },
    );

    it("then it shows both runs and only the calls that differ", () => {
      const [first, second, ...changes] = comparisonOf(before, after);

      expect(first).toMatch(/abc1234.*model-one.*\b3\b/);
      expect(second).toMatch(/def5678.*model-two.*\b5\b/);
      expect(changes).toHaveLength(3);
      expect(changes[0]).toMatch(/changed: 1 of 1 -> 0 of 1, 1\D.*no_contact 1/);
      expect(changes[1]).toMatch(/gone: 1 of 1 -> /);
      expect(changes[2]).toMatch(/new: .* -> 1 of 1/);
    });

    it("then a run compared with itself has the two runs and one line more", () => {
      expect(comparisonOf(before, before)).toHaveLength(3);
    });

    it("then a stopped run is marked in its own header only", () => {
      const [first, second] = comparisonOf(before, before);
      const [finished, stopped] = comparisonOf(before, { ...before, stopped: true });

      expect(finished).toBe(first);
      expect(stopped).not.toBe(second);
    });
  });
});
