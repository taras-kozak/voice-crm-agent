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
  readFile(pageUrl).then(
    (page) => {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(page);
    },
    () => {
      response.writeHead(500).end();
    },
  );
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Voice spike: open http://127.0.0.1:${port}/ in Chrome`);
});
