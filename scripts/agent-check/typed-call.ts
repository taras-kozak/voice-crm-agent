// The page's side of a call, played by a script: it types what the user would say, confirms
// every screen frame and reports every sentence as spoken to its end at once,
// unless the script holds one to cut it off.
import { WebSocket } from "ws";

import { messageText } from "../../src/server/message-text.ts";
import type { ClientMessage, ServerMessage } from "../../src/shared/protocol.ts";

const OPEN_TIMEOUT_MS = 90_000;
const CLOSE_TIMEOUT_MS = 20_000;
const POLL_MS = 50;
/** `ended` while the agent says its goodbye: the reason follows it. */
const ENDING = "no reason given yet";

export interface CallOptions {
  /** The address of the server's WebSocket. */
  url: string;
  /** The origin the script claims: one the server allows. */
  origin: string;
  accessCode: string | undefined;
  /** Stops waiting for the greeting. */
  signal: AbortSignal;
  /** Called with every sentence the agent says. */
  onSentence(text: string): void;
  /** Called with every transcript line about an action on screen. */
  onAction(text: string): void;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** Waits until the condition holds. False when the time ran out first. */
export async function waitFor(condition: () => boolean, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) {
      return false;
    }
    await sleep(POLL_MS);
  }
  return true;
}

export class TypedCall {
  /** Every sentence the agent said, in order. */
  readonly sentences: string[] = [];
  /** When each of them came. */
  readonly saidAt: number[] = [];
  /** Why the call is over: the server's reason, a refusal, or "closed". */
  ended: string | undefined;
  private readonly socket: WebSocket;
  private readonly options: CallOptions;
  /** Which sentence to leave unfinished, and that sentence once it came. */
  private holds: ((text: string) => boolean) | undefined;
  private open: { id: string; text: string } | undefined;
  private lastMessageAt = Date.now();

  private constructor(options: CallOptions) {
    this.options = options;
    this.socket = new WebSocket(options.url, { origin: options.origin });
    this.socket.on("open", () => {
      this.send({ type: "start_call", code: options.accessCode });
    });
    this.socket.on("message", (data, isBinary) => {
      this.lastMessageAt = Date.now();
      if (isBinary) {
        this.send({ type: "frame_ack" });
        return;
      }
      this.receive(JSON.parse(messageText(data)) as ServerMessage);
    });
    this.socket.on("close", () => {
      this.ended ??= "closed";
    });
    this.socket.on("error", () => {
      this.ended ??= "closed";
    });
  }

  /** Starts a call and waits for the agent's greeting. */
  static async open(options: CallOptions): Promise<TypedCall> {
    const call = new TypedCall(options);
    await waitFor(
      () => call.sentences.length > 0 || call.ended !== undefined || options.signal.aborted,
      OPEN_TIMEOUT_MS,
    );
    if (call.sentences.length === 0) {
      call.socket.terminate();
      throw new Error(`The call did not start: ${call.ended ?? "no greeting arrived"}.`);
    }
    return call;
  }

  type(text: string): void {
    this.send({ type: "user_text", text, notEcho: true });
  }

  /**
   * The next sentence that matches is still being spoken: its end is not reported until `cutOff`
   * or `holdNothing`.
   */
  hold(matches: (text: string) => boolean): void {
    this.holds = matches;
  }

  /** The held sentence, once the agent said it. */
  get held(): string | undefined {
    return this.open?.text;
  }

  holdNothing(): void {
    this.holds = undefined;
  }

  /**
   * Stops the held sentence, of which the user heard `spoken`. In the order the page reports it:
   * the interruption first, then the end of the sentence.
   */
  cutOff(spoken: string): void {
    const sentence = this.open;
    if (sentence === undefined) {
      return;
    }
    this.open = undefined;
    this.send({ type: "interrupt", spoken, approximate: false });
    this.send({
      type: "speech_done",
      id: sentence.id,
      complete: false,
      spoken,
      approximate: false,
    });
  }

  /** Waits until the server has sent nothing for this long. */
  async quiet(ms: number): Promise<void> {
    await waitFor(() => Date.now() - this.lastMessageAt >= ms, ms * 20);
  }

  /** Why the call is over, once the server has said it; undefined while the call is open. */
  async endReason(): Promise<string | undefined> {
    await waitFor(
      () => this.ended !== ENDING || this.socket.readyState === WebSocket.CLOSED,
      CLOSE_TIMEOUT_MS,
    );
    return this.ended;
  }

  /** Ends the call the way the End call button does, and waits for the connection to close. */
  async end(): Promise<void> {
    if (this.socket.readyState === WebSocket.OPEN) {
      this.send({ type: "end_call" });
    }
    const closed = await waitFor(
      () => this.socket.readyState === WebSocket.CLOSED,
      CLOSE_TIMEOUT_MS,
    );
    if (!closed) {
      this.socket.terminate();
    }
  }

  private receive(message: ServerMessage): void {
    switch (message.type) {
      case "say":
        this.sentences.push(message.text);
        this.saidAt.push(Date.now());
        this.options.onSentence(message.text);
        if (this.holds?.(message.text) === true) {
          this.holds = undefined;
          this.open = { id: message.id, text: message.text };
          return;
        }
        this.send({
          type: "speech_done",
          id: message.id,
          complete: true,
          spoken: message.text,
          approximate: false,
        });
        return;
      case "action":
        this.options.onAction(message.text);
        return;
      case "call_started":
      case "call_open":
        return;
      case "call_ending":
        this.ended ??= ENDING;
        return;
      case "call_ended":
        if (this.ended === undefined || this.ended === ENDING) {
          this.ended = message.reason;
        }
        return;
      default:
        this.ended ??= message.type;
    }
  }

  private send(message: ClientMessage): void {
    if (this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(message));
    }
  }
}
