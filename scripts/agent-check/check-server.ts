// The real call server on a free port, as the checks run it: the model and the CRM are given, what
// it logs and what its models use are counted.
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";

import { createContactAgent } from "../../src/server/agent/agent.ts";
import type { ModelFor } from "../../src/server/agent/model.ts";
import type { Config } from "../../src/server/config.ts";
import type { CrmCall, OpenCrm } from "../../src/server/crm/call.ts";
import { AddressCalls, CallSlots, DailyBudget } from "../../src/server/limits.ts";
import type { CheckKey } from "../../src/server/model-api.ts";
import { createCallServer } from "../../src/server/server.ts";
import type { InMemoryCrm } from "../../src/server/testing/in-memory-crm.ts";
import type { ServerEvents } from "./server-events.ts";
import type { Usage } from "./usage.ts";

export const TURN_TIMEOUT_MS = 180_000;
/** How long a call may take to close its browser before a check looks at what it left. */
export const CALL_CLOSE_TIMEOUT_MS = 20_000;

/** An in-memory CRM as the server takes it: with no screen to show and no browser to lose. */
export function memoryCall(crm: InMemoryCrm): CrmCall {
  return {
    driver: crm,
    startScreen: async () => ({
      ack: () => undefined,
      refresh: () => undefined,
      stop: async () => undefined,
    }),
    onLost: () => undefined,
    close: async () => undefined,
  };
}

interface CheckServerDeps {
  config: Config;
  events: ServerEvents;
  usage: Usage;
  checkKey: CheckKey;
  modelFor: ModelFor;
  openCrm: OpenCrm;
}

export async function startCheckServer({
  config,
  events,
  usage,
  checkKey,
  modelFor,
  openCrm,
}: CheckServerDeps): Promise<{ url: string; close: () => Promise<void> }> {
  const budget = new DailyBudget(config.dailyTokenBudget);
  const server = createCallServer({
    config,
    log: events.log,
    slots: new CallSlots(1),
    addressCalls: new AddressCalls(),
    budget,
    checkKey,
    transcribe: async () => "",
    openCrm,
    createAgent: createContactAgent({
      config,
      log: events.log,
      budget,
      modelFor: (key) => usage.counted(modelFor(key)),
    }),
    publicDir: fileURLToPath(new URL("../../public/", import.meta.url)),
  });
  await new Promise<void>((resolve) => {
    server.http.listen(0, "127.0.0.1", resolve);
  });
  return {
    url: `ws://127.0.0.1:${(server.http.address() as AddressInfo).port}/ws`,
    close: () => server.close(),
  };
}
