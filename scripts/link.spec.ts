import { spawnSync } from "node:child_process";
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

// Runs the workflow's own step on a copy of the page, with the bash of this machine.

const repository = fileURLToPath(new URL("..", import.meta.url));

let folder: string;

async function writeAddress(demoHost: string): Promise<number | null> {
  const workflow = await readFile(join(repository, ".github/workflows/link.yml"), "utf8");
  const step = workflow.split(/^ {6}- /m).find((text) => text.includes("run: |\n")) ?? "";
  const script = step.split("run: |\n")[1] ?? "exit 1";
  return spawnSync("bash", ["-c", script], {
    cwd: folder,
    env: { PATH: process.env["PATH"] ?? "", DEMO_HOST: demoHost },
  }).status;
}

function page(): Promise<string> {
  return readFile(join(folder, "link/index.html"), "utf8");
}

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "link-"));
  await cp(join(repository, "link"), join(folder, "link"), { recursive: true });
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

describe("Given the page behind the demo's lasting link", () => {
  describe("when the workflow writes the demo's host into it", () => {
    it("then both the redirect and the link lead there", async () => {
      expect(await writeAddress("203-0-113-7.demo.example")).toBe(0);

      const written = await page();
      expect(written).toContain('content="0; url=https://203-0-113-7.demo.example/"');
      expect(written).toContain('href="https://203-0-113-7.demo.example/"');
      expect(written).not.toContain("DEMO_HOST");
    });
  });

  describe("when the host cannot be used", () => {
    it.each(["", "https://demo.example", 'demo.example/"><script>', "demo.example\nx", "a&b"])(
      "then the step fails and the page is left as it was: %j",
      async (demoHost) => {
        const before = await page();

        expect(await writeAddress(demoHost)).not.toBe(0);

        expect(await page()).toBe(before);
      },
    );
  });
});
