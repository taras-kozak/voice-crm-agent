// Shows the CRM frames the server sends. Each frame is an object URL that is revoked as soon
// as the next one is on screen, so a long call does not pile up images in memory.

export class FrameView {
  private readonly image: HTMLImageElement;
  private shown: string | undefined;
  /** The frame on screen while `shown` is still loading: revoked once `shown` settles. */
  private previous: string | undefined;

  constructor(image: HTMLImageElement) {
    this.image = image;
  }

  /** Displays a frame and calls `ready` once it is on screen (or could not be decoded). */
  show(jpeg: ArrayBuffer, ready: () => void): void {
    const next = URL.createObjectURL(new Blob([jpeg], { type: "image/jpeg" }));
    this.revokePrevious();
    this.previous = this.shown;
    this.shown = next;
    const settle = () => {
      this.revokePrevious();
      ready();
    };
    this.image.onload = settle;
    this.image.onerror = settle;
    this.image.src = next;
    this.image.hidden = false;
  }

  clear(): void {
    this.image.onload = null;
    this.image.onerror = null;
    this.image.hidden = true;
    this.image.removeAttribute("src");
    this.revokePrevious();
    if (this.shown !== undefined) {
      URL.revokeObjectURL(this.shown);
      this.shown = undefined;
    }
  }

  private revokePrevious(): void {
    if (this.previous !== undefined) {
      URL.revokeObjectURL(this.previous);
      this.previous = undefined;
    }
  }
}
