// Runs typed conversations through the real model, the real call server and the real EspoCRM
// demo: a contact from start to save with a correction and a refusal, an account that matches
// twice, and an account named like an instruction. Prints every turn's timings against the
// 2-second target and the tokens used. Costs tokens, so it runs by hand only.
// Usage: pnpm check:agent [--keep]
import { claudeModel } from "../src/server/agent/model.ts";
import { claudeClient, connectClaude } from "../src/server/claude.ts";
import { ConfigError, loadConfig } from "../src/server/config.ts";
import { crmOpener } from "../src/server/crm/call.ts";
import { EspoDriver } from "../src/server/crm/driver.ts";
import { runAgentCheck } from "./agent-check/run.ts";

/**
 * Ctrl+C or a closed terminal stops the conversation, and the check still cleans up. A second
 * Ctrl+C ends the process at once.
 */
function stopOnSignal(): AbortSignal {
  const stop = new AbortController();
  const onSignal = () => {
    if (!stop.signal.aborted) {
      console.log("\nStopping. The check first deals with the contacts it saved.");
      stop.abort();
    }
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  // A closing terminal sends this more than once, and what is printed after it fails to write:
  // neither may end the process before the clean-up.
  process.on("SIGHUP", onSignal);
  for (const stream of [process.stdout, process.stderr]) {
    stream.on("error", () => undefined);
  }
  return stop.signal;
}

async function main(): Promise<number> {
  const config = loadConfig(process.env);
  const logged = new Set<string>();
  const claude = await connectClaude((event) => {
    logged.add(event);
  });
  if (!(await claude.hasServerCredential())) {
    console.error(
      logged.has("server_credential_unchecked")
        ? "The Claude API could not be reached, so the credential was not checked. Run the " +
            "check again when the network is back."
        : "No working Claude credential found. Put ANTHROPIC_API_KEY in .env, or sign in " +
            "with `ant auth login`, and run the check again.",
    );
    return 1;
  }
  console.log(`Model ${config.model}, effort ${config.effort}. CRM: ${config.espoUrl}`);
  // The browser outlives a signal: the clean-up needs it.
  const crm = crmOpener(config, { closeOnSignals: false });
  const signal = stopOnSignal();
  let passed: boolean;
  try {
    const login = await crm.open();
    if (!login.ok) {
      throw new Error(login.error);
    }
    if (!(login.call.driver instanceof EspoDriver)) {
      throw new Error("The check needs the real CRM driver.");
    }
    passed = await runAgentCheck({
      config,
      claude,
      openCrm: crm.open,
      inspected: login.call.driver,
      modelFor: (visitorKey) => claudeModel(claudeClient(visitorKey?.key), config),
      keep: process.argv.includes("--keep"),
      signal,
      print: (line) => {
        console.log(line);
      },
    });
  } finally {
    await crm.shutdown();
  }
  console.log(
    passed
      ? "\nAgent check passed. Read the replies marked `read` above."
      : "\nAgent check FAILED.",
  );
  return passed ? 0 : 1;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(error instanceof ConfigError ? error.message : error);
    process.exitCode = 1;
  },
);
