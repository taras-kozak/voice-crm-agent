// Which model a call runs on: the visitor's key decides, and without one it is Claude on the
// server's own credential.
import { claudeClient } from "../claude.ts";
import type { Config } from "../config.ts";
import { GEMINI_API } from "../gemini.ts";
import { geminiModel } from "./gemini-model.ts";
import { claudeModel, type ModelFor } from "./model.ts";

/** `geminiApiUrl` points the Gemini requests elsewhere, for tests. */
export function modelForCall(config: Config, geminiApiUrl: string = GEMINI_API): ModelFor {
  return (visitorKey) =>
    visitorKey?.provider === "gemini"
      ? geminiModel(visitorKey.key, config, geminiApiUrl)
      : claudeModel(claudeClient(visitorKey?.key), config);
}
