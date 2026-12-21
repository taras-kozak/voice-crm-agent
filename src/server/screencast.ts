// The live view of the CRM: JPEG frames from Chromium's screencast, which sends a frame only
// when the page repaints.
import type { Page } from "playwright";

export interface ScreenStream {
  /** The page shows the last frame: the next one may be sent. */
  ack(): void;
  stop(): Promise<void>;
}

/** Sends a frame to the page, or answers false when the connection cannot take it now. */
export type SendFrame = (frame: Buffer) => boolean;

/**
 * Lets one frame travel at a time. While the page has not confirmed the last frame, newer
 * frames replace each other instead of queueing, so a slow connection shows fewer frames,
 * never old ones; the newest is sent as soon as the page is ready. A frame the connection
 * refuses is held the same way, for the next repaint or confirmation.
 */
export class FrameGate {
  private readonly send: SendFrame;
  private waitingForAck = false;
  private held: Buffer | undefined;

  constructor(send: SendFrame) {
    this.send = send;
  }

  offer(frame: Buffer): void {
    if (this.waitingForAck || !this.send(frame)) {
      this.held = frame;
      return;
    }
    this.waitingForAck = true;
  }

  ack(): void {
    this.waitingForAck = false;
    const next = this.held;
    if (next !== undefined) {
      this.held = undefined;
      this.offer(next);
    }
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
  await cdp.send("Page.startScreencast", {
    format: "jpeg",
    quality: 70,
    maxWidth: viewport.width,
    maxHeight: viewport.height,
  });
  return {
    ack: () => {
      gate.ack();
    },
    stop: async () => {
      await cdp.send("Page.stopScreencast").catch(() => undefined);
      await cdp.detach().catch(() => undefined);
    },
  };
}
