// Starts the server: `pnpm dev` or `pnpm start`.
import { fileURLToPath } from "node:url";

import { createContactAgent } from "./agent/agent.ts";
import { ConfigError, loadConfig } from "./config.ts";
import { crmOpener } from "./crm/call.ts";
import { AddressCalls, CallSlots, DailyBudget } from "./limits.ts";
import { chosenModels } from "./llm/providers.ts";
import { consoleLogger } from "./log.ts";
import { createCallServer } from "./server.ts";

/**
 * How long a stop waits for the calls to close, a clicked save above all (up to 15 seconds). Less
 * than `stop_grace_period` in `compose.yaml`, after which Docker kills the server.
 */
const STOP_MS = 20_000;

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const log = consoleLogger();
  const { agentModel } = config;
  const { provider, modelFor, transcribe } = chosenModels(config);
  if (config.modelKeys[agentModel.provider] === undefined) {
    log("server_key_missing", {
      hint: `Every call needs the visitor's own ${provider.name} key. To give the server one, set ${provider.keyVariable} and restart the server.`,
    });
  }
  // The browser outlives the signal: `stop` closes it, after the saves that were clicked.
  const crm = crmOpener(config, { closeOnSignals: false, log });
  const budget = new DailyBudget(config.dailyTokenBudget);
  const server = createCallServer({
    config,
    log,
    slots: new CallSlots(config.maxConcurrentCalls),
    addressCalls: new AddressCalls(),
    budget,
    checkKey: provider.checkKey(log),
    transcribe,
    openCrm: crm.open,
    createAgent: createContactAgent({
      config,
      log,
      budget,
      modelFor,
    }),
    publicDir: fileURLToPath(new URL("../../public/", import.meta.url)),
  });

  const stop = () => {
    const limit = new Promise((resolve) => {
      setTimeout(resolve, STOP_MS);
    });
    Promise.race([server.close(), limit])
      .then(() => crm.shutdown())
      .catch(() => undefined)
      .finally(() => {
        process.exit(0);
      });
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  process.once("SIGHUP", stop);

  // An IPv6 address goes into brackets, as the browser writes it.
  const host = config.host.includes(":") ? `[${config.host}]` : config.host;
  server.http.once("error", (error) => {
    console.error(`Could not listen on ${host}:${config.port}: ${error.message}`);
    process.exitCode = 1;
  });
  server.http.listen(config.port, config.host, () => {
    log("listening", {
      address: `http://${host}:${config.port}`,
      model: `${agentModel.provider}/${agentModel.model}`,
      allowedOrigins: config.allowedOrigins.join(", "),
      accessCodeRequired: config.accessCode !== undefined,
    });
  });
}

main().catch((error: unknown) => {
  console.error(error instanceof ConfigError ? error.message : error);
  process.exitCode = 1;
});
