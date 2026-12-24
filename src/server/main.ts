// Starts the server: `pnpm dev` or `pnpm start`.
import { fileURLToPath } from "node:url";

import { createContactAgent } from "./agent/agent.ts";
import { ConfigError, loadConfig } from "./config.ts";
import { crmOpener } from "./crm/call.ts";
import { CallSlots, DailyBudget } from "./limits.ts";
import { PROVIDERS } from "./llm/providers.ts";
import { consoleLogger } from "./log.ts";
import { createCallServer } from "./server.ts";

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const log = consoleLogger();
  const { agentModel, transcribeModel } = config;
  const provider = PROVIDERS[agentModel.provider];
  if (config.modelKeys[agentModel.provider] === undefined) {
    log("server_key_missing", {
      hint: `Every call needs the visitor's own ${provider.name} key. To give the server one, set ${provider.keyVariable} and restart the server.`,
    });
  }
  const crm = crmOpener(config);
  const budget = new DailyBudget(config.dailyTokenBudget);
  const server = createCallServer({
    config,
    log,
    slots: new CallSlots(config.maxConcurrentCalls),
    budget,
    checkKey: provider.checkKey(log),
    transcribe:
      transcribeModel && PROVIDERS[transcribeModel.provider].transcribe(transcribeModel.model),
    openCrm: crm.open,
    createAgent: createContactAgent({
      config,
      log,
      budget,
      modelFor: (key) =>
        provider.model(key, { model: agentModel.model, reasoning: config.agentReasoning }),
    }),
    publicDir: fileURLToPath(new URL("../../public/", import.meta.url)),
  });

  const stop = () => {
    Promise.all([server.close(), crm.shutdown()])
      .catch(() => undefined)
      .finally(() => {
        process.exit(0);
      });
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);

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
