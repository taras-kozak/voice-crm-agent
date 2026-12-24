// Starts Chromium and opens one logged-in CRM session per call.
import {
  chromium,
  type Browser,
  type BrowserContext,
  type Frame,
  type Page,
  type Route,
} from "playwright";

import type { Config } from "../config.ts";
import { PROVIDER_IDS, PROVIDERS } from "../llm/providers.ts";
import { OVERLAY_SCRIPT } from "./in-page.ts";

const VIEWPORT = { width: 1280, height: 800 } as const;

const MAX_REDIRECTS = 5;

/** The navigation bar's link to Contacts: once it shows, the application has started. */
export const NAVBAR_CONTACTS = '#navbar a[href="#Contact"]';

/**
 * What only the server reads. Chromium would otherwise inherit them, and it opens text written by
 * strangers.
 */
const SERVER_SECRETS = ["ACCESS_CODE", ...PROVIDER_IDS.map((id) => PROVIDERS[id].keyVariable)];

interface CrmSession {
  context: BrowserContext;
  page: Page;
}

export type LoginResult = { ok: true; session: CrmSession } | { ok: false; error: string };

export interface LaunchOptions {
  /**
   * Playwright's default: SIGINT, SIGTERM and SIGHUP close the browser. False for a caller
   * that still needs the browser after the signal, to clean up.
   */
  closeOnSignals?: boolean;
}

/**
 * Chromium keeps its sandbox: the pages it renders hold text written by strangers, so
 * `--no-sandbox` is never passed, in a container either.
 */
export async function launchBrowser(
  config: Config,
  { closeOnSignals = true }: LaunchOptions = {},
): Promise<Browser> {
  const env = { ...process.env };
  for (const name of SERVER_SECRETS) {
    delete env[name];
  }
  return chromium.launch({
    env,
    headless: config.headless,
    chromiumSandbox: true,
    handleSIGINT: closeOnSignals,
    handleSIGTERM: closeOnSignals,
    handleSIGHUP: closeOnSignals,
  });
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

/**
 * A page that sends the browser on to `target`. Following it is a new navigation, which the
 * route sees and checks like any other; a redirect, Chromium would follow without asking.
 */
function forwardingPage(target: string): string {
  const attribute = target
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "%27")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  return `<!doctype html><meta http-equiv="refresh" content="0;url='${attribute}'">`;
}

/** The frame a request belongs to. Playwright does not know it for a window that is just opening. */
function frameOf(route: Route): Frame | undefined {
  try {
    return route.request().frame();
  } catch {
    return undefined;
  }
}

/** An unknown frame counts as a main one: that gets the stricter check. */
function isMainFrameNavigation(route: Route, frame: Frame | undefined): boolean {
  return route.request().isNavigationRequest() && (frame?.parentFrame() ?? null) === null;
}

/**
 * Answers a main-frame navigation inside the CRM with an answer that was checked: the CRM is
 * asked here, without following redirects, and the browser never gets a redirect to follow.
 * One inside the CRM becomes a forwarding page, one outside is blocked. Returns whether it
 * forwarded, so the caller can stop a chain that goes on too long.
 */
async function openInsideCrm(route: Route, espoUrl: string, forwarded: number): Promise<boolean> {
  const request = route.request();
  const answer = await route.fetch({ maxRedirects: 0 });
  const target = redirectTarget(answer.status(), answer.headers()["location"], request.url());
  if (target === undefined) {
    await route.fulfill({ response: answer });
    return false;
  }
  // 307 and 308 repeat the method and body, which a forwarding page cannot.
  const keepsBody = request.method() !== "GET" && [307, 308].includes(answer.status());
  if (forwarded >= MAX_REDIRECTS || keepsBody || !isInsideCrm(target, espoUrl)) {
    await route.abort("blockedbyclient");
    return false;
  }
  await route.fulfill({
    status: 200,
    contentType: "text/html",
    headers: { "cache-control": "no-store", "content-security-policy": "default-src 'none'" },
    body: forwardingPage(target),
  });
  return true;
}

/**
 * A new context for one call: its own cookies, so two calls never share a form. The demo's
 * Content Security Policy stays on: it keeps inline handlers in records written by strangers
 * from running, and the cursor overlay does not need it lifted, since scripts sent through the
 * DevTools protocol (`addInitScript`, `evaluate`) are outside its reach. The page may load what
 * it needs from anywhere, but the main frame can only navigate inside the CRM.
 */
export async function openContext(browser: Browser, config: Config): Promise<CrmSession> {
  // A page a service worker answers never reaches the route below, so none may answer.
  const context = await browser.newContext({ viewport: VIEWPORT, serviceWorkers: "block" });
  try {
    context.setDefaultTimeout(config.actionTimeoutMs);
    await context.addInitScript(OVERLAY_SCRIPT);
    /** How many times in a row each window was sent on. */
    const forwards = new WeakMap<Frame, number>();
    const answer = async (route: Route): Promise<void> => {
      const frame = frameOf(route);
      if (!isMainFrameNavigation(route, frame)) {
        await route.continue();
      } else if (isInsideCrm(route.request().url(), config.espoUrl)) {
        const before = frame === undefined ? 0 : (forwards.get(frame) ?? 0);
        let forwarded = false;
        try {
          forwarded = await openInsideCrm(route, config.espoUrl, before);
        } finally {
          if (frame !== undefined) {
            forwards.set(frame, forwarded ? before + 1 : 0);
          }
        }
      } else {
        await route.abort("blockedbyclient");
      }
    };
    await context.route("**/*", async (route) => {
      // Nothing may escape the handler: it would end the process, and every call with it.
      await answer(route).catch(() => route.abort("failed").catch(() => undefined));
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

/** Waits for work that Playwright does without a limit of its own. */
type WaitForBrowser = <T>(work: Promise<T>) => Promise<T>;

/**
 * Logs into the demo as its administrator (the login form has the user preset and no
 * password) and reports ready only once the navigation bar links to Contacts. Opening and closing
 * the page goes through `waitForBrowser`; each step of the login has the limit of the config. So a
 * slow CRM is never taken for a browser that does not answer.
 */
export async function openCrmSession(
  browser: Browser,
  config: Config,
  waitForBrowser: WaitForBrowser = (work) => work,
): Promise<LoginResult> {
  let session: CrmSession;
  try {
    session = await waitForBrowser(openContext(browser, config));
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
    await waitForBrowser(session.context.close()).catch(() => undefined);
    return {
      ok: false,
      error: `The CRM demo is unreachable: could not ${step} (${firstLine(error)})`,
    };
  }
}
