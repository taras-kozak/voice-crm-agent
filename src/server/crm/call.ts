// What a call holds of the CRM: its own logged-in browser context, the driver for it, and the
// screen stream. This is the edge the tests replace with an in-memory CRM.
import type { Browser } from "playwright";

import type { Config } from "../config.ts";
import { startScreencast, type ScreenStream, type SendFrame } from "../screencast.ts";
import { firstLine, launchBrowser, openCrmSession, type LaunchOptions } from "./browser.ts";
import { EspoDriver } from "./driver.ts";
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
 * One Chromium process serves every call, each in a context of its own, so two calls share
 * no cookies and no form. The process starts with the first call and is started again if it
 * has died.
 */
export function crmOpener(
  config: Config,
  options?: LaunchOptions,
): { open: OpenCrm; shutdown(): Promise<void> } {
  let browser: Promise<Browser> | undefined;

  async function connected(): Promise<Browser> {
    const known = browser;
    const current = known === undefined ? undefined : await known.catch(() => undefined);
    if (current?.isConnected() === true) {
      return current;
    }
    if (browser !== known) {
      // Another call found it dead too and already started the replacement: share that one.
      return connected();
    }
    browser = launchBrowser(config, options);
    return browser;
  }

  return {
    async open() {
      let shared: Browser;
      let login: Awaited<ReturnType<typeof openCrmSession>>;
      try {
        shared = await connected();
        login = await openCrmSession(shared, config);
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
          startScreen: (send) => startScreencast(page, send),
          onLost: (listener) => {
            lost = listener;
            page.once("crash", onLost);
            page.once("close", onLost);
            shared.once("disconnected", onLost);
          },
          close: async () => {
            closing = true;
            // The browser serves every call: drop this call's listener from it.
            shared.off("disconnected", onLost);
            await context.close().catch(() => undefined);
          },
        },
      };
    },
    async shutdown() {
      const current = browser === undefined ? undefined : await browser.catch(() => undefined);
      await current?.close().catch(() => undefined);
    },
  };
}
