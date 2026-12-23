import { describe, expect, it } from "vitest";

import { ConfigError, loadConfig } from "./config.ts";

const CODE = "0123456789abcdefghij";

/** The variables a refused environment names, or an empty list when it loads. */
function refused(environment: Record<string, string>): string[] {
  try {
    loadConfig(environment);
    return [];
  } catch (error) {
    if (error instanceof ConfigError) {
      return error.variables;
    }
    throw error;
  }
}

describe("loadConfig", () => {
  it("gives a local run its defaults", () => {
    const config = loadConfig({});

    expect(config.host).toBe("127.0.0.1");
    expect(config.port).toBe(3000);
    expect(config.model).toBe("claude-opus-5-5");
    expect(config.geminiKey).toBeUndefined();
    expect(config.geminiModel).toBe("gemini-3.5-flash-lite");
    expect(config.geminiThinkingLevel).toBe("minimal");
    expect(config.geminiTranscribeModel).toBe("gemini-transcribe-1");
    expect(config.effort).toBe("low");
    expect(config.maxTokens).toBe(16_000);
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

  it.each(["127.0.0.1", "localhost", "::1"])("runs on loopback host %s without a code", (host) => {
    expect(refused({ HOST: host })).toEqual([]);
  });

  it.each(["0.0.0.0", "::", "[::1]", "192.168.1.10"])(
    "refuses network host %s without an access code, naming the variable to set",
    (host) => {
      expect(refused({ HOST: host })).toEqual(["ACCESS_CODE"]);
    },
  );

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
    expect(refused({ CLAUDE_EFFORT: "extreme" })).toEqual(["CLAUDE_EFFORT"]);
    expect(refused({ GEMINI_THINKING_LEVEL: "MINIMAL" })).toEqual(["GEMINI_THINKING_LEVEL"]);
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
