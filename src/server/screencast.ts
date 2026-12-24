// The live view of the CRM: JPEG frames from Chromium's screencast, which sends a frame only
// when the page repaints.
import type { Page } from "playwright";

export interface ScreenStream {
  /** The page shows the last frame: the next one may be sent. */
  ack(): void;
  /** The page is on a new connection: it gets the newest frame again. */
  refresh(): void;
  stop(): Promise<void>;
}

/** How soon a frame the connection refused is offered to it again. */
const RETRY_MS = 100;

/** Sends a frame to the page, or answers false when the connection cannot take it now. */
export type SendFrame = (frame: Buffer) => boolean;

/**
 * Lets one frame travel at a time. While the page has not confirmed the last frame, newer
 * frames replace each other instead of queueing, so a slow connection shows fewer frames,
 * never old ones; the newest is sent as soon as the page is ready. A frame the connection
 * refuses is held the same way and offered again until it is taken: the page may not repaint
 * for a long time, and no confirmation comes for a frame that was never sent.
 */
export class FrameGate {
  private readonly send: SendFrame;
  private waitingForAck = false;
  private held: Buffer | undefined;
  /** The last frame sent. It may not have arrived when the connection was cut. */
  private last: Buffer | undefined;
  private retry: NodeJS.Timeout | undefined;
  private stopped = false;

  constructor(send: SendFrame) {
    this.send = send;
  }

  offer(frame: Buffer): void {
    if (this.stopped) {
      return;
    }
    // Always the newest frame: the one held before it is out of date, sent or not.
    this.held = frame;
    this.sendHeld();
  }

  ack(): void {
    this.waitingForAck = false;
    this.sendHeld();
  }

  refresh(): void {
    this.held ??= this.last;
    this.ack();
  }

  stop(): void {
    this.stopped = true;
    this.held = undefined;
    this.last = undefined;
    clearTimeout(this.retry);
  }

  private sendHeld(): void {
    if (this.waitingForAck || this.held === undefined) {
      return;
    }
    clearTimeout(this.retry);
    if (this.send(this.held)) {
      this.last = this.held;
      this.held = undefined;
      this.waitingForAck = true;
      return;
    }
    this.retry = setTimeout(() => {
      this.sendHeld();
    }, RETRY_MS);
  }
}

export async function startScreencast(page: Page, send: SendFrame): Promise<ScreenStream> {
  const gate = new FrameGate(send);
  const cdp = await page.context().newCDPSession(page);
  cdp.on("Page.screencastFrame", (event) => {
    // Chromium waits for this before it sends more; dropping is the gate's job.
    cdp.send("Page.screencastFrameAck", { sessionId: event.sessionId }).catch(() => undefined);
    gate.offer(Buffer.from(event.data, "base64"));
  });
  const viewport = page.viewportSize() ?? { width: 1280, height: 800 };
  try {
    await cdp.send("Page.startScreencast", {
      format: "jpeg",
      quality: 70,
      maxWidth: viewport.width,
      maxHeight: viewport.height,
    });
  } catch (error) {
    gate.stop();
    throw error;
  }
  return {
    ack: () => {
      gate.ack();
    },
    refresh: () => {
      gate.refresh();
    },
    stop: async () => {
      gate.stop();
      await cdp.send("Page.stopScreencast").catch(() => undefined);
      await cdp.detach().catch(() => undefined);
    },
  };
}
