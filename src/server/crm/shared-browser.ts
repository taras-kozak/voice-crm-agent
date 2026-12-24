// The one Chromium process that serves every call. It starts with the first call, and a new one
// takes its place when it has died or is frozen: alive, but answering nothing.
import type { Browser } from "playwright";

import type { Config } from "../config.ts";
import type { Logger } from "../log.ts";
import { launchBrowser, type LaunchOptions } from "./browser.ts";

/**
 * How long Chromium may take to open or close a call's page, or to start its screen stream. That
 * normally takes well under a second, and a wrong guess ends every call, so the limit is generous.
 */
const BROWSER_ANSWER_MS = 15_000;

export interface SharedBrowserOptions extends LaunchOptions {
  browserAnswerMs?: number;
  log?: Logger;
}

export class SharedBrowser {
  private readonly config: Config;
  private readonly options: SharedBrowserOptions;
  /** The latest launch: running, still starting, or failed. */
  private launch: Promise<Browser> | undefined;
  private readonly frozen = new WeakSet<Browser>();

  constructor(config: Config, options: SharedBrowserOptions = {}) {
    this.config = config;
    this.options = options;
  }

  /** The running browser, or a new one when there is none that works. */
  async get(): Promise<Browser> {
    const { launch } = this;
    const browser = await launch?.catch(() => undefined);
    if (browser?.isConnected() === true && !this.frozen.has(browser)) {
      return browser;
    }
    if (this.launch !== launch) {
      // While this call waited, another one started a new browser: share that one.
      return this.get();
    }
    this.launch = launchBrowser(this.config, this.options);
    return this.launch;
  }

  /**
   * Waits for `work`, which Playwright itself would do without a limit. If the browser has not done
   * it in time, the browser is frozen and gets replaced. The wait goes on until the old browser is
   * gone, up to 30 seconds more: that is what makes the work fail.
   */
  async replaceIfSlow<T>(browser: Browser, work: Promise<T>): Promise<T> {
    const timer = setTimeout(() => {
      this.replace(browser);
    }, this.options.browserAnswerMs ?? BROWSER_ANSWER_MS);
    try {
      return await work;
    } finally {
      clearTimeout(timer);
    }
  }

  async shutdown(): Promise<void> {
    const browser = await this.launch?.catch(() => undefined);
    if (browser === undefined || this.frozen.has(browser)) {
      // A frozen one is being closed already, and Playwright kills it when this process exits.
      return;
    }
    await browser.close().catch(() => undefined);
  }

  /** The next call gets a new browser. The other calls on this one end when it is gone. */
  private replace(browser: Browser): void {
    if (this.frozen.has(browser)) {
      return;
    }
    this.frozen.add(browser);
    this.options.log?.("browser_frozen");
    // Playwright kills the process when it does not close within 30 seconds.
    browser.close().catch(() => undefined);
  }
}
