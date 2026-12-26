// The evals: plays the calls of `agent-check/calls.ts` several times each on the real model, with
// an in-memory CRM, and writes how often each went right to `docs/evals/`. Costs tokens, so it
// runs by hand only.
// Usage: pnpm eval [--runs N]      play, three times each call by default
//        pnpm eval --call <id> ...  play only these calls, and leave latest.md as it is
//        pnpm eval --compare <run>  what changed from that run's file to the newest later one
import { ConfigError } from "../src/server/config.ts";
import { evalsCommand } from "./agent-check/evals-command.ts";

try {
  process.exitCode = await evalsCommand(process.argv.slice(2), { environment: process.env });
} catch (error) {
  if (!(error instanceof ConfigError)) {
    throw error;
  }
  console.error(error.message);
  process.exitCode = 1;
}
