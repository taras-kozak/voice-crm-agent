// What a call holds of the CRM: its own logged-in browser context, the driver for it, and the
// screen stream. This is the edge the tests replace with an in-memory CRM.
import type { Browser } from "playwright";

import type { Config } from "../config.ts";
import { startScreencast, type ScreenStream, type SendFrame } from "../screencast.ts";
import { firstLine, openCrmSession } from "./browser.ts";
import { EspoDriver } from "./driver.ts";
import { SharedBrowser, type SharedBrowserOptions } from "./shared-browser.ts";
import type { CrmDriver } from "./types.ts";

export interface CrmCall {
  driver: CrmDriver;
  startScreen(send: SendFrame): Promise<ScreenStream>;
  /** Calls `listener` once if the page crashes or the browser dies before `close`. */
  onLost(listener: () => void): void;
  close(): Promise<void>;
}

export type OpenCrm = () => Promise<{ ok: true; call: CrmCall } | { ok: false; error: string }>;

/**
 * How long Chromium may take to close a call's page, or to start its screen stream. It needs far
 * less, on a busy machine too.
 */
const PAGE_ANSWER_MS = 15_000;

export interface OpenerOptions extends SharedBrowserOptions {
  pageAnswerMs?: number;
}

/**
 * Opens the CRM for one call after another. They share one Chromium process, each in a context of
 * its own, so two calls share no cookies and no form.
 */
export function crmOpener(
  config: Config,
  { pageAnswerMs = PAGE_ANSWER_MS, ...options }: OpenerOptions = {},
): { open: OpenCrm; shutdown(): Promise<void> } {
  const shared = new SharedBrowser(config, options);
  // Three steps of the login have a limit of `actionTimeoutMs` each; opening the page has none.
  const loginMs = 3 * config.actionTimeoutMs + pageAnswerMs;

  return {
    async open() {
      let browser: Browser;
      let login: Awaited<ReturnType<typeof openCrmSession>>;
      try {
        browser = await shared.get();
        login = await shared.giveUpIfSlow(browser, loginMs, openCrmSession(browser, config));
      } catch (error) {
        return {
          ok: false,
          error: `The browser for the CRM could not be started (${firstLine(error)})`,
        };
      }
      if (!login.ok) {
        return login;
      }
      const { context, page } = login.session;
      let closing = false;
      let lost: (() => void) | undefined;
      const onLost = () => {
        if (!closing) {
          closing = true;
          lost?.();
        }
      };
      return {
        ok: true,
        call: {
          driver: new EspoDriver(page, config),
          startScreen: (send) =>
            shared.giveUpIfSlow(browser, pageAnswerMs, startScreencast(page, send)),
          onLost: (listener) => {
            lost = listener;
            page.once("crash", onLost);
            page.once("close", onLost);
            browser.once("disconnected", onLost);
          },
          close: async () => {
            closing = true;
            // The browser serves every call: drop this call's listener from it.
            browser.off("disconnected", onLost);
            await shared
              .giveUpIfSlow(browser, pageAnswerMs, context.close())
              .catch(() => undefined);
          },
        },
      };
    },
    shutdown: () => shared.shutdown(),
  };
}
