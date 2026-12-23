import type { RawData } from "ws";

/** The bytes of a WebSocket message, whichever of its three shapes `ws` delivered it in. */
export function messageBytes(data: RawData): Buffer {
  if (Array.isArray(data)) {
    return Buffer.concat(data);
  }
  return data instanceof ArrayBuffer ? Buffer.from(data) : data;
}

export function messageText(data: RawData): string {
  return messageBytes(data).toString("utf8");
}
