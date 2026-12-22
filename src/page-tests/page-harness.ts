// Builds the real page and opens it in Chromium, against the real server with fakes at its
// edges. The page is driven the way a person drives it: clicks, keys, typed text.
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";
import { chromium, type Browser } from "playwright";

const root = fileURLToPath(new URL("../../", import.meta.url));

/** A name the browser resolves to the loopback address: a page there is not a secure context. */
export const PLAIN_HTTP_HOST = "plain-http.test";

/** A 1 × 1 JPEG: the smallest frame an <img> can decode. */
export const TINY_JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=",
  "base64",
);

export interface BuiltPage {
  /** The folder to serve: the page, its styles and the bundle built from `src/client`. */
  publicDir: string;
  browser: Browser;
  dispose(): Promise<void>;
}

export async function buildPageAndBrowser(): Promise<BuiltPage> {
  const publicDir = await mkdtemp(path.join(tmpdir(), "voice-crm-page-"));
  await cp(path.join(root, "public", "index.html"), path.join(publicDir, "index.html"));
  await cp(path.join(root, "public", "styles.css"), path.join(publicDir, "styles.css"));
  await build({
    entryPoints: ["main.ts", "audio-tap.ts"].map((file) => path.join(root, "src", "client", file)),
    bundle: true,
    format: "esm",
    target: "es2022",
    outdir: path.join(publicDir, "build"),
    logLevel: "silent",
  });
  const browser = await chromium.launch({
    args: [
      `--host-resolver-rules=MAP ${PLAIN_HTTP_HOST} 127.0.0.1`,
      // A microphone that beeps, given to every page that asks.
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  });
  return {
    publicDir,
    browser,
    dispose: async () => {
      await browser.close();
      await rm(publicDir, { recursive: true, force: true });
    },
  };
}
