import { chromium } from "playwright";
import { afterEach, describe, expect, it, vi } from "vitest";

import { loadConfig } from "../config.ts";
import { launchBrowser } from "./browser.ts";

describe("Given the browser that renders pages written by strangers", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("when the server starts it", () => {
    // Playwright leaves the sandbox off unless asked, and nothing else would show that.
    it("then Chromium is asked to keep its sandbox", async () => {
      const launch = vi.spyOn(chromium, "launch").mockRejectedValue(new Error("not started here"));

      await expect(launchBrowser(loadConfig({}))).rejects.toThrow("not started here");

      // Without the environment: a failure must not print that of whoever runs the test.
      const options = launch.mock.calls.map(([given]) => ({ ...given, env: undefined }));
      expect(options).toEqual([expect.objectContaining({ chromiumSandbox: true })]);
      expect(JSON.stringify(options)).not.toContain("--no-sandbox");
    });
  });
});
