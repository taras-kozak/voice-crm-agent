// The call's WebSocket: JSON messages both ways; as binary, screen frames from the server and
// the user's speech to it.
import type { ClientMessage, ServerMessage } from "../server/protocol.ts";

export interface ConnectionHandlers {
  message(message: ServerMessage): void;
  frame(jpeg: ArrayBuffer): void;
  closed(): void;
}

function socketAddress(location: Location): string {
  const scheme = location.protocol === "https:" ? "wss:" : "ws:";
  return `${scheme}//${location.host}/ws`;
}

/** Text that is not JSON is dropped. */
function parseMessage(text: string): ServerMessage | undefined {
  try {
    // The page trusts its own server for the shape; the type is checked by the compiler.
    return JSON.parse(text) as ServerMessage;
  } catch {
    return undefined;
  }
}

export class CallConnection {
  private readonly socket: WebSocket;

  /** Opens the socket and sends `start_call` as its first message. */
  constructor(start: ClientMessage, handlers: ConnectionHandlers) {
    this.socket = new WebSocket(socketAddress(window.location));
    this.socket.binaryType = "arraybuffer";
    this.socket.addEventListener("open", () => {
      this.send(start);
    });
    this.socket.addEventListener("message", (event: MessageEvent<unknown>) => {
      if (event.data instanceof ArrayBuffer) {
        handlers.frame(event.data);
      } else if (typeof event.data === "string") {
        const message = parseMessage(event.data);
        if (message !== undefined) {
          handlers.message(message);
        }
      }
    });
    this.socket.addEventListener("close", () => {
      handlers.closed();
    });
  }

  send(message: ClientMessage): void {
    if (this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(message));
    }
  }

  sendAudio(samples: Int16Array<ArrayBuffer>): void {
    if (this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(samples);
    }
  }

  close(): void {
    this.socket.close();
  }
}
