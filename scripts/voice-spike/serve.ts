// Serves the voice spike page on loopback: speech recognition needs a secure context, and
// http://127.0.0.1 counts as one while a file:// page does not reliably get the microphone.
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";

const port = 4173;
const pageUrl = new URL("./index.html", import.meta.url);

const server = createServer((request, response) => {
  if (request.url !== "/") {
    response.writeHead(404).end();
    return;
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD" }).end();
    return;
  }
  readFile(pageUrl).then(
    (page) => {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(page);
    },
    (error: unknown) => {
      console.error("Voice spike: cannot read the page:", error);
      response.writeHead(500).end();
    },
  );
});

server.on("error", (error: NodeJS.ErrnoException) => {
  console.error(
    error.code === "EADDRINUSE"
      ? `Voice spike: port ${port} is in use; stop the other server (Vite preview uses it too).`
      : `Voice spike: ${error.message}`,
  );
  process.exitCode = 1;
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Voice spike: open http://127.0.0.1:${port}/ in Chrome`);
});
