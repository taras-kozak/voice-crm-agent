import { describe, expect, it } from "vitest";

import { ConfigError, loadConfig } from "./config.ts";

const CODE = "0123456789abcdefghij";

/** The error of a refused environment, or undefined when it loads. */
function refusal(environment: Record<string, string>): ConfigError | undefined {
  try {
    loadConfig(environment);
    return undefined;
  } catch (error) {
    if (error instanceof ConfigError) {
      return error;
    }
    throw error;
  }
}

/** The variables a refused environment names, or an empty list when it loads. */
function refused(environment: Record<string, string>): string[] {
  return refusal(environment)?.variables ?? [];
}

describe("loadConfig", () => {
  it("gives a local run its defaults", () => {
    const config = loadConfig({});

    expect(config.host).toBe("127.0.0.1");
    expect(config.port).toBe(3000);
    expect(config.modelKeys.google).toBeUndefined();
    expect(config.agentModel).toEqual({ provider: "google", model: "gemini-3.5-flash-lite" });
    expect(config.agentReasoning).toBe("minimal");
    expect(config.transcribeModel).toEqual({ provider: "google", model: "gemini-transcribe-1" });
    expect(config.espoUrl).toBe("https://demo.us.espocrm.com/");
    expect(config.allowedOrigins).toEqual([
      "http://127.0.0.1:3000",
      "http://localhost:3000",
      "http://[::1]:3000",
    ]);
    expect(config.accessCode).toBeUndefined();
    expect(config.maxConcurrentCalls).toBe(2);
    expect(config.idleMs).toBe(120_000);
    expect(config.maxCallMs).toBe(600_000);
    expect(config.maxTurns).toBe(150);
    expect(config.dailyTokenBudget).toBe(2_000_000);
  });

  it("treats an empty value as unset", () => {
    const config = loadConfig({ ACCESS_CODE: "", PORT: " ", VIDEO_URL: "" });

    expect(config.accessCode).toBeUndefined();
    expect(config.port).toBe(3000);
    expect(config.videoUrl).toBeUndefined();
  });

  it("opens to the network without an access code", () => {
    const config = loadConfig({ HOST: "0.0.0.0" });

    expect(config.host).toBe("0.0.0.0");
    expect(config.accessCode).toBeUndefined();
  });

  it("refuses an access code shorter than 20 characters, on any host", () => {
    const short = "x".repeat(19);

    expect(refused({ HOST: "0.0.0.0", ACCESS_CODE: short })).toEqual(["ACCESS_CODE"]);
    expect(refused({ ACCESS_CODE: short })).toEqual(["ACCESS_CODE"]);
  });

  it.each(["0123456789abcdefghi&", "0123456789abcdefghi#", "0123456789 abcdefghij"])(
    "refuses access code %j, which a link would not carry as is",
    (code) => {
      expect(refused({ ACCESS_CODE: code })).toEqual(["ACCESS_CODE"]);
    },
  );

  it("refuses an access code longer than the 200 characters a page may send", () => {
    expect(loadConfig({ ACCESS_CODE: "x".repeat(200) }).accessCode).toHaveLength(200);
    expect(refused({ ACCESS_CODE: "x".repeat(201) })).toEqual(["ACCESS_CODE"]);
  });

  it("accepts a network host with a long code and the public origin", () => {
    const config = loadConfig({
      HOST: "0.0.0.0",
      ACCESS_CODE: `${CODE}-_XYZ`,
      ALLOWED_ORIGINS: "https://demo.example.org/, https://other.example.org",
    });

    expect(config.host).toBe("0.0.0.0");
    expect(config.accessCode).toBe(`${CODE}-_XYZ`);
    expect(config.allowedOrigins).toEqual([
      "https://demo.example.org",
      "https://other.example.org",
    ]);
  });

  it("names the variable that does not parse", () => {
    expect(refused({ PORT: "eighty" })).toEqual(["PORT"]);
    expect(refused({ AGENT_REASONING: "MINIMAL" })).toEqual(["AGENT_REASONING"]);
  });

  it("reads the models and the reasoning it is given; a model's own name may hold a slash", () => {
    const config = loadConfig({
      AGENT_MODEL: "google/models/gemini-x",
      AGENT_REASONING: "high",
      TRANSCRIBE_MODEL: "google/gemini-y",
    });

    expect(config.agentModel).toEqual({ provider: "google", model: "models/gemini-x" });
    expect(config.agentReasoning).toBe("high");
    expect(config.transcribeModel).toEqual({ provider: "google", model: "gemini-y" });
  });

  it.each([
    { variable: "AGENT_MODEL", value: "gogle/gemini-x", problem: "an unknown company" },
    { variable: "AGENT_MODEL", value: "gemini-x", problem: "no company" },
    { variable: "AGENT_MODEL", value: "google/", problem: "no model" },
    { variable: "TRANSCRIBE_MODEL", value: "gogle/gemini-x", problem: "an unknown company" },
  ])(
    "refuses $variable=$value, which names $problem, and says which companies there are",
    ({ variable, value }) => {
      const error = refusal({ [variable]: value });

      expect(error?.variables).toEqual([variable]);
      expect(error?.message).toContain("google");
    },
  );

  it("refuses settings with an old name, and says what to write for each", () => {
    const error = refusal({
      GEMINI_MODEL: "gemini-x",
      GEMINI_THINKING_LEVEL: "low",
      GEMINI_TRANSCRIBE_MODEL: "gemini-y",
    });

    expect(error?.variables).toEqual([
      "GEMINI_MODEL",
      "GEMINI_THINKING_LEVEL",
      "GEMINI_TRANSCRIBE_MODEL",
    ]);
    expect(error?.message).toContain("AGENT_MODEL=google/gemini-x");
    expect(error?.message).toContain("AGENT_REASONING=low");
    expect(error?.message).toContain("TRANSCRIBE_MODEL=google/gemini-y");
  });

  it("takes a model's setting without the spaces around it", () => {
    const config = loadConfig({ AGENT_MODEL: " google/gemini-x ", TRANSCRIBE_MODEL: " off " });

    expect(config.agentModel).toEqual({ provider: "google", model: "gemini-x" });
    expect(config.transcribeModel).toBeUndefined();
  });

  it.each(["", " "])("passes over settings with an old name that hold %j", (empty) => {
    const config = loadConfig({
      GEMINI_MODEL: empty,
      GEMINI_THINKING_LEVEL: empty,
      GEMINI_TRANSCRIBE_MODEL: empty,
    });

    expect(config.agentModel).toEqual(loadConfig({}).agentModel);
  });

  it("adds the closing slash the driver's addresses rely on", () => {
    expect(loadConfig({ ESPOCRM_URL: "https://crm.example.org/espo" }).espoUrl).toBe(
      "https://crm.example.org/espo/",
    );
  });

  it.each(["https://crm.example.org/espo?l=en_US", "https://crm.example.org/espo#Contact"])(
    "refuses CRM address %s, whose query or fragment would hide the path",
    (address) => {
      expect(refused({ ESPOCRM_URL: address })).toEqual(["ESPOCRM_URL"]);
    },
  );
});
