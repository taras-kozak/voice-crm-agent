import { describe, expect, it } from "vitest";

import { ConfigError, loadConfig } from "./config.ts";

describe("loadConfig", () => {
  it("gives a local run its defaults", () => {
    const config = loadConfig({});

    expect(config.host).toBe("127.0.0.1");
    expect(config.port).toBe(3000);
    expect(config.model).toBe("claude-opus-5-5");
    expect(config.effort).toBe("low");
    expect(config.espoUrl).toBe("https://demo.us.espocrm.com/");
    expect(config.allowedOrigins).toEqual(["http://127.0.0.1:3000", "http://localhost:3000"]);
    expect(config.accessCode).toBeUndefined();
    expect(config.maxConcurrentCalls).toBe(2);
    expect(config.idleMs).toBe(120_000);
    expect(config.maxCallMs).toBe(600_000);
    expect(config.maxTurns).toBe(40);
    expect(config.dailyTokenBudget).toBe(2_000_000);
  });

  it("treats an empty value as unset", () => {
    const config = loadConfig({ ACCESS_CODE: "", PORT: " ", VIDEO_URL: "" });

    expect(config.accessCode).toBeUndefined();
    expect(config.port).toBe(3000);
    expect(config.videoUrl).toBeUndefined();
  });

  it("refuses a network host without an access code, naming the variable to set", () => {
    const load = () => loadConfig({ HOST: "0.0.0.0" });

    expect(load).toThrow(ConfigError);
    expect(load).toThrow("ACCESS_CODE");
  });

  it("refuses an access code shorter than 20 characters, on any host", () => {
    const short = "x".repeat(19);

    expect(() => loadConfig({ HOST: "0.0.0.0", ACCESS_CODE: short })).toThrow(ConfigError);
    expect(() => loadConfig({ ACCESS_CODE: short })).toThrow("ACCESS_CODE");
  });

  it("accepts a network host with a long code and the public origin", () => {
    const config = loadConfig({
      HOST: "0.0.0.0",
      ACCESS_CODE: "0123456789abcdefghij",
      ALLOWED_ORIGINS: "https://demo.example.org/, https://other.example.org",
    });

    expect(config.host).toBe("0.0.0.0");
    expect(config.allowedOrigins).toEqual([
      "https://demo.example.org",
      "https://other.example.org",
    ]);
  });

  it("names the variable that does not parse", () => {
    expect(() => loadConfig({ PORT: "eighty" })).toThrow("PORT");
    expect(() => loadConfig({ CLAUDE_EFFORT: "extreme" })).toThrow("CLAUDE_EFFORT");
  });

  it("adds the closing slash the driver's addresses rely on", () => {
    expect(loadConfig({ ESPOCRM_URL: "https://crm.example.org/espo" }).espoUrl).toBe(
      "https://crm.example.org/espo/",
    );
  });
});
