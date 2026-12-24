// The companies whose models the agent can run on. All that differs between them is behind one
// entry here: the rest of the server knows a company by its id and asks this file for the rest.
import type { Model } from "../agent/model.ts";
import type { Config } from "../config.ts";
import type { Logger } from "../log.ts";
import type { CheckKey } from "../model-api.ts";
import type { Transcribe } from "../transcriber.ts";
import { geminiKeyCheck, geminiTranscribe } from "./gemini.ts";
import { geminiModel } from "./gemini-model.ts";

export const REASONING_LEVELS = ["minimal", "low", "medium", "high"] as const;
export type Reasoning = (typeof REASONING_LEVELS)[number];

export interface ModelSettings {
  /** The company's own name for the model. */
  model: string;
  /** How much the model thinks before it answers. The user waits in silence meanwhile. */
  reasoning: Reasoning;
}

interface Provider {
  /** The company as the user knows it. */
  name: string;
  /** The environment variable with the server's own key. */
  keyVariable: string;
  model(key: string, settings: ModelSettings): Model;
  checkKey(log: Logger): CheckKey;
  transcribe(model: string): Transcribe;
}

export const PROVIDERS = {
  google: {
    name: "Google",
    keyVariable: "GEMINI_API_KEY",
    model: geminiModel,
    checkKey: geminiKeyCheck,
    transcribe: geminiTranscribe,
  },
} as const satisfies Record<string, Provider>;

export type ProviderId = keyof typeof PROVIDERS;
export const PROVIDER_IDS = Object.keys(PROVIDERS) as ProviderId[];

/** A model with the company it is from, written `google/gemini-3.5-flash-lite` in a setting. */
export interface ModelName {
  provider: ProviderId;
  model: string;
}

interface ChosenModels {
  /** The company of the agent's model. */
  provider: Provider;
  /** The agent's model on a call's key. */
  modelFor: (key: string) => Model;
  /** Undefined when the settings turn it off: no recording may leave the server then. */
  transcribe: Transcribe | undefined;
}

/** What the settings choose, ready to use. */
export function chosenModels({
  agentModel,
  agentReasoning,
  transcribeModel,
}: Pick<Config, "agentModel" | "agentReasoning" | "transcribeModel">): ChosenModels {
  const provider: Provider = PROVIDERS[agentModel.provider];
  return {
    provider,
    modelFor: (key) => provider.model(key, { model: agentModel.model, reasoning: agentReasoning }),
    transcribe:
      transcribeModel && PROVIDERS[transcribeModel.provider].transcribe(transcribeModel.model),
  };
}

export function isProviderId(name: string): name is ProviderId {
  return Object.hasOwn(PROVIDERS, name);
}
