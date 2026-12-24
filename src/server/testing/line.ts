// The network between the page and the test server: a TCP proxy that a test can cut, close or make
// silent. The page's own WebSocket runs over it, so the browser reports the close codes it reports
// when a real network fails.
import { connect, createServer, type AddressInfo, type Socket } from "node:net";

import type { TestServer } from "./harness.ts";

type Direction = "toServer" | "toPage";

/** Between the head of an HTTP answer and what follows it. */
const END_OF_HEAD = "\r\n\r\n";

export interface Line {
  /** Open the page here: the server allows this origin. */
  address: string;
  /** How many connections were asked for so far, the refused ones too. */
  connections(): number;
  /** Breaks every connection without a close message. A new one can be opened at once. */
  cut(): void;
  /** Refuses new connections and leaves the open ones alone. */
  refuse(): void;
  /** Breaks every connection and refuses new ones. */
  down(): void;
  /** Accepts connections again. */
  up(): void;
  /**
   * Drops everything that travels this way, on open and on new connections, and closes none.
   * `afterHandshake`: a new WebSocket still opens, and only what the server sends on it is lost.
   */
  hold(direction: Direction | "both", options?: { afterHandshake?: boolean }): void;
  /** New WebSockets open, but what the server sends on them arrives only after `flow`. */
  delay(): void;
  /** Ends `hold` and `delay`. A connection that lost something stays silent: TCP never skips bytes. */
  flow(): void;
  close(): Promise<void>;
}

export async function openLine(server: TestServer): Promise<Line> {
  const target = Number(new URL(server.address).port);
  const open = new Set<Socket>();
  let held: ReadonlySet<Direction> = new Set();
  let handshakePasses = false;
  let delaying = false;
  let refusing = false;
  let asked = 0;

  /** Passes on what comes from one socket to the other, until the line loses some of it. */
  const pass = (from: Socket, to: Socket, direction: Direction) => {
    let lost = false;
    let head = "";
    from.on("data", (chunk: Buffer) => {
      const headBefore = head.length;
      const inHead = !head.includes(END_OF_HEAD);
      if (inHead) {
        head += chunk.toString("latin1");
      }
      if (lost) {
        return;
      }
      if (delaying && direction === "toPage" && inHead && head.includes(END_OF_HEAD)) {
        const headBytes = head.indexOf(END_OF_HEAD) + END_OF_HEAD.length - headBefore;
        to.write(chunk.subarray(0, headBytes));
        from.pause();
        if (headBytes < chunk.length) {
          from.unshift(chunk.subarray(headBytes));
        }
        return;
      }
      if (!held.has(direction)) {
        to.write(chunk);
        return;
      }
      if (handshakePasses && direction === "toPage" && inHead) {
        const end = head.indexOf(END_OF_HEAD);
        const headBytes = end === -1 ? chunk.length : end + END_OF_HEAD.length - headBefore;
        to.write(chunk.subarray(0, headBytes));
        lost = headBytes < chunk.length;
        return;
      }
      lost = true;
    });
    from.on("error", () => undefined);
    from.on("close", () => {
      open.delete(from);
      to.end();
    });
    open.add(from);
  };

  const cut = () => {
    for (const socket of open) {
      socket.destroy();
    }
  };

  const proxy = createServer((page) => {
    asked += 1;
    if (refusing) {
      page.on("error", () => undefined);
      page.destroy();
      return;
    }
    const upstream = connect(target, "127.0.0.1");
    pass(page, upstream, "toServer");
    pass(upstream, page, "toPage");
  });
  await new Promise<void>((resolve) => {
    proxy.listen(0, "127.0.0.1", resolve);
  });
  const address = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`;
  server.config.allowedOrigins.push(address);

  return {
    address,
    connections: () => asked,
    cut,
    refuse: () => {
      refusing = true;
    },
    down: () => {
      refusing = true;
      cut();
    },
    up: () => {
      refusing = false;
    },
    hold: (direction, { afterHandshake = false } = {}) => {
      held = new Set(direction === "both" ? (["toServer", "toPage"] as const) : [direction]);
      handshakePasses = afterHandshake;
    },
    delay: () => {
      delaying = true;
    },
    flow: () => {
      held = new Set();
      delaying = false;
      for (const socket of open) {
        socket.resume();
      }
    },
    close: () =>
      new Promise((resolve) => {
        proxy.close(() => {
          resolve();
        });
        cut();
      }),
  };
}
