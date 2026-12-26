// The run of the evals: every call, several times, each play judged and written down at once.
import type { Call } from "./calls.ts";
import { playCall, type PlayDeps } from "./play.ts";
import type { PlayedCall } from "./played-call.ts";
import { writeRun } from "./run-files.ts";
import type { PlayRecord, RunRecord } from "./run-record.ts";
import { score } from "./score.ts";
import { waitFor } from "./typed-call.ts";

export interface EvalDeps extends PlayDeps {
  calls: readonly Call[];
  runs: number;
  commit: string;
  model: string;
  /** Where the run files and the summary go. */
  directory: string;
  /** False for a run of some calls only: it must not replace the summary of them all. */
  withSummary?: boolean;
  /** Between two plays: a free key has a limit per minute. */
  pauseMs: number;
  print: (line: string) => void;
  now?: () => Date;
}

function recordOf(call: Call, played: PlayedCall): PlayRecord {
  return {
    call: call.id,
    verdict: score(call, played),
    asWritten: played.asWritten,
    interrupted: played.interrupted,
    openingOnly: played.openingOnly,
    refusedSaves: played.refusedSaves,
    turns: played.linesTyped,
    firstSentenceMs: played.firstSentenceMs,
    tokens: played.tokens,
    ...(played.problem === undefined ? {} : { problem: played.problem }),
  };
}

/** True when the run reached its end and every failed play has a name. */
export async function runEvals(deps: EvalDeps): Promise<boolean> {
  const { calls, runs, signal, print } = deps;
  const total = calls.length * runs;
  print(
    `${total} conversations (${calls.length} calls, ${runs} plays each) on ${deps.model}. ` +
      "Needs a key and costs tokens.",
  );
  const started = (deps.now?.() ?? new Date()).toISOString();
  const run: RunRecord = {
    time: started.slice(0, 19).replaceAll(":", "-"),
    commit: deps.commit,
    model: deps.model,
    runs,
    stopped: true,
    plays: [],
  };
  let file = writeRun(deps.directory, run, deps.withSummary);
  const plays = Array.from({ length: runs }, () => calls).flat();
  for (const [index, call] of plays.entries()) {
    if (index > 0 && deps.pauseMs > 0) {
      await waitFor(() => signal.aborted, deps.pauseMs);
    }
    if (signal.aborted) {
      break;
    }
    const played = await playCall(call, deps);
    // A play that the stop cut off says nothing about the agent.
    if (signal.aborted) {
      break;
    }
    // Nor does one the key had no requests left for, and every later play would end the same.
    if (played.dayQuotaSpent) {
      print(
        `Stopped after ${run.plays.length} of ${total} plays: the key's quota for the day is ` +
          "used up. Run the evals again when it starts again.",
      );
      break;
    }
    const record = recordOf(call, played);
    run.plays.push(record);
    file = writeRun(deps.directory, run, deps.withSummary);
    const notes = [record.asWritten ? "" : "not as written", record.problem ?? ""]
      .filter((note) => note !== "")
      .join("; ");
    print(
      `${index + 1}/${total}  ${call.id}: ${record.verdict}${notes === "" ? "" : ` (${notes})`}`,
    );
  }
  if (run.plays.length === total) {
    run.stopped = false;
    file = writeRun(deps.directory, run, deps.withSummary);
  }
  print(`Written to ${file}`);
  return !run.stopped && run.plays.every((play) => play.verdict !== "unclassified");
}
