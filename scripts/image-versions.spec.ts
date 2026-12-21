import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";
import { z } from "zod";

// The image is built on the machine, at deploy time. A version that drifts there shows up as a
// browser that will not start in production and nowhere else, so the pins are compared here.

const manifestSchema = z.object({
  dependencies: z.object({ playwright: z.string() }),
  packageManager: z.string(),
});

async function read(path: string): Promise<string> {
  return readFile(new URL(`../${path}`, import.meta.url), "utf8");
}

async function imageArgument(name: string): Promise<string | undefined> {
  return new RegExp(`^ARG ${name}=(.+)$`, "m").exec(await read("Dockerfile"))?.[1];
}

describe("Given the image the demo runs in", () => {
  describe("when the repository pins a Playwright version", () => {
    it("then the image holds the browser that version expects", async () => {
      const manifest = manifestSchema.parse(JSON.parse(await read("package.json")));

      expect(await imageArgument("PLAYWRIGHT_VERSION")).toBe(manifest.dependencies.playwright);
    });
  });

  describe("when the repository pins a Node version", () => {
    it("then the image runs that Node", async () => {
      expect(await imageArgument("NODE_VERSION")).toBe((await read(".nvmrc")).trim());
    });
  });

  describe("when the repository pins a pnpm version", () => {
    it("then the image installs with that pnpm", async () => {
      const manifest = manifestSchema.parse(JSON.parse(await read("package.json")));

      expect(`pnpm@${String(await imageArgument("PNPM_VERSION"))}`).toBe(manifest.packageManager);
    });
  });
});
