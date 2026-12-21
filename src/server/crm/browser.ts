// Starts Chromium and opens one logged-in CRM session per call.
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";

import type { Config } from "../config.ts";
import { OVERLAY_SCRIPT } from "./in-page.ts";

const VIEWPORT = { width: 1280, height: 800 } as const;

interface CrmSession {
  context: BrowserContext;
  page: Page;
}

export type LoginResult = { ok: true; session: CrmSession } | { ok: false; error: string };

/**
 * Chromium keeps its sandbox: the pages it renders hold text written by strangers, so
 * `--no-sandbox` is never passed, in the container either (see the Dockerfile).
 */
export async function launchBrowser(config: Config): Promise<Browser> {
  return chromium.launch({ headless: config.headless, chromiumSandbox: true });
}

/** True for an address inside the configured CRM, and for nothing else. */
export function isInsideCrm(address: string, espoUrl: string): boolean {
  try {
    const target = new URL(address);
    const base = new URL(espoUrl);
    return target.origin === base.origin && target.pathname.startsWith(base.pathname);
  } catch {
    return false;
  }
}

/**
 * A new context for one call: its own cookies, so two calls never share a form. `bypassCSP`
 * lets the cursor overlay run despite the demo's Content Security Policy. The page may load
 * what it needs from anywhere, but the main frame can only navigate inside the CRM.
 */
async function newContext(browser: Browser, config: Config): Promise<CrmSession> {
  const context = await browser.newContext({ viewport: VIEWPORT, bypassCSP: true });
  context.setDefaultTimeout(config.actionTimeoutMs);
  await context.addInitScript(OVERLAY_SCRIPT);
  await context.route(
    (url) => !isInsideCrm(url.href, config.espoUrl),
    async (route) => {
      const request = route.request();
      if (request.isNavigationRequest() && request.frame().parentFrame() === null) {
        await route.abort("blockedbyclient");
        return;
      }
      await route.continue();
    },
  );
  return { context, page: await context.newPage() };
}

function firstLine(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return (message.split("\n")[0] ?? message).slice(0, 200);
}

/**
 * Logs into the demo as its administrator (the login form has the user preset and no
 * password) and reports ready only once the navigation bar links to Contacts.
 */
export async function openCrmSession(browser: Browser, config: Config): Promise<LoginResult> {
  const session = await newContext(browser, config);
  const { page } = session;
  let step = "open the CRM address";
  try {
    await page.goto(config.espoUrl);
    step = "find the login form";
    const login = page.locator("#btn-login");
    await login.waitFor({ state: "visible" });
    step = "log in and see the navigation bar";
    await login.click();
    await page.locator('#navbar a[href="#Contact"]').first().waitFor({ state: "visible" });
    return { ok: true, session };
  } catch (error) {
    await session.context.close().catch(() => undefined);
    return {
      ok: false,
      error: `The CRM demo is unreachable: could not ${step} (${firstLine(error)})`,
    };
  }
}
