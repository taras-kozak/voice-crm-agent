// Reads and validates the environment. Every setting has a default that suits a local run.
import { z } from "zod";

import { MAX_ACCESS_CODE_LENGTH } from "../shared/start-call-limits.ts";
import {
  isProviderId,
  PROVIDER_IDS,
  PROVIDERS,
  REASONING_LEVELS,
  type ModelName,
  type ProviderId,
  type Reasoning,
} from "./llm/providers.ts";

const MIN_ACCESS_CODE_LENGTH = 20;
// The code travels in a link (`#code=<code>`), so it keeps to characters a link carries as is.
const ACCESS_CODE_CHARACTERS = /^[A-Za-z0-9_-]+$/;

function integer(defaultValue: number, min: number, max: number) {
  return z.coerce.number().int().min(min).max(max).default(defaultValue);
}

/** Reads `<company>/<model>`. The model's own name may hold a slash too. */
function readModelName(value: string, context: z.RefinementCtx, orElse = ""): ModelName {
  const slash = value.indexOf("/");
  const provider = value.slice(0, Math.max(slash, 0));
  const model = value.slice(slash + 1).trim();
  if (!isProviderId(provider) || model === "") {
    context.addIssue({
      code: "custom",
      message: `must be <company>/<model>${orElse}, with one of these companies: ${PROVIDER_IDS.join(", ")}`,
    });
    return z.NEVER;
  }
  return { provider, model };
}

/** Settings from before the company was one, with what to write now. */
const RENAMED: Record<string, (value: string) => string> = {
  GEMINI_MODEL: (value) => `AGENT_MODEL=google/${value}`,
  GEMINI_THINKING_LEVEL: (value) => `AGENT_REASONING=${value}`,
  GEMINI_TRANSCRIBE_MODEL: (value) => `TRANSCRIBE_MODEL=google/${value}`,
};

const environmentSchema = z.object({
  ESPOCRM_URL: z.url().default("https://demo.us.espocrm.com/"),
  HOST: z.string().default("127.0.0.1"),
  PORT: integer(3000, 1, 65_535),
  AGENT_MODEL: z
    .string()
    .trim()
    .default("google/gemini-3.5-flash-lite")
    .transform((value, context) => readModelName(value, context)),
  AGENT_REASONING: z.enum(REASONING_LEVELS).default("minimal"),
  TRANSCRIBE_MODEL: z
    .string()
    .trim()
    .default("google/gemini-transcribe-1")
    .transform((value, context) =>
      value === "off" ? undefined : readModelName(value, context, ' or "off"'),
    ),
  ALLOWED_ORIGINS: z.string().optional(),
  ACCESS_CODE: z
    .string()
    .min(MIN_ACCESS_CODE_LENGTH, `must be at least ${MIN_ACCESS_CODE_LENGTH} characters`)
    .regex(ACCESS_CODE_CHARACTERS, "may hold only letters, digits, - and _")
    .max(MAX_ACCESS_CODE_LENGTH, `must be at most ${MAX_ACCESS_CODE_LENGTH} characters`)
    .optional(),
  VIDEO_URL: z.url().optional(),
  MAX_CONCURRENT_CALLS: integer(3, 1, 20),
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
  agentModel: ModelName;
  agentReasoning: Reasoning;
  /** Writes down what the user says. Undefined: the page's own words are used. */
  transcribeModel: ModelName | undefined;
  /** The server's own keys: calls without a visitor's key run on the one for `agentModel`. */
  modelKeys: Partial<Record<ProviderId, string>>;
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

/** An old name would be passed over in silence, and the server would run on another model. */
function refuseRenamed(environment: Record<string, string | undefined>): void {
  const old = Object.keys(RENAMED).filter((name) => environment[name] !== undefined);
  if (old.length > 0) {
    const fixes = old.map((name) => `${name}: write ${RENAMED[name]?.(environment[name] ?? "")}`);
    throw new ConfigError(`Settings with an old name:\n  ${fixes.join("\n  ")}`, old);
  }
}

/** An empty value counts as unset, so `ACCESS_CODE=` in `.env` means "no code". */
export function loadConfig(rawEnvironment: Record<string, string | undefined>): Config {
  const environment = withoutEmptyValues(rawEnvironment);
  refuseRenamed(environment);
  const parsed = environmentSchema.safeParse(environment);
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
  return {
    espoUrl: crmBase(values.ESPOCRM_URL),
    host: values.HOST,
    port: values.PORT,
    agentModel: values.AGENT_MODEL,
    agentReasoning: values.AGENT_REASONING,
    transcribeModel: values.TRANSCRIBE_MODEL,
    modelKeys: Object.fromEntries(
      PROVIDER_IDS.map((id) => [id, environment[PROVIDERS[id].keyVariable]]),
    ),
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
