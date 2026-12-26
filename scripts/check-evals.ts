// The evals: plays the calls of `agent-check/calls.ts` several times each on the real model, with
// an in-memory CRM, and writes how often each went right to `docs/evals/`. Costs tokens, so it
// runs by hand only.
// Usage: pnpm eval [--runs N]      play, three times each call by default
//        pnpm eval --compare <run>  what changed between that run's file and the newest other one
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { ConfigError, loadConfig } from "../src/server/config.ts";
import { chosenModels } from "../src/server/llm/providers.ts";
import { CALLS } from "./agent-check/calls.ts";
import { comparisonOf } from "./agent-check/compare.ts";
import { runEvals } from "./agent-check/evals.ts";
import { newestRun, readRun } from "./agent-check/run-files.ts";
import { stopOnSignal } from "./agent-check/stop-on-signal.ts";

const PAUSE_MS = 60_000;
const DEFAULT_RUNS = 3;
const DIRECTORY = fileURLToPath(new URL("../docs/evals/", import.meta.url));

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
  const [before, after] = [readRun(file), readRun(other)].toSorted((a, b) =>
    a.time.localeCompare(b.time),
  );
  if (before !== undefined && after !== undefined) {
    console.log(comparisonOf(before, after).join("\n"));
  }
  return 0;
}

async function play(runs: number): Promise<number> {
  const config = loadConfig(process.env);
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
    calls: CALLS,
    runs,
    commit: commit(),
    model: `${agentModel.provider}/${agentModel.model}, ${agentReasoning} reasoning`,
    directory: DIRECTORY,
    pauseMs: PAUSE_MS,
    checkKey: provider.checkKey(() => undefined),
    modelFor,
    signal: stopOnSignal("The plays finished so far are written."),
    print: (line) => {
      console.log(line);
    },
  });
  return passed ? 0 : 1;
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: { runs: { type: "string" }, compare: { type: "string" } },
  });
  if (values.compare !== undefined) {
    return compare(values.compare);
  }
  const runs = values.runs === undefined ? DEFAULT_RUNS : Number(values.runs);
  if (!Number.isInteger(runs) || runs < 1) {
    console.error("--runs takes a whole number of at least 1.");
    return 1;
  }
  return play(runs);
}

try {
  process.exitCode = await main();
} catch (error) {
  if (!(error instanceof ConfigError)) {
    throw error;
  }
  console.error(error.message);
  process.exitCode = 1;
}
