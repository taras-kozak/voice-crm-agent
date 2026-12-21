// Starts Chromium and opens one logged-in CRM session per call.
import { chromium, type Browser, type BrowserContext, type Page, type Route } from "playwright";

import type { Config } from "../config.ts";
import { OVERLAY_SCRIPT } from "./in-page.ts";

const VIEWPORT = { width: 1280, height: 800 } as const;

const MAX_REDIRECTS = 5;

/** The navigation bar's link to Contacts: once it shows, the application has started. */
export const NAVBAR_CONTACTS = '#navbar a[href="#Contact"]';

interface CrmSession {
  context: BrowserContext;
  page: Page;
}

export type LoginResult = { ok: true; session: CrmSession } | { ok: false; error: string };

/**
 * Chromium keeps its sandbox: the pages it renders hold text written by strangers, so
 * `--no-sandbox` is never passed, in a container either.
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
 * Where a redirect answer sends the browser, resolved against the address that answered;
 * undefined for any other answer. An unreadable `Location` counts as leaving the CRM.
 */
export function redirectTarget(
  status: number,
  location: string | undefined,
  from: string,
): string | undefined {
  if (status < 300 || status > 399 || location === undefined) {
    return undefined;
  }
  try {
    return new URL(location, from).href;
  } catch {
    return "about:invalid";
  }
}

function isMainFrameNavigation(route: Route): boolean {
  const request = route.request();
  return request.isNavigationRequest() && request.frame().parentFrame() === null;
}

/**
 * A page inside the CRM, opened in the main frame. Chromium follows redirects without asking
 * the route again, so the chain is walked here first, one hop at a time, and the page is
 * opened only when every hop stays inside the CRM.
 */
async function openInsideCrm(route: Route, context: BrowserContext, espoUrl: string) {
  const first = await route.fetch({ maxRedirects: 0 });
  let answer = first;
  let from = route.request().url();
  for (let hop = 0; ; hop += 1) {
    const target = redirectTarget(answer.status(), answer.headers()["location"], from);
    if (target === undefined) {
      break;
    }
    if (hop === MAX_REDIRECTS || !isInsideCrm(target, espoUrl)) {
      await route.abort("blockedbyclient");
      return;
    }
    answer = await context.request.get(target, { maxRedirects: 0 });
    from = target;
  }
  await route.fulfill({ response: first });
}

/**
 * A new context for one call: its own cookies, so two calls never share a form. The demo's
 * Content Security Policy stays on: it keeps inline handlers in records written by strangers
 * from running, and the cursor overlay does not need it lifted, since scripts sent through the
 * DevTools protocol (`addInitScript`, `evaluate`) are outside its reach. The page may load what
 * it needs from anywhere, but the main frame can only navigate inside the CRM.
 */
async function newContext(browser: Browser, config: Config): Promise<CrmSession> {
  const context = await browser.newContext({ viewport: VIEWPORT });
  try {
    context.setDefaultTimeout(config.actionTimeoutMs);
    await context.addInitScript(OVERLAY_SCRIPT);
    await context.route("**/*", async (route) => {
      const inside = isInsideCrm(route.request().url(), config.espoUrl);
      if (!isMainFrameNavigation(route)) {
        await route.continue();
      } else if (inside) {
        // A failed fetch must not escape the handler: it would end the process.
        await openInsideCrm(route, context, config.espoUrl).catch(() =>
          route.abort("failed").catch(() => undefined),
        );
      } else {
        await route.abort("blockedbyclient");
      }
    });
    return { context, page: await context.newPage() };
  } catch (error) {
    await context.close().catch(() => undefined);
    throw error;
  }
}

/** The first line of an error's message, short enough to report. */
export function firstLine(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return (message.split("\n")[0] ?? message).slice(0, 200);
}

/**
 * Logs into the demo as its administrator (the login form has the user preset and no
 * password) and reports ready only once the navigation bar links to Contacts.
 */
export async function openCrmSession(browser: Browser, config: Config): Promise<LoginResult> {
  let session: CrmSession;
  try {
    session = await newContext(browser, config);
  } catch (error) {
    return { ok: false, error: `Could not open a browser for the call (${firstLine(error)})` };
  }
  const { page } = session;
  let step = "open the CRM address";
  try {
    await page.goto(config.espoUrl);
    step = "find the login form";
    const login = page.locator("#btn-login");
    await login.waitFor({ state: "visible" });
    step = "log in and see the navigation bar";
    await login.click();
    await page.locator(NAVBAR_CONTACTS).first().waitFor({ state: "visible" });
    return { ok: true, session };
  } catch (error) {
    await session.context.close().catch(() => undefined);
    return {
      ok: false,
      error: `The CRM demo is unreachable: could not ${step} (${firstLine(error)})`,
    };
  }
}
