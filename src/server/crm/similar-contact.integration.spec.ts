import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import type { Browser, BrowserContext, Page } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { loadConfig, type Config } from "../config.ts";
import { launchBrowser, openContext } from "./browser.ts";
import { EspoDriver } from "./driver.ts";

const KNOWN = "c0000000000000009";
const ALSO_SIMILAR = "c0000000000000008";
const CREATED = "c0000000000000010";

/**
 * The new contact form of a CRM that holds a similar contact, with EspoCRM's own selectors: Save
 * opens the duplicate dialog, and only the dialog's button creates the contact. A test sets
 * `cannotCreate` (the button is disabled), `listsAnother` (the dialog names a second contact) or
 * `staysOpen` (the button creates the contact, and the page then shows nothing of it).
 */
const FORM_PAGE = `<!doctype html><title>CRM</title>
<div class="detail-button-container"><button data-action="save">Save</button></div>
<div class="page-header"><span class="title">Contact</span></div>
<div class="record">
  <input data-name="firstName" value="Anna"><input data-name="lastName" value="Testenko">
  <div class="field" data-name="emailAddress"><input class="email-address"></div>
  <div class="field" data-name="phoneNumber"><input class="phone-number"></div>
  <textarea data-name="addressStreet"></textarea><input data-name="addressCity">
  <input data-name="addressState"><input data-name="addressPostalCode">
  <input data-name="addressCountry"><textarea data-name="description"></textarea>
</div>
<script>
  window.created = 0;
  document.querySelector('[data-action="save"]').addEventListener("click", () => {
    const dialog = document.createElement("div");
    dialog.className = "modal-dialog";
    dialog.innerHTML = '<table><tr data-id="${KNOWN}"><td data-name="name">Anna Testenko</td></tr></table>' +
      '<button data-name="save">Create</button><button data-name="cancel">Cancel</button>';
    if (window.listsAnother === true) {
      dialog.querySelector("table").insertAdjacentHTML("beforeend",
        '<tr data-id="${ALSO_SIMILAR}"><td data-name="name">Hanna Testenko</td></tr>');
    }
    dialog.querySelector('[data-name="save"]').disabled = window.cannotCreate === true;
    dialog.querySelector('[data-name="save"]').addEventListener("click", () => {
      window.created += 1;
      if (window.staysOpen === true) {
        return;
      }
      dialog.remove();
      window.location.hash = "#Contact/view/${CREATED}";
    });
    dialog.querySelector('[data-name="cancel"]').addEventListener("click", () => dialog.remove());
    document.body.append(dialog);
  });
</script>`;

describe("Given a filled form, and a CRM that warns about a similar contact", () => {
  let site: Server;
  let config: Config;
  let browser: Browser | undefined;
  let context: BrowserContext;
  let tab: Page;
  let driver: EspoDriver;

  beforeAll(async () => {
    site = createServer((request, response) => {
      if (request.url?.startsWith("/api/v1/Contact/") === true) {
        const contact = { id: CREATED, firstName: "Anna", lastName: "Testenko" };
        response
          .writeHead(200, { "content-type": "application/json" })
          .end(JSON.stringify(contact));
      } else {
        response.writeHead(200, { "content-type": "text/html" }).end(FORM_PAGE);
      }
    });
    await new Promise<void>((resolve) => site.listen(0, "127.0.0.1", resolve));
    const { port } = site.address() as AddressInfo;
    config = loadConfig({ ESPOCRM_URL: `http://127.0.0.1:${port}/`, ACTION_TIMEOUT_MS: "2000" });
    browser = await launchBrowser(config);
  });

  afterAll(async () => {
    await browser?.close();
    await new Promise((resolve) => site.close(resolve));
  });

  beforeEach(async () => {
    if (browser === undefined) {
      throw new Error("Chromium did not start");
    }
    ({ context, page: tab } = await openContext(browser, config));
    await tab.goto(`${config.espoUrl}#Contact/create`);
    driver = new EspoDriver(tab, config);
  });

  afterEach(async () => {
    await context.close();
  });

  const created = () => tab.evaluate("window.created");
  const dialogs = () => tab.locator(".modal-dialog").count();

  describe("when the caller knows that contact", () => {
    it("then the contact is created once beside it", async () => {
      const outcome = await driver.save(new AbortController().signal, new Set([KNOWN]));

      expect(outcome).toMatchObject({ ok: true, id: CREATED });
      expect(await created()).toBe(1);
    });
  });

  describe("when the caller does not know it", () => {
    it("then nothing is created, and the result names it", async () => {
      const outcome = await driver.save(new AbortController().signal, new Set(["another"]));

      expect(outcome).toMatchObject({ reason: "duplicate", existing: [{ id: KNOWN }] });
      expect(await created()).toBe(0);
    });
  });

  describe("when the dialog lists that contact and one the caller does not know", () => {
    it("then nothing is created, the dialog is closed, and the result names both", async () => {
      await tab.evaluate("window.listsAnother = true");

      const outcome = await driver.save(new AbortController().signal, new Set([KNOWN]));

      expect(outcome).toMatchObject({
        reason: "duplicate",
        existing: [{ id: KNOWN }, { id: ALSO_SIMILAR }],
      });
      expect(await created()).toBe(0);
      expect(await dialogs()).toBe(0);
    });
  });

  describe("when the dialog's button was pressed and the dialog never closes", () => {
    it("then the outcome is not known, as the contact may be stored", async () => {
      await tab.evaluate("window.staysOpen = true");

      const outcome = await driver.save(new AbortController().signal, new Set([KNOWN]));

      expect(outcome).toMatchObject({ ok: false, reason: "unknown" });
      expect(await created()).toBe(1);
    });
  });

  describe("when the user interrupts while the cursor moves to the dialog's button", () => {
    it("then nothing is created, and the dialog is closed", async () => {
      const abort = new AbortController();
      const saving = driver.save(abort.signal, new Set([KNOWN]));
      await tab.locator(".modal-dialog").waitFor();
      abort.abort();

      expect(await saving).toMatchObject({ ok: false, reason: "duplicate" });
      expect(await created()).toBe(0);
      expect(await dialogs()).toBe(0);
    });
  });

  describe("when the dialog's button cannot be pressed", () => {
    it("then the save has failed for another reason than the warning, and the dialog is closed", async () => {
      await tab.evaluate("window.cannotCreate = true");

      const outcome = await driver.save(new AbortController().signal, new Set([KNOWN]));

      expect(outcome).toMatchObject({ ok: false, reason: "error" });
      expect(await dialogs()).toBe(0);
    });
  });
});
