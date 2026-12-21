// The call's WebSocket: JSON messages both ways, screen frames from the server as binary.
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
        // The page trusts its own server for the shape; the type is checked by the compiler.
        handlers.message(JSON.parse(event.data) as ServerMessage);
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

  close(): void {
    this.socket.close();
  }
}
