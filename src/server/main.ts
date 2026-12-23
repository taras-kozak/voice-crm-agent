// Starts the server: `pnpm dev` or `pnpm start`.
import { fileURLToPath } from "node:url";

import { createContactAgent } from "./agent/agent.ts";
import { geminiModel } from "./agent/gemini-model.ts";
import { ConfigError, loadConfig } from "./config.ts";
import { crmOpener } from "./crm/call.ts";
import { geminiKeyCheck, geminiTranscribe } from "./gemini.ts";
import { CallSlots, DailyBudget } from "./limits.ts";
import { consoleLogger } from "./log.ts";
import { createCallServer } from "./server.ts";

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const log = consoleLogger();
  if (config.geminiKey === undefined) {
    log("server_key_missing", {
      hint: "Every call needs the visitor's own Gemini key. To give the server one, set GEMINI_API_KEY and restart the server.",
    });
  }
  const crm = crmOpener(config);
  const budget = new DailyBudget(config.dailyTokenBudget);
  const server = createCallServer({
    config,
    log,
    slots: new CallSlots(config.maxConcurrentCalls),
    budget,
    checkKey: geminiKeyCheck(log),
    transcribe: geminiTranscribe(config.geminiTranscribeModel),
    openCrm: crm.open,
    createAgent: createContactAgent({
      config,
      log,
      budget,
      modelFor: (key) => geminiModel(key, config),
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
      allowedOrigins: config.allowedOrigins.join(", "),
      accessCodeRequired: config.accessCode !== undefined,
    });
  });
}

main().catch((error: unknown) => {
  console.error(error instanceof ConfigError ? error.message : error);
  process.exitCode = 1;
});
