// Asks a new image whether it can hold a call, before it replaces the running one: the server's
// settings can be read, and Chromium starts and shows a page. `deploy/remote-deploy.sh` runs it on
// the machine, in the image it has just built. It opens no address and saves nothing.
import { launchBrowser } from "../src/server/crm/browser.ts";
import { ConfigError, loadConfig, type Config } from "../src/server/config.ts";

const LIMIT_MS = 60_000;

async function showPage(config: Config): Promise<void> {
  const browser = await launchBrowser(config);
  const page = await browser.newPage();
  await page.setContent("<title>ready</title>");
  if ((await page.title()) !== "ready") {
    throw new Error("Chromium started, but did not show a page.");
  }
  await browser.close();
}

setTimeout(() => {
  console.error(`The image did not answer within ${LIMIT_MS / 1000} seconds.`);
  process.exit(1);
}, LIMIT_MS).unref();

try {
  await showPage(loadConfig(process.env));
  console.log("The image reads its settings and starts Chromium.");
} catch (error) {
  // The message names a setting without its value, which may be a secret.
  console.error(error instanceof ConfigError ? error.message : error);
  process.exit(1);
}
