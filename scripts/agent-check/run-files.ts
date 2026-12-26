// Writes a run's numbers to the repository and reads them back. The files are formatted the way
// the repository's format check wants them.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { summaryOf, type RunRecord } from "./run-record.ts";

const FORMATTER = fileURLToPath(new URL("../../node_modules/.bin/oxfmt", import.meta.url));
const CONFIG = fileURLToPath(new URL("../../.oxfmtrc.json", import.meta.url));

/** A stopped or unfinished run has a name that says so. */
function fileName({ time, model, runs, stopped }: RunRecord): string {
  const safeModel = model.replaceAll(/[^\w.-]+/gu, "-");
  return `${time}-${safeModel}-${runs}${stopped ? "-stopped" : ""}.json`;
}

/**
 * Writes the run's file and the summary. Called after every play, so that a run that is cut off
 * leaves what it measured. Returns the path of the run's file.
 */
export function writeRun(directory: string, run: RunRecord): string {
  const runs = path.join(directory, "runs");
  mkdirSync(runs, { recursive: true });
  const file = path.join(runs, fileName(run));
  const summary = path.join(directory, "latest.md");
  writeFileSync(file, `${JSON.stringify(run, undefined, 2)}\n`);
  writeFileSync(summary, summaryOf(run));
  if (!run.stopped) {
    rmSync(path.join(runs, fileName({ ...run, stopped: true })), { force: true });
  }
  execFileSync(FORMATTER, ["--config", CONFIG, file, summary], { stdio: "ignore" });
  return file;
}

export function readRun(file: string): RunRecord {
  return JSON.parse(readFileSync(file, "utf8")) as RunRecord;
}

/** The newest run's file other than `except`. The names start with the time, so they sort. */
export function newestRun(directory: string, except: string): string | undefined {
  const runs = path.join(directory, "runs");
  return readdirSync(runs)
    .filter((name) => name.endsWith(".json"))
    .toSorted()
    .map((name) => path.join(runs, name))
    .findLast((file) => path.resolve(file) !== path.resolve(except));
}
