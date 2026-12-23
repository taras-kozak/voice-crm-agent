// Which model a call runs on: the visitor's key decides, and without one the server's own Gemini
// key or, when it has none, Claude on the server's own credential.
import { keyForCall } from "../call-key.ts";
import { claudeClient } from "../claude.ts";
import type { Config } from "../config.ts";
import { GEMINI_API } from "../gemini.ts";
import { geminiModel } from "./gemini-model.ts";
import { claudeModel, type ModelFor } from "./model.ts";

/** `geminiApiUrl` points the Gemini requests elsewhere, for tests. */
export function modelForCall(config: Config, geminiApiUrl: string = GEMINI_API): ModelFor {
  return (visitorKey) => {
    const key = keyForCall(config, visitorKey);
    return key?.provider === "gemini"
      ? geminiModel(key.key, config, geminiApiUrl)
      : claudeModel(claudeClient(key?.key), config);
  };
}
