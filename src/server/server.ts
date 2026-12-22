// The HTTP server for the page and the WebSocket server for calls, on one port.
import { createServer, type Server } from "node:http";
import type { Duplex } from "node:stream";

import { WebSocketServer } from "ws";

import { MAX_FRAME_BYTES } from "./protocol.ts";
import { CallSession, type SessionDeps } from "./session.ts";
import { serveStatic } from "./static.ts";

export interface ServerDeps extends SessionDeps {
  /** The folder with the page's files. Nothing outside it is served. */
  publicDir: string;
}

export interface CallServer {
  http: Server;
  close(): Promise<void>;
}

/** Answers and cuts the connection: a client that keeps its side open would hold it for good. */
function reject(socket: Duplex, status: string): void {
  socket.once("finish", () => {
    socket.destroy();
  });
  socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

export function createCallServer(deps: ServerDeps): CallServer {
  const http = createServer((request, response) => {
    if (request.url === "/healthz") {
      response.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" }).end("ok");
      return;
    }
    serveStatic(deps.publicDir, request, response).catch(() => {
      response.destroy();
    });
  });

  // `maxPayload` makes ws close a connection that sends a larger frame.
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME_BYTES });

  http.on("upgrade", (request, socket, head) => {
    // Node removes its own error listener on upgrade: without this one, a client that resets
    // the connection before the refusal is written crashes the process with EPIPE.
    socket.on("error", () => undefined);
    if (request.url !== "/ws") {
      reject(socket, "404 Not Found");
      return;
    }
    // Browsers always send Origin on a WebSocket, and a page cannot forge it: this is what
    // keeps another site in the user's browser from opening a call on a local server.
    const origin = request.headers.origin;
    if (origin === undefined || !deps.config.allowedOrigins.includes(origin)) {
      deps.log("upgrade_refused", { origin: (origin ?? "none").slice(0, 100) });
      reject(socket, "403 Forbidden");
      return;
    }
    sockets.handleUpgrade(request, socket, head, (webSocket) => {
      new CallSession(webSocket, deps);
    });
  });

  return {
    http,
    close: async () => {
      for (const client of sockets.clients) {
        client.terminate();
      }
      sockets.close();
      await new Promise<void>((resolve) => {
        http.close(() => {
          resolve();
        });
        http.closeAllConnections();
      });
    },
  };
}
