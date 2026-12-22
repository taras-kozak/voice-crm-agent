// Serves the page's files from one folder and nothing outside it.
import { readFile, realpath } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

// Scripts and styles only from this origin; frames arrive as blobs, the call over a WebSocket
// to the same host.
const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; " +
    "connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; " +
    "frame-ancestors 'none'",
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "no-store",
};

/**
 * The file a request path names inside `root`, or undefined when the path is malformed, holds
 * a NUL, or resolves outside `root` (`/../.env`, `/%2e%2e/package.json`).
 */
export function resolvePublicPath(root: string, requestPath: string): string | undefined {
  let decoded: string;
  try {
    decoded = decodeURIComponent(requestPath.split("?")[0] ?? "");
  } catch {
    return undefined;
  }
  if (!decoded.startsWith("/") || decoded.includes("\0") || decoded.includes("\\")) {
    return undefined;
  }
  const base = path.resolve(root);
  const target = path.resolve(base, `.${decoded.endsWith("/") ? `${decoded}index.html` : decoded}`);
  return target.startsWith(base + path.sep) ? target : undefined;
}

/** A link inside the folder may point out of it: compare where both really are. */
async function reallyInside(root: string, file: string): Promise<boolean> {
  const [realRoot, realFile] = await Promise.all([realpath(root), realpath(file)]);
  return realFile.startsWith(realRoot + path.sep);
}

function send(response: ServerResponse, status: number, body: string | Buffer, type: string): void {
  response.writeHead(status, { ...SECURITY_HEADERS, "Content-Type": type }).end(body);
}

export async function serveStatic(
  root: string,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    send(response, 405, "Method not allowed", "text/plain; charset=utf-8");
    return;
  }
  const file = resolvePublicPath(root, request.url ?? "/");
  const type = file === undefined ? undefined : CONTENT_TYPES[path.extname(file)];
  if (file === undefined || type === undefined) {
    send(response, 404, "Not found", "text/plain; charset=utf-8");
    return;
  }
  try {
    if (!(await reallyInside(root, file))) {
      send(response, 404, "Not found", "text/plain; charset=utf-8");
      return;
    }
    send(response, 200, await readFile(file), type);
  } catch {
    send(response, 404, "Not found", "text/plain; charset=utf-8");
  }
}
