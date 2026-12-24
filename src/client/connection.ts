// The call's connection: JSON messages both ways; as binary, screen frames from the server and the
// user's speech to it. When its WebSocket is cut, it opens another one and returns to the same call
// (`../server/resume.ts`), so the rest of the page sees one connection for the whole call.
import type { ClientMessage, ServerMessage } from "../server/protocol.ts";
import { CUT_CODE, isCounted, PING_MS, RESUME_MS, RETURNING_CODE } from "../server/resume.ts";

/** With this many questions unanswered, the server is out of reach. */
const MAX_UNANSWERED = 2;
/** A new connection that has not brought the call back after this long is given up. */
const ATTEMPT_MS = 5_000;
const RETRY_AFTER_MS = 1_000;

export interface ConnectionHandlers {
  message(message: ServerMessage): void;
  frame(jpeg: ArrayBuffer): void;
  /** The connection was cut, and the page is trying to return to the call. */
  lost(): void;
  /** The page has its call back. What it missed follows as messages. */
  returned(): void;
  /** The connection is gone for good. */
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
  private readonly handlers: ConnectionHandlers;
  private socket: WebSocket | undefined;
  /** Brings the page back to its call. In memory only, so a reload starts a new call. */
  private secret: string | undefined;
  /** What was sent in this call, to repeat what a cut connection lost. */
  private readonly sent: string[] = [];
  private receivedCount = 0;
  /** When the page stops trying to return; undefined while it is connected. */
  private returnUntil: number | undefined;
  private unanswered = 0;
  private pings: number | undefined;
  private attempt: number | undefined;

  /** Opens the socket and sends `start_call` as its first message. */
  constructor(start: ClientMessage, handlers: ConnectionHandlers) {
    this.handlers = handlers;
    this.open(() => start);
  }

  /** The connection was cut, and the call is not back yet. */
  get returning(): boolean {
    return this.returnUntil !== undefined;
  }

  /** How many of the call's messages arrived. */
  get received(): number {
    return this.receivedCount;
  }

  /** While the page returns to the call, the message is kept and sent after that. */
  send(message: ClientMessage): void {
    // Words must not count as an answer to what the user had not seen yet. Spoken ones bring the
    // count from when the user began to say them.
    const text = JSON.stringify(
      message.type === "user_text" ? { received: this.received, ...message } : message,
    );
    if (this.secret !== undefined && isCounted(message.type)) {
      this.sent.push(text);
    }
    if (!this.returning) {
      this.transmit(text);
    }
  }

  sendAudio(samples: Int16Array<ArrayBuffer>): void {
    if (!this.returning) {
      this.transmit(samples);
    }
  }

  close(): void {
    this.end();
    this.socket?.close();
    this.socket = undefined;
  }

  private transmit(data: string | Int16Array<ArrayBuffer>): void {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(data);
    }
  }

  /** `first` is asked once the socket is open: by then more may have arrived. */
  private open(first: () => ClientMessage): void {
    const socket = new WebSocket(socketAddress(window.location));
    this.socket = socket;
    socket.binaryType = "arraybuffer";
    // Events of a socket that was given up can still arrive: only the current one counts.
    socket.addEventListener("open", () => {
      if (this.socket === socket) {
        socket.send(JSON.stringify(first()));
      }
    });
    socket.addEventListener("message", (event: MessageEvent<unknown>) => {
      if (this.socket === socket) {
        this.onData(event.data);
      }
    });
    socket.addEventListener("close", (event) => {
      if (this.socket === socket) {
        this.onClose(event.code);
      }
    });
  }

  private onData(data: unknown): void {
    this.unanswered = 0;
    if (data instanceof ArrayBuffer) {
      this.handlers.frame(data);
      return;
    }
    const message = typeof data === "string" ? parseMessage(data) : undefined;
    if (message === undefined) {
      return;
    }
    switch (message.type) {
      case "pong":
        return;
      case "call_resumed":
        this.onReturned(message.received);
        return;
      case "call_gone":
        this.giveUp();
        return;
      case "call_started":
        this.secret = message.resume;
        this.watch();
        break;
      default:
        break;
    }
    this.receivedCount += isCounted(message.type) ? 1 : 0;
    this.handlers.message(message);
  }

  private onClose(code: number): void {
    this.socket = undefined;
    if (this.returning) {
      clearTimeout(this.attempt);
      this.attempt = window.setTimeout(this.tryToReturn, RETRY_AFTER_MS);
    } else if (this.secret !== undefined && code === CUT_CODE) {
      this.onLost();
    } else {
      this.giveUp();
    }
  }

  /**
   * Finds a dead connection: the browser does not close a WebSocket when the network goes, and shows
   * the page none of the server's pings.
   */
  private watch(): void {
    this.unanswered = 0;
    this.pings = window.setInterval(() => {
      if (this.unanswered >= MAX_UNANSWERED) {
        this.onLost();
        return;
      }
      this.unanswered += 1;
      this.send({ type: "ping" });
    }, PING_MS);
    window.addEventListener("offline", this.onLost);
  }

  private stopWatching(): void {
    clearInterval(this.pings);
    window.removeEventListener("offline", this.onLost);
  }

  private readonly onLost = (): void => {
    this.stopWatching();
    this.returnUntil = performance.now() + RESUME_MS;
    this.handlers.lost();
    this.tryToReturn();
  };

  private readonly tryToReturn = (): void => {
    clearTimeout(this.attempt);
    // The code tells the server to keep the call, should this still reach it.
    this.socket?.close(RETURNING_CODE);
    this.socket = undefined;
    const { secret, returnUntil } = this;
    if (secret === undefined || returnUntil === undefined || performance.now() >= returnUntil) {
      this.giveUp();
      return;
    }
    this.attempt = window.setTimeout(this.tryToReturn, ATTEMPT_MS);
    this.open(() => ({ type: "resume_call", call: secret, received: this.received }));
  };

  private onReturned(received: number): void {
    clearTimeout(this.attempt);
    this.returnUntil = undefined;
    for (const text of this.sent.slice(received)) {
      this.transmit(text);
    }
    this.watch();
    this.handlers.returned();
  }

  private giveUp(): void {
    this.end();
    this.handlers.closed();
  }

  private end(): void {
    this.stopWatching();
    clearTimeout(this.attempt);
    this.secret = undefined;
    this.returnUntil = undefined;
  }
}
