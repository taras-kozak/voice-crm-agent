// The Chromium processes a test started, to freeze and end them as the system would. Playwright
// starts each browser as the leader of a process group, which its helper processes stay in: a
// signal to the group reaches them all, and nothing of another program. Vitest runs each spec file in
// a process of its own, so the browsers found here are those of one file.
import { execFileSync } from "node:child_process";

import { until } from "./harness.ts";

interface ProcessLine {
  pid: number;
  parent: number;
  group: number;
  state: string;
}

function processes(): ProcessLine[] {
  const table = execFileSync("ps", ["-A", "-o", "pid=,ppid=,pgid=,stat="], { encoding: "utf8" });
  return table
    .trim()
    .split("\n")
    .map((line) => {
      const [pid, parent, group, state = ""] = line.trim().split(/\s+/);
      return { pid: Number(pid), parent: Number(parent), group: Number(group), state };
    });
}

/** The browsers this test process started and that still run, each by the id of its group. */
export function runningBrowsers(): number[] {
  return processes()
    .filter(({ pid, parent, group, state }) => {
      return parent === process.pid && group === pid && !state.startsWith("Z");
    })
    .map(({ group }) => group);
}

/** Sends a signal to a browser and all its helper processes. */
export function signalBrowser(browser: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-browser, signal);
  } catch (error) {
    // It has ended already.
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") {
      throw error;
    }
  }
}

/** Waits until no process of these browsers is left, helpers that outlived their browser included. */
export async function untilGone(browsers: Iterable<number>): Promise<void> {
  const groups = new Set(browsers);
  await until(
    () => !processes().some(({ group, state }) => groups.has(group) && !state.startsWith("Z")),
  );
}
