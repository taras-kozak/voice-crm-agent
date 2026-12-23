// Reads and validates the environment. Every setting has a default that suits a local run.
import { z } from "zod";

import { MAX_ACCESS_CODE_LENGTH } from "./start-call-limits.ts";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);
const MIN_ACCESS_CODE_LENGTH = 20;
// The code travels in a link (`#code=<code>`), so it keeps to characters a link carries as is.
const ACCESS_CODE_CHARACTERS = /^[A-Za-z0-9_-]+$/;

function integer(defaultValue: number, min: number, max: number) {
  return z.coerce.number().int().min(min).max(max).default(defaultValue);
}

const environmentSchema = z.object({
  ESPOCRM_URL: z.url().default("https://demo.us.espocrm.com/"),
  HOST: z.string().default("127.0.0.1"),
  PORT: integer(3000, 1, 65_535),
  CLAUDE_MODEL: z.string().default("claude-opus-5-5"),
  CLAUDE_EFFORT: z.enum(["low", "medium", "high", "xhigh", "max"]).default("low"),
  // Adaptive thinking shares this limit with the reply; a turn that thinks past it is discarded.
  CLAUDE_MAX_TOKENS: integer(16_000, 1024, 64_000),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default("gemini-3.5-flash-lite"),
  GEMINI_THINKING_LEVEL: z.enum(["minimal", "low", "medium", "high"]).default("minimal"),
  GEMINI_TRANSCRIBE_MODEL: z.string().default("gemini-transcribe-1"),
  ALLOWED_ORIGINS: z.string().optional(),
  ACCESS_CODE: z
    .string()
    .min(MIN_ACCESS_CODE_LENGTH, `must be at least ${MIN_ACCESS_CODE_LENGTH} characters`)
    .regex(ACCESS_CODE_CHARACTERS, "may hold only letters, digits, - and _")
    .max(MAX_ACCESS_CODE_LENGTH, `must be at most ${MAX_ACCESS_CODE_LENGTH} characters`)
    .optional(),
  VIDEO_URL: z.url().optional(),
  MAX_CONCURRENT_CALLS: integer(2, 1, 20),
  CALL_IDLE_SECONDS: integer(120, 10, 3600),
  CALL_MAX_SECONDS: integer(600, 30, 7200),
  CALL_MAX_TURNS: integer(150, 1, 500),
  DAILY_TOKEN_BUDGET: integer(2_000_000, 0, 1_000_000_000),
  ACTION_TIMEOUT_MS: integer(15_000, 1000, 120_000),
  HEADLESS: z.enum(["true", "false"]).default("true"),
});

export interface Config {
  espoUrl: string;
  host: string;
  port: number;
  model: string;
  effort: "low" | "medium" | "high" | "xhigh" | "max";
  maxTokens: number;
  /** The server's own key: calls without a visitor's key run on it, before any on Claude. */
  geminiKey: string | undefined;
  geminiModel: string;
  geminiThinkingLevel: "minimal" | "low" | "medium" | "high";
  geminiTranscribeModel: string;
  allowedOrigins: string[];
  accessCode: string | undefined;
  videoUrl: string | undefined;
  maxConcurrentCalls: number;
  idleMs: number;
  maxCallMs: number;
  maxTurns: number;
  dailyTokenBudget: number;
  actionTimeoutMs: number;
  headless: boolean;
}

export class ConfigError extends Error {
  /** The environment variables to fix. */
  readonly variables: string[];

  constructor(message: string, variables: string[]) {
    super(message);
    this.variables = variables;
  }
}

function withoutEmptyValues(environment: Record<string, string | undefined>) {
  return Object.fromEntries(
    Object.entries(environment).filter(([, value]) => value !== undefined && value.trim() !== ""),
  );
}

function parseOrigins(value: string | undefined, port: number): string[] {
  if (value === undefined) {
    return [`http://127.0.0.1:${port}`, `http://localhost:${port}`, `http://[::1]:${port}`];
  }
  return value
    .split(",")
    .map((origin) => origin.trim().replace(/\/$/, ""))
    .filter((origin) => origin !== "");
}

/**
 * The CRM address with a path that ends in a slash, so `api/v1/...` resolves under it. A query
 * or fragment would sit between the path and that slash, so neither is accepted.
 */
function crmBase(value: string): string {
  const url = new URL(value);
  if (url.search !== "" || url.hash !== "") {
    throw new ConfigError(
      "Invalid environment:\n  ESPOCRM_URL: must not hold a query or a fragment",
      ["ESPOCRM_URL"],
    );
  }
  if (!url.pathname.endsWith("/")) {
    url.pathname = `${url.pathname}/`;
  }
  return url.href;
}

/** An empty value counts as unset, so `ACCESS_CODE=` in `.env` means "no code". */
export function loadConfig(environment: Record<string, string | undefined>): Config {
  const parsed = environmentSchema.safeParse(withoutEmptyValues(environment));
  if (!parsed.success) {
    const problems = parsed.error.issues.map(
      (issue) => `${issue.path.join(".")}: ${issue.message}`,
    );
    throw new ConfigError(
      `Invalid environment:\n  ${problems.join("\n  ")}`,
      parsed.error.issues.map((issue) => issue.path.join(".")),
    );
  }
  const values = parsed.data;
  // Only the bind address is known here: a reverse proxy that puts a loopback HOST on the
  // network needs ACCESS_CODE set as well, which `.env.example` says.
  if (!LOOPBACK_HOSTS.has(values.HOST) && values.ACCESS_CODE === undefined) {
    throw new ConfigError(
      `An access code is required to listen on the network: HOST is ${values.HOST}, so set ` +
        `ACCESS_CODE to ${MIN_ACCESS_CODE_LENGTH} or more random characters.`,
      ["ACCESS_CODE"],
    );
  }
  return {
    espoUrl: crmBase(values.ESPOCRM_URL),
    host: values.HOST,
    port: values.PORT,
    model: values.CLAUDE_MODEL,
    effort: values.CLAUDE_EFFORT,
    maxTokens: values.CLAUDE_MAX_TOKENS,
    geminiKey: values.GEMINI_API_KEY,
    geminiModel: values.GEMINI_MODEL,
    geminiThinkingLevel: values.GEMINI_THINKING_LEVEL,
    geminiTranscribeModel: values.GEMINI_TRANSCRIBE_MODEL,
    allowedOrigins: parseOrigins(values.ALLOWED_ORIGINS, values.PORT),
    accessCode: values.ACCESS_CODE,
    videoUrl: values.VIDEO_URL,
    maxConcurrentCalls: values.MAX_CONCURRENT_CALLS,
    idleMs: values.CALL_IDLE_SECONDS * 1000,
    maxCallMs: values.CALL_MAX_SECONDS * 1000,
    maxTurns: values.CALL_MAX_TURNS,
    dailyTokenBudget: values.DAILY_TOKEN_BUDGET,
    actionTimeoutMs: values.ACTION_TIMEOUT_MS,
    headless: values.HEADLESS === "true",
  };
}
