// What a call holds of the CRM: its own logged-in browser context, the driver for it, and the
// screen stream. This is the edge the tests replace with an in-memory CRM.
import type { Browser } from "playwright";

import type { Config } from "../config.ts";
import { startScreencast, type ScreenStream } from "../screencast.ts";
import { launchBrowser, openCrmSession } from "./browser.ts";
import { EspoDriver } from "./driver.ts";
import type { CrmDriver } from "./types.ts";

export interface CrmCall {
  driver: CrmDriver;
  startScreen(send: (frame: Buffer) => void): Promise<ScreenStream>;
  close(): Promise<void>;
}

export type OpenCrm = () => Promise<{ ok: true; call: CrmCall } | { ok: false; error: string }>;

/**
 * One Chromium process serves every call, each in a context of its own, so two calls share
 * no cookies and no form. The process starts with the first call and is started again if it
 * has died.
 */
export function crmOpener(config: Config): { open: OpenCrm; shutdown(): Promise<void> } {
  let browser: Promise<Browser> | undefined;

  async function connected(): Promise<Browser> {
    const current = browser === undefined ? undefined : await browser.catch(() => undefined);
    if (current?.isConnected() === true) {
      return current;
    }
    browser = launchBrowser(config);
    return browser;
  }

  return {
    async open() {
      let login: Awaited<ReturnType<typeof openCrmSession>>;
      try {
        login = await openCrmSession(await connected(), config);
      } catch {
        return { ok: false, error: "The browser for the CRM could not be started." };
      }
      if (!login.ok) {
        return login;
      }
      const { context, page } = login.session;
      return {
        ok: true,
        call: {
          driver: new EspoDriver(page, config),
          startScreen: (send) => startScreencast(page, send),
          close: async () => {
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
