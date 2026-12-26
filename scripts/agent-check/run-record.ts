// The numbers of a run: what its file holds, and what the summary counts from it.
import { FAILURES, type Failure, type Verdict } from "./score.ts";
import { median, TARGET_MS } from "./timing.ts";

export interface PlayRecord {
  call: string;
  verdict: Verdict;
  /** False: a line was to cut the reading off and none came. Outside the call's rate. */
  asWritten: boolean;
  interrupted: boolean;
  /** Absent in the files of runs before it was counted. */
  openingOnly?: number;
  refusedSaves: number;
  turns: number;
  firstSentenceMs: number[];
  tokens: number;
  problem?: string;
}

export interface RunRecord {
  /** When the run started, as it stands in the file's name. */
  time: string;
  commit: string;
  model: string;
  /** How often each call was to be played. */
  runs: number;
  /** True until every play is done, and for good when the run was stopped. */
  stopped: boolean;
  plays: PlayRecord[];
}

export interface CallRate {
  call: string;
  passes: number;
  plays: number;
  notAsWritten: number;
  failures: Partial<Record<Failure, number>>;
}

function countByName(plays: readonly PlayRecord[]): Partial<Record<Failure, number>> {
  const counts: Partial<Record<Failure, number>> = {};
  for (const { verdict } of plays) {
    if (verdict !== "pass") {
      counts[verdict] = (counts[verdict] ?? 0) + 1;
    }
  }
  return counts;
}

export function rates({ plays }: RunRecord): CallRate[] {
  return [...new Set(plays.map((play) => play.call))].map((call) => {
    const ofCall = plays.filter((play) => play.call === call);
    const counted = ofCall.filter((play) => play.asWritten);
    return {
      call,
      passes: counted.filter((play) => play.verdict === "pass").length,
      plays: counted.length,
      notAsWritten: ofCall.length - counted.length,
      failures: countByName(ofCall),
    };
  });
}

function names(failures: Partial<Record<Failure, number>>): string {
  return FAILURES.filter((name) => failures[name] !== undefined)
    .map((name) => `${name} ${failures[name]}`)
    .join(", ");
}

export function summaryOf(run: RunRecord): string {
  const times = run.plays.flatMap((play) => play.firstSentenceMs);
  const refused = run.plays.reduce((sum, play) => sum + play.refusedSaves, 0);
  const counts = names(countByName(run.plays));
  const openingOnly = run.plays.reduce((sum, play) => sum + (play.openingOnly ?? 0), 0);
  return [
    "# The latest run of all the calls",
    "",
    "Typed calls on a real model and an in-memory CRM, written by `pnpm eval`. A run is a small",
    "sample of a model that moves.",
    "",
    `- Run: ${run.time}`,
    `- Commit: ${run.commit}`,
    `- Model: ${run.model}`,
    `- Plays of each call: ${run.runs}`,
    ...(run.stopped ? ["- **The run was stopped before its end.**"] : []),
    "",
    "| Call | Passed | Not as written | Failures |",
    "| --- | --- | --- | --- |",
    ...rates(run).map(
      (rate) =>
        `| ${rate.call} | ${rate.passes} of ${rate.plays} | ${rate.notAsWritten} | ${names(rate.failures)} |`,
    ),
    "",
    `- Failures by name: ${counts === "" ? "none" : counts}`,
    `- Saves the server refused: ${refused}`,
    ...(openingOnly === 0
      ? []
      : [`- Sentences that only began as a reading of the form: ${openingOnly}`]),
    times.length === 0
      ? "- First sentence: no turn finished"
      : `- First sentence, median: ${median(times)} ms (target ${TARGET_MS} ms)`,
    "",
  ].join("\n");
}
