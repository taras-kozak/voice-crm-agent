// Drives the real EspoCRM demo without the model: creates a contact under a name unique to this
// run, corrects a field, saves, verifies the stored record and deletes it again. Whatever fails,
// every contact the run's saves named and every contact under the run's name is deleted at the
// end, unless --keep is given.
// Usage: pnpm check:live [--keep]
import { randomBytes } from "node:crypto";
import { performance } from "node:perf_hooks";

import type { Page } from "playwright";

import { launchBrowser, openCrmSession } from "../src/server/crm/browser.ts";
import { EspoDriver } from "../src/server/crm/driver.ts";
import { CURSOR_POSITION_SCRIPT } from "../src/server/crm/in-page.ts";
import { MAX_VALUE_LENGTH, type SaveOutcome } from "../src/server/crm/types.ts";
import { ConfigError, loadConfig, type Config } from "../src/server/config.ts";

const keep = process.argv.includes("--keep");
const never = new AbortController().signal;
const startedAt = performance.now();
// Added to every request while the second form runs: the waits must hold on a slow demo.
const SLOW_LATENCY_MS = 1500;
// How often the cleanup asks again for a contact an unknown save may still store.
const SEARCH_AGAIN_MS = 1000;

/** What the run's saves told about the contacts they may have stored. */
interface RunSaves {
  /** Every record id a save reported, stored or possibly stored. */
  ids: Set<string>;
  /** Saves that ended as `unknown` without naming a record: each may still store one. */
  unnamed: number;
}

const saves: RunSaves = { ids: new Set(), unnamed: 0 };

/** Saves, and keeps what the outcome says about a stored contact for the cleanup. */
async function save(
  driver: EspoDriver,
  signal: AbortSignal,
  known?: ReadonlySet<string>,
): Promise<SaveOutcome> {
  const outcome = await driver.save(signal, known);
  if (outcome.id !== undefined) {
    saves.ids.add(outcome.id);
  } else if (!outcome.ok && outcome.reason === "unknown") {
    saves.unnamed += 1;
  }
  return outcome;
}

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

/** Adds latency to every request of the page; the returned function takes it away again. */
async function slowNetwork(page: Page, latency: number): Promise<() => Promise<void>> {
  const cdp = await page.context().newCDPSession(page);
  const conditions = { offline: false, downloadThroughput: -1, uploadThroughput: -1 };
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { ...conditions, latency });
  return async () => {
    await cdp.send("Network.emulateNetworkConditions", { ...conditions, latency: 0 });
    await cdp.detach();
  };
}

/** The overlay cursor must stand in the middle of the element the driver last acted on. */
async function checkCursorAt(driver: EspoDriver, selector: string): Promise<void> {
  const box = await driver.page.locator(selector).first().boundingBox();
  const cursor = await driver.page.evaluate<{ x: number; y: number } | null>(
    CURSOR_POSITION_SCRIPT,
  );
  check(box !== null && cursor !== null, "no cursor or no field to compare");
  const dx = Math.abs(cursor.x - (box.x + box.width / 2));
  const dy = Math.abs(cursor.y - (box.y + box.height / 2));
  check(dx <= 2 && dy <= 2, `the cursor is ${dx}, ${dy} px away from the field it typed into`);
}

async function fillAndCorrect(driver: EspoDriver, unique: string): Promise<void> {
  const email = `anna.${unique.toLowerCase()}@example.com`;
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
        nickname: "none",
        addressState: "Kyiv\nOblast",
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
  check(
    filled.notFilled.some((entry) => entry.field === "addressState") &&
      filled.form.fields.addressState === "",
    "a line break was typed into a one-line field",
  );
  step("form filled");

  const description = "Created by the live check. Safe to delete. "
    .repeat(20)
    .slice(0, MAX_VALUE_LENGTH);
  const typingStarted = performance.now();
  const long = unwrap(await driver.fillForm({ description }, never), "the longest value");
  check(long.filled["description"] === description, "the longest value was not typed whole");
  const tooLong = unwrap(
    await driver.fillForm({ description: `${description}!` }, never),
    "too long",
  );
  check(
    tooLong.notFilled.some((entry) => entry.field === "description") &&
      tooLong.form.fields.description === description,
    "a value over the limit was typed",
  );
  step(
    `${MAX_VALUE_LENGTH} characters typed in ${Math.round(performance.now() - typingStarted)} ms`,
  );

  const corrected = unwrap(await driver.fillForm({ firstName: "Hanna" }, never), "correction");
  check(
    corrected.form.fields.firstName === "Hanna",
    `correction gave ${corrected.form.fields.firstName}`,
  );
  const cleared = unwrap(await driver.fillForm({ phoneNumber: "" }, never), "clearing the phone");
  check(cleared.form.fields.phoneNumber === "", "the phone was not cleared");
  unwrap(await driver.fillForm({ phoneNumber: "050 123 45 67" }, never), "phone again");
  await checkCursorAt(driver, '.record .field[data-name="phoneNumber"] input.phone-number');
  step("field replaced and cleared; the cursor stands on the field it typed into");

  const stopped = new AbortController();
  stopped.abort();
  const skipped = unwrap(await driver.fillForm({ addressState: "Kyiv" }, stopped.signal), "abort");
  check(
    skipped.interrupted && skipped.form.fields.addressState === "",
    "an aborted field was typed",
  );
  const read = unwrap(await driver.readForm(), "readForm");
  check(read.form.fields.firstName === "Hanna", "readForm does not show the corrected name");
}

async function chooseAccounts(driver: EspoDriver): Promise<void> {
  const first = unwrap(await driver.selectAccount("Stratabiz", never), "selectAccount");
  check(first.linked === "Stratabiz", `linked ${String(first.linked)}`);
  const second = unwrap(await driver.selectAccount("Janeville", never), "account change");
  check(second.accounts.join() === "Janeville", `accounts are ${second.accounts.join()}`);
  const several = unwrap(await driver.selectAccount("Irving", never), "several matches");
  check(several.linked === null && several.offered.length > 1, "several matches were not reported");
  check(
    several.accounts.join() === "Janeville",
    "the earlier account was dropped on several matches",
  );
  const none = unwrap(await driver.selectAccount("Strata Biz", never), "no match");
  check(none.linked === null && none.offered.length === 0, "a missing account was linked");
  const partial = unwrap(await driver.selectAccount("Strata", never), "a part of a name");
  check(
    partial.linked === null && partial.offered.includes("Stratabiz"),
    "a partial name was linked",
  );
  check(
    partial.accounts.join() === "Janeville",
    "the earlier account was dropped on no exact match",
  );
  const blank = await driver.selectAccount("   ", never);
  check(!blank.ok, "an empty account name was typed");
  const cleared = unwrap(await driver.clearAccount(never), "clearAccount");
  check(cleared.accounts.length === 0, "clearAccount left a link");
  unwrap(await driver.selectAccount(" Stratabiz ", never), "selectAccount again");
  const accounts = unwrap(await driver.listAccounts(), "listAccounts");
  check(accounts.names.includes("Stratabiz"), "the account list misses Stratabiz");
  check(accounts.total >= accounts.names.length, "the account total is below the names listed");
  unwrap(await driver.highlight("lastName", never), "highlight");
  step(`accounts chosen, kept, cleared and linked; the demo lists ${accounts.total} accounts`);
}

async function saveAndVerify(driver: EspoDriver, base: string): Promise<string> {
  const stopped = new AbortController();
  stopped.abort();
  const notSaved = await save(driver, stopped.signal);
  check(!notSaved.ok && notSaved.reason === "interrupted", "an aborted save was clicked");

  const saved = await save(driver, never);
  check(saved.ok, `save failed: ${JSON.stringify(saved)}`);
  step(`saved: ${base}#Contact/view/${saved.id}`);
  check(
    saved.differences.length === 0,
    `stored values differ: ${JSON.stringify(saved.differences)}`,
  );
  check(
    saved.stored.fields.firstName === "Hanna",
    "the stored first name is not the corrected one",
  );
  check(saved.stored.accounts.join() === "Stratabiz", "the stored account is not Stratabiz");
  step("stored record verified");
  return saved.id;
}

async function findAndMeetErrors(driver: EspoDriver, unique: string, id: string): Promise<void> {
  const notAnId = await driver.openRecord("../../Admin", never);
  check(!notAnId.ok && notAnId.error.includes("Not a record id"), "a path was taken as an id");
  const opened = unwrap(await driver.openRecord(id, never), "openRecord");
  check(opened.record.fields.lastName === unique, "the opened record is another contact");

  unwrap(await driver.openContacts(never), "back to the list");
  const found = unwrap(await driver.findContacts(` ${unique} `, never), "findContacts");
  check(
    found.contacts.some((contact) => contact.id === id),
    "search did not find the contact",
  );
  step("record opened and found by search");

  const restore = await slowNetwork(driver.page, SLOW_LATENCY_MS);
  try {
    unwrap(await driver.startNewContact(never), "second form");
    unwrap(await driver.fillForm({ firstName: "Hanna", lastName: unique }, never), "duplicate");
    const duplicate = await save(driver, never);
    check(
      !duplicate.ok && duplicate.reason === "duplicate",
      `the duplicate dialog was not reported: ${JSON.stringify(duplicate)}`,
    );
    check(duplicate.existing?.some((contact) => contact.id === id) === true, "wrong duplicate");
    unwrap(await driver.fillForm({ lastName: "" }, never), "emptying the last name");
    const invalid = await save(driver, never);
    check(
      !invalid.ok && invalid.reason === "validation",
      "the validation message was not reported",
    );
    unwrap(await driver.fillForm({ lastName: unique }, never), "a changed form");
    const reopened = unwrap(await driver.openRecord(id, never), "openRecord from a changed form");
    check(reopened.record.fields.lastName === unique, "the record was not opened");
  } finally {
    await restore();
  }
  step(`with ${SLOW_LATENCY_MS} ms added to each request: duplicate, validation, leaving a form`);

  unwrap(await driver.openContacts(never), "back to the list for a second contact");
  unwrap(await driver.startNewContact(never), "a form like the first");
  unwrap(await driver.fillForm({ firstName: "Hanna", lastName: unique }, never), "the same name");
  const beside = await save(driver, never, new Set([id]));
  check(beside.ok && beside.id !== id, `not saved beside the known one: ${JSON.stringify(beside)}`);
  step("saved beside a contact the caller knows");

  unwrap(await driver.openContacts(never), "back to the list again");
  unwrap(await driver.startNewContact(never), "third form");
  unwrap(await driver.fillForm({ firstName: "Nobody" }, never), "a form to cancel");
  const left = unwrap(await driver.cancel(never), "cancel");
  check(left.page === "the Contacts list", `cancel led to ${left.page}`);
  step("a changed form cancelled");
}

async function exercise(driver: EspoDriver, base: string, unique: string): Promise<void> {
  unwrap(await driver.openContacts(never), "openContacts");
  step("Contacts list open");

  const outside = await driver.fillForm({ firstName: "Nobody" }, never);
  check(!outside.ok && outside.error.includes("Contacts list"), "fillForm ran off the form");

  unwrap(await driver.startNewContact(never), "startNewContact");
  step("new contact form open");

  await fillAndCorrect(driver, unique);
  await chooseAccounts(driver);
  const id = await saveAndVerify(driver, base);
  await findAndMeetErrors(driver, unique, id);
}

/** The contacts found under the run's name, and what the search left unsettled. */
interface Search {
  ids: string[];
  problem?: string;
}

/**
 * Searches the contacts under the run's name. Each save that ended as `unknown` without naming
 * a record is settled only by a contact no save named, so while one is not, the search is
 * repeated until the action timeout passes.
 */
async function searchRunName(
  driver: EspoDriver,
  unique: string,
  timeoutMs: number,
): Promise<Search> {
  const until = performance.now() + timeoutMs;
  const found = new Set<string>();
  for (;;) {
    const answer = await driver.contactsNamed(unique);
    if (!answer.ok) {
      return {
        ids: [...found],
        problem: `Could not look for the contacts named ${unique}: ${answer.error}`,
      };
    }
    for (const id of answer.ids) {
      found.add(id);
    }
    const unsettled = saves.unnamed - [...found].filter((id) => !saves.ids.has(id)).length;
    if (unsettled <= 0) {
      return { ids: [...found] };
    }
    if (performance.now() >= until) {
      return {
        ids: [...found],
        problem: `${unsettled} save(s) ended unknown and none of their contacts was found: search the demo for ${unique}.`,
      };
    }
    await new Promise((resolve) => setTimeout(resolve, SEARCH_AGAIN_MS));
  }
}

/**
 * Deletes the contacts the saves named and those found under the run's name, or names them
 * with --keep. The named ones are deleted even when the search fails. Returns the problems.
 */
async function cleanUp(
  driver: EspoDriver,
  unique: string,
  config: Config,
): Promise<string | undefined> {
  const base = config.espoUrl;
  const search = await searchRunName(driver, unique, config.actionTimeoutMs);
  const ids = [...new Set([...saves.ids, ...search.ids])];
  const problems = search.problem === undefined ? [] : [search.problem];
  if (keep) {
    for (const id of ids) {
      console.log(`Kept the record: ${base}#Contact/view/${id}`);
    }
  } else {
    const failed: string[] = [];
    for (const id of ids) {
      const deleted = await driver.deleteContact(id);
      if (!deleted.ok) {
        failed.push(`${base}#Contact/view/${id} (${deleted.error})`);
      }
    }
    step(`${ids.length - failed.length} record(s) deleted`);
    if (failed.length > 0) {
      problems.push(`Left in the demo: ${failed.join(", ")}`);
    }
  }
  return problems.length === 0 ? undefined : problems.join(" ");
}

/** Runs the check, then cleans up; the check's own error is reported first and kept. */
async function run(driver: EspoDriver, config: Config): Promise<void> {
  const unique = `Check${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;
  let failure: { error: unknown } | undefined;
  try {
    await exercise(driver, config.espoUrl, unique);
  } catch (error) {
    failure = { error };
  }
  const leftover = await cleanUp(driver, unique, config).catch(
    (error: unknown) => `Cleanup failed, look for contacts named ${unique}: ${String(error)}`,
  );
  if (failure !== undefined) {
    if (leftover !== undefined) {
      console.error(leftover);
    }
    throw failure.error;
  }
  check(leftover === undefined, leftover ?? "");
}

async function main(): Promise<number> {
  const config = loadConfig(process.env);
  const browser = await launchBrowser(config);
  try {
    const login = await openCrmSession(browser, config);
    check(login.ok, login.ok ? "" : login.error);
    step("logged in");
    await run(new EspoDriver(login.session.page, config), config);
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
