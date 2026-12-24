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
  /** Resolves once the page is closed or its browser is gone. Never rejects. */
  close(): Promise<void>;
}

export type OpenCrm = () => Promise<{ ok: true; call: CrmCall } | { ok: false; error: string }>;

/**
 * Opens the CRM for one call after another. They share one Chromium process, each in a context of
 * its own, so two calls share no cookies and no form.
 */
export function crmOpener(
  config: Config,
  options: SharedBrowserOptions = {},
): { open: OpenCrm; shutdown(): Promise<void> } {
  const shared = new SharedBrowser(config, options);

  return {
    async open() {
      let browser: Browser;
      let login: Awaited<ReturnType<typeof openCrmSession>>;
      try {
        browser = await shared.get();
        login = await openCrmSession(browser, config, (work) =>
          shared.replaceIfSlow(browser, work),
        );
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
          startScreen: (send) => shared.replaceIfSlow(browser, startScreencast(page, send)),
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
            await shared.replaceIfSlow(browser, context.close()).catch(() => undefined);
          },
        },
      };
    },
    shutdown: () => shared.shutdown(),
  };
}
