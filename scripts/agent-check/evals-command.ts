// The command line of the evals: which calls to play and how often, or which runs to compare.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { loadConfig } from "../../src/server/config.ts";
import { chosenModels } from "../../src/server/llm/providers.ts";
import { CALLS, type Call } from "./calls.ts";
import { comparisonOf } from "./compare.ts";
import { runEvals, type EvalDeps } from "./evals.ts";
import { newestRun, readRun } from "./run-files.ts";
import { stopOnSignal } from "./stop-on-signal.ts";

const PAUSE_MS = 60_000;
const DEFAULT_RUNS = 3;
const DIRECTORY = fileURLToPath(new URL("../../docs/evals/", import.meta.url));

interface CommandDeps {
  environment: Record<string, string | undefined>;
  /** Stands in for the model, the pause and the directory in a test. */
  edge?: Partial<
    Pick<EvalDeps, "checkKey" | "modelFor" | "directory" | "pauseMs" | "settleMs" | "signal">
  >;
}

/** The commit the numbers belong to; `+changes` when the code differs from it. */
function commit(): string {
  const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
  const changes = git("status", "--porcelain", "--", ":/", ":(exclude,top)docs/evals");
  return `${git("rev-parse", "--short", "HEAD")}${changes === "" ? "" : "+changes"}`;
}

function compare(file: string): number {
  const other = newestRun(DIRECTORY, file);
  if (other === undefined) {
    console.error("There is no other run to compare with.");
    return 1;
  }
  const before = readRun(file);
  const after = readRun(other);
  if (after.time < before.time) {
    console.error("There is no later run to compare with.");
    return 1;
  }
  console.log(comparisonOf(before, after).join("\n"));
  return 0;
}

async function play(
  calls: readonly Call[],
  runs: number,
  { environment, edge = {} }: CommandDeps,
): Promise<number> {
  const config = loadConfig(environment);
  const { agentModel, agentReasoning } = config;
  const { provider, modelFor } = chosenModels(config);
  const key = config.modelKeys[agentModel.provider];
  if (key === undefined) {
    console.error(
      `No ${provider.name} key found. Put ${provider.keyVariable} in .env and run the evals again.`,
    );
    return 1;
  }
  const passed = await runEvals({
    config,
    calls,
    runs,
    commit: commit(),
    model: `${agentModel.provider}/${agentModel.model}, ${agentReasoning} reasoning`,
    directory: DIRECTORY,
    withSummary: calls.length === CALLS.length,
    pauseMs: PAUSE_MS,
    checkKey: provider.checkKey(() => undefined),
    modelFor,
    print: (line) => {
      console.log(line);
    },
    ...edge,
    signal: edge.signal ?? stopOnSignal("The plays finished so far are written."),
  });
  return passed ? 0 : 1;
}

/** Does what the arguments ask and returns the exit code. */
export async function evalsCommand(args: string[], deps: CommandDeps): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      runs: { type: "string" },
      call: { type: "string", multiple: true },
      compare: { type: "string" },
    },
  });
  if (values.compare !== undefined) {
    return compare(values.compare);
  }
  const runs = values.runs === undefined ? DEFAULT_RUNS : Number(values.runs);
  if (!Number.isInteger(runs) || runs < 1) {
    console.error("--runs takes a whole number of at least 1.");
    return 1;
  }
  const unknown = values.call?.filter((id) => !CALLS.some((call) => call.id === id)) ?? [];
  if (unknown.length > 0) {
    const known = CALLS.map((call) => call.id).join(", ");
    console.error(`No call named ${unknown.join(", ")}. The calls are: ${known}.`);
    return 1;
  }
  return play(
    values.call === undefined ? CALLS : CALLS.filter(({ id }) => values.call?.includes(id)),
    runs,
    deps,
  );
}
