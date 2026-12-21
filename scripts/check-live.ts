// Drives the real EspoCRM demo without the model: creates a contact under a name unique to this
// run, corrects a field, saves, verifies the stored record and deletes it again.
// Usage: pnpm check:live [--keep]
import { performance } from "node:perf_hooks";

import { launchBrowser, openCrmSession } from "../src/server/crm/browser.ts";
import { EspoDriver } from "../src/server/crm/driver.ts";
import { ConfigError, loadConfig } from "../src/server/config.ts";

const keep = process.argv.includes("--keep");
const never = new AbortController().signal;
const startedAt = performance.now();

function check(condition: boolean, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

function step(name: string): void {
  console.log(`${String(Math.round(performance.now() - startedAt)).padStart(6)} ms  ${name}`);
}

function unwrap<T extends { ok: boolean }>(result: T, what: string): Extract<T, { ok: true }> {
  check(result.ok, `${what} failed: ${JSON.stringify(result)}`);
  return result as Extract<T, { ok: true }>;
}

async function run(driver: EspoDriver, base: string): Promise<string> {
  const unique = `Check${Date.now().toString(36)}`;
  const email = `anna.${unique.toLowerCase()}@example.com`;

  unwrap(await driver.openContacts(never), "openContacts");
  step("Contacts list open");

  const outside = await driver.fillForm({ firstName: "Nobody" }, never);
  check(!outside.ok && outside.error.includes("Contacts list"), "fillForm ran off the form");

  unwrap(await driver.startNewContact(never), "startNewContact");
  step("new contact form open");

  const filled = unwrap(
    await driver.fillForm(
      {
        firstName: "Anna",
        lastName: unique,
        emailAddress: email,
        phoneNumber: "050 123 45 67",
        addressStreet: "1 Test Street",
        addressCity: "Kyiv",
        addressCountry: "Ukraine",
        description: "Created by the live check. Safe to delete.",
        nickname: "none",
      },
      never,
    ),
    "fillForm",
  );
  check(filled.filled["firstName"] === "Anna", "first name not read back");
  check(filled.filled["emailAddress"] === email, "email not read back");
  check(
    filled.notFilled.some((entry) => entry.field === "nickname"),
    "unknown field not reported",
  );
  step("form filled");

  const corrected = unwrap(await driver.fillForm({ firstName: "Hanna" }, never), "correction");
  check(
    corrected.form.fields.firstName === "Hanna",
    `correction gave ${corrected.form.fields.firstName}`,
  );
  const cleared = unwrap(await driver.fillForm({ phoneNumber: "" }, never), "clearing the phone");
  check(cleared.form.fields.phoneNumber === "", "the phone was not cleared");
  unwrap(await driver.fillForm({ phoneNumber: "050 123 45 67" }, never), "phone again");
  step("field replaced and cleared");

  const stopped = new AbortController();
  stopped.abort();
  const skipped = unwrap(await driver.fillForm({ addressState: "Kyiv" }, stopped.signal), "abort");
  check(
    skipped.interrupted && skipped.form.fields.addressState === "",
    "an aborted field was typed",
  );

  const first = unwrap(await driver.selectAccount("Stratabiz", never), "selectAccount");
  check(first.linked === "Stratabiz", `linked ${String(first.linked)}`);
  const second = unwrap(await driver.selectAccount("Janeville", never), "account change");
  check(second.accounts.join() === "Janeville", `accounts are ${second.accounts.join()}`);
  const several = unwrap(await driver.selectAccount("Irving", never), "several matches");
  check(several.linked === null && several.offered.length > 1, "several matches were not reported");
  check(several.accounts.length === 0, "the account stayed linked after several matches");
  const none = unwrap(await driver.selectAccount("Strata Biz", never), "no match");
  check(none.linked === null && none.offered.length === 0, "a missing account was linked");
  unwrap(await driver.selectAccount("Stratabiz", never), "selectAccount again");
  const accounts = unwrap(await driver.listAccounts(), "listAccounts");
  check(accounts.names.includes("Stratabiz"), "the account list misses Stratabiz");
  unwrap(await driver.highlight("lastName", never), "highlight");
  step(`account linked; the demo lists ${accounts.names.length} accounts`);

  const notSaved = await driver.save(stopped.signal);
  check(!notSaved.ok && notSaved.reason === "interrupted", "an aborted save was clicked");

  const saved = await driver.save(never);
  check(saved.ok, `save failed: ${JSON.stringify(saved)}`);
  check(
    saved.differences.length === 0,
    `stored values differ: ${JSON.stringify(saved.differences)}`,
  );
  check(
    saved.stored.fields.firstName === "Hanna",
    "the stored first name is not the corrected one",
  );
  check(saved.stored.accounts.join() === "Stratabiz", "the stored account is not Stratabiz");
  step(`saved and verified: ${base}#Contact/view/${saved.id}`);

  try {
    const notAnId = await driver.openRecord("../../Admin", never);
    check(!notAnId.ok && notAnId.error.includes("Not a record id"), "a path was taken as an id");
    const opened = unwrap(await driver.openRecord(saved.id, never), "openRecord");
    check(opened.record.fields.lastName === unique, "the opened record is another contact");

    unwrap(await driver.openContacts(never), "back to the list");
    const found = unwrap(await driver.findContacts(unique, never), "findContacts");
    check(
      found.contacts.some((contact) => contact.id === saved.id),
      "search did not find the contact",
    );
    step("record opened and found by search");

    unwrap(await driver.startNewContact(never), "second form");
    unwrap(await driver.fillForm({ firstName: "Hanna", lastName: unique }, never), "duplicate");
    const duplicate = await driver.save(never);
    check(
      !duplicate.ok && duplicate.reason === "duplicate",
      "the duplicate dialog was not reported",
    );
    check(
      duplicate.existing?.some((contact) => contact.id === saved.id) === true,
      "wrong duplicate",
    );
    unwrap(await driver.fillForm({ lastName: "" }, never), "emptying the last name");
    const invalid = await driver.save(never);
    check(
      !invalid.ok && invalid.reason === "validation",
      "the validation message was not reported",
    );
    unwrap(await driver.cancel(never), "cancel");
    step("duplicate dialog and validation message reported");
  } finally {
    if (keep) {
      console.log(`Kept the record: ${base}#Contact/view/${saved.id}`);
    } else {
      unwrap(await driver.deleteContact(saved.id), "deleteContact");
      step("record deleted");
    }
  }
  return saved.id;
}

async function main(): Promise<number> {
  const config = loadConfig(process.env);
  const browser = await launchBrowser(config);
  try {
    const login = await openCrmSession(browser, config);
    check(login.ok, login.ok ? "" : login.error);
    step("logged in");
    await run(new EspoDriver(login.session.page, config), config.espoUrl);
    console.log(`Live check passed in ${Math.round(performance.now() - startedAt)} ms.`);
    return 0;
  } finally {
    await browser.close();
  }
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(error instanceof ConfigError ? error.message : error);
    process.exitCode = 1;
  },
);
