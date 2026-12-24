// The one Chromium process that serves every call. It starts with the first call, and a new one
// takes its place when it has died or is frozen: alive, but answering nothing.
import type { Browser } from "playwright";

import type { Config } from "../config.ts";
import type { Logger } from "../log.ts";
import { launchBrowser, type LaunchOptions } from "./browser.ts";

export interface SharedBrowserOptions extends LaunchOptions {
  log?: Logger;
}

export class SharedBrowser {
  private readonly config: Config;
  private readonly options: SharedBrowserOptions;
  private browser: Promise<Browser> | undefined;
  private readonly frozen = new WeakSet<Browser>();

  constructor(config: Config, options: SharedBrowserOptions = {}) {
    this.config = config;
    this.options = options;
  }

  /** The running browser, or a new one when there is none that works. */
  async get(): Promise<Browser> {
    const known = this.browser;
    const current = await known?.catch(() => undefined);
    if (current?.isConnected() === true && !this.frozen.has(current)) {
      return current;
    }
    if (this.browser !== known) {
      // Another call found it broken too and already started the replacement: share that one.
      return this.get();
    }
    this.browser = launchBrowser(this.config, this.options);
    return this.browser;
  }

  /**
   * Waits for work that Playwright itself would wait for without a limit. When it takes longer than
   * `limitMs`, the browser is frozen and is given up. That settles the work, at the latest when
   * Playwright kills the process.
   */
  async giveUpIfSlow<T>(browser: Browser, limitMs: number, work: Promise<T>): Promise<T> {
    const timer = setTimeout(() => {
      this.giveUp(browser);
    }, limitMs);
    try {
      return await work;
    } finally {
      clearTimeout(timer);
    }
  }

  async shutdown(): Promise<void> {
    const current = await this.browser?.catch(() => undefined);
    await current?.close().catch(() => undefined);
  }

  /** The next call gets a new browser. The other calls on this one end when it is gone. */
  private giveUp(browser: Browser): void {
    if (this.frozen.has(browser)) {
      return;
    }
    this.frozen.add(browser);
    this.options.log?.("browser_frozen");
    // Playwright kills the process when it does not close within 30 seconds.
    browser.close().catch(() => undefined);
  }
}
