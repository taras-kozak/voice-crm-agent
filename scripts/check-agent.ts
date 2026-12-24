// Runs typed conversations through the real model, the real call server and the real EspoCRM
// demo: a contact from start to save with a correction and a refusal, an account that matches
// twice, and an account named like an instruction. Prints every turn's timings against the
// 2-second target and the tokens used. Costs tokens, so it runs by hand only.
// Waits a minute between conversations, for the limit of a free key.
// Usage: pnpm check:agent [--keep]
import { ConfigError, loadConfig } from "../src/server/config.ts";
import { crmOpener } from "../src/server/crm/call.ts";
import { EspoDriver } from "../src/server/crm/driver.ts";
import { chosenModels } from "../src/server/llm/providers.ts";
import { runAgentCheck } from "./agent-check/run.ts";

const PAUSE_MS = 60_000;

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
  const { agentModel, agentReasoning } = config;
  const { provider, modelFor } = chosenModels(config);
  const key = config.modelKeys[agentModel.provider];
  if (key === undefined) {
    console.error(
      `No ${provider.name} key found. Put ${provider.keyVariable} in .env and run the check again.`,
    );
    return 1;
  }
  const checkKey = provider.checkKey(() => undefined);
  const answer = await checkKey(key, new AbortController().signal);
  if (answer !== "ok") {
    console.error(
      answer === "rejected"
        ? `${provider.name} refused the key in ${provider.keyVariable}. Set a working one and run the check again.`
        : `${provider.name} could not be reached, so the key was not checked. Run the check again ` +
            "when the network is back.",
    );
    return 1;
  }
  console.log(
    `Model ${agentModel.provider}/${agentModel.model}, reasoning ${agentReasoning}. CRM: ${config.espoUrl}`,
  );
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
      checkKey,
      openCrm: crm.open,
      inspected: login.call.driver,
      modelFor,
      keep: process.argv.includes("--keep"),
      signal,
      pauseMs: PAUSE_MS,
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
