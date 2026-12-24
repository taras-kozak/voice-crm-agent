// Drives the EspoCRM contact pages. Each action checks which page it is on, acts through the
// attributes EspoCRM puts on its own controls, and reports what the page shows afterwards.
import { errors, type Locator, type Page, type Response } from "playwright";
import { z } from "zod";

import type { Config } from "../config.ts";
import { firstLine, NAVBAR_CONTACTS } from "./browser.ts";
import {
  CLEAR_POPOVERS_SCRIPT,
  highlightScript,
  moveCursorScript,
  SAVE_OUTCOME_SCRIPT,
  setHashScript,
} from "./in-page.ts";
import {
  CONTACT_FIELDS,
  isContactField,
  MAX_VALUE_LENGTH,
  RECORD_ID,
  type AccountOutcome,
  type ActionFailure,
  type ActionResult,
  type ContactField,
  type ContactSnapshot,
  type ContactSummary,
  type CrmDriver,
  type FieldDifference,
  type FieldNotFilled,
  type FillFailure,
  type FillResult,
  type HighlightTarget,
  type SaveFailure,
  type SaveOutcome,
} from "./types.ts";

const LIST_HASH = "#Contact";
const CREATE_HASH = "#Contact/create";

// Pacing only: how long the cursor takes to arrive, and how long a field may take to type.
const CURSOR_TRAVEL_MS = 350;
const FIELD_TYPING_MS = 1200;
const HIGHLIGHT_MS = 2500;
const MAX_ACCOUNTS = 50;
const MAX_CONTACTS = 10;
const MULTILINE_FIELDS: ReadonlySet<ContactField> = new Set(["addressStreet", "description"]);

const FIELD_INPUTS: Record<ContactField, string> = {
  firstName: '.record input[data-name="firstName"]',
  lastName: '.record input[data-name="lastName"]',
  emailAddress: '.record .field[data-name="emailAddress"] input.email-address',
  phoneNumber: '.record .field[data-name="phoneNumber"] input.phone-number',
  addressStreet: '.record textarea[data-name="addressStreet"]',
  addressCity: '.record input[data-name="addressCity"]',
  addressState: '.record input[data-name="addressState"]',
  addressPostalCode: '.record input[data-name="addressPostalCode"]',
  addressCountry: '.record input[data-name="addressCountry"]',
  description: '.record textarea[data-name="description"]',
};

// The record view shows the same cells as the form, without inputs.
const FIELD_CELLS: Record<ContactField, string> = {
  firstName: "name",
  lastName: "name",
  emailAddress: "emailAddress",
  phoneNumber: "phoneNumber",
  addressStreet: "address",
  addressCity: "address",
  addressState: "address",
  addressPostalCode: "address",
  addressCountry: "address",
  description: "description",
};

const ACCOUNTS_FIELD = '.record .field[data-name="accounts"]';
const SAVE_BUTTON = '.detail-button-container button[data-action="save"]';
const CANCEL_BUTTON = '.detail-button-container button[data-action="cancel"]';
const CREATE_BUTTON = '.page-header a[data-action="create"]';
const SUGGESTIONS = ".autocomplete-suggestions:visible .autocomplete-suggestion";
const RECORD_TITLE = ".page-header .title";

const text = z
  .string()
  .nullish()
  .transform((value) => value ?? "");

const storedContactSchema = z.object({
  id: z.string(),
  deleted: z.boolean().optional(),
  firstName: text,
  lastName: text,
  emailAddress: text,
  phoneNumber: text,
  addressStreet: text,
  addressCity: text,
  addressState: text,
  addressPostalCode: text,
  addressCountry: text,
  description: text,
  accountsNames: z.record(z.string(), z.string()).nullish(),
});

const contactListSchema = z.object({
  total: z.number(),
  list: z.array(z.object({ id: z.string(), name: text, accountName: text, emailAddress: text })),
});

const accountListSchema = z.object({
  total: z.number().optional(),
  list: z.array(z.object({ name: text })),
});

const contactSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  account: z.string(),
  email: z.string(),
});

const saveOutcomeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("saved"), id: z.string().regex(RECORD_ID) }),
  z.object({
    kind: z.literal("duplicate"),
    message: z.string(),
    existing: z.array(contactSummarySchema),
  }),
  z.object({ kind: z.literal("validation"), message: z.string(), fields: z.array(z.string()) }),
]);

interface ApiAnswer {
  status: number;
  body: string;
}

export function isRecordId(value: string): boolean {
  return RECORD_ID.test(value);
}

function fail(error: string): ActionFailure {
  return { ok: false, error };
}

function clean(value: string): string {
  return value.replaceAll("\u00a0", " ").trim();
}

/** Fields whose stored value is not the value the form held, ignoring outer whitespace. */
export function compareSnapshots(
  form: ContactSnapshot,
  stored: ContactSnapshot,
): FieldDifference[] {
  const differences: FieldDifference[] = [];
  for (const field of CONTACT_FIELDS) {
    const formValue = form.fields[field].trim();
    const storedValue = stored.fields[field].trim();
    if (formValue !== storedValue) {
      differences.push({ field, form: formValue, stored: storedValue });
    }
  }
  const formAccounts = form.accounts.toSorted();
  const storedAccounts = stored.accounts.toSorted();
  // Compared as lists: joined, "Alpha, Beta" and "Alpha" + "Beta" would look the same.
  const sameAccounts =
    formAccounts.length === storedAccounts.length &&
    formAccounts.every((name, index) => name === storedAccounts[index]);
  if (!sameAccounts) {
    differences.push({
      field: "account",
      form: formAccounts.join(", "),
      stored: storedAccounts.join(", "),
    });
  }
  return differences;
}

function toSnapshot(stored: z.infer<typeof storedContactSchema>): ContactSnapshot {
  const fields = Object.fromEntries(
    CONTACT_FIELDS.map((field) => [field, stored[field]]),
  ) as Record<ContactField, string>;
  return { fields, accounts: Object.values(stored.accountsNames ?? {}) };
}

function sameName(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

/**
 * Picks the suggestion to click: the one entry with exactly this name, ignoring case. A single
 * entry with another name ("Stratabiz" for "Strata") is not taken: the agent asks instead.
 */
export function chooseSuggestion(name: string, offered: string[]): number {
  const exact = offered.flatMap((entry, index) => (sameName(entry, name) ? [index] : []));
  return exact.length === 1 ? (exact[0] ?? -1) : -1;
}

function hasControlCharacter(value: string, allowLineBreak: boolean): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if ((code < 32 || code === 127) && !(allowLineBreak && character === "\n")) {
      return true;
    }
  }
  return false;
}

/**
 * Why a value cannot be typed into a field, or undefined when it can. Key presses carry control
 * characters as keys: a line break is Enter and a tab moves the focus, so only the two text
 * areas take a line break, and nothing takes another control character.
 */
export function valueProblem(field: ContactField, value: string): string | undefined {
  if (value.length > MAX_VALUE_LENGTH) {
    return `longer than ${MAX_VALUE_LENGTH} characters`;
  }
  const multiline = MULTILINE_FIELDS.has(field);
  if (hasControlCharacter(value, multiline)) {
    return multiline ? "holds a control character" : "holds a line break or a control character";
  }
  return undefined;
}

/** Why a name or search text cannot be typed, or undefined when it can. */
export function textProblem(value: string): string | undefined {
  if (value === "") {
    return "is empty";
  }
  if (value.length > MAX_VALUE_LENGTH) {
    return `is longer than ${MAX_VALUE_LENGTH} characters`;
  }
  return hasControlCharacter(value, false)
    ? "holds a line break or a control character"
    : undefined;
}

/**
 * The pause between key presses: 45 ms a key for short values and faster for longer ones, down
 * to 5 ms a key, so `MAX_VALUE_LENGTH` characters stay within the action timeout.
 */
function typingDelay(value: string): number {
  return Math.min(45, Math.max(5, Math.floor(FIELD_TYPING_MS / Math.max(1, value.length))));
}

/**
 * Settles as `work` does, or fails once `ms` have passed. For reads Playwright runs without a
 * timeout of its own, such as the body of a response it observed.
 */
export async function withDeadline<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} took longer than ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([work, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

export class EspoDriver implements CrmDriver {
  readonly page: Page;
  private readonly config: Config;

  constructor(page: Page, config: Config) {
    this.page = page;
    this.config = config;
  }

  async openContacts(signal: AbortSignal): Promise<ActionResult<{ page: string }>> {
    return this.attempt("open the Contacts list", signal, async () => {
      if (this.hash() !== LIST_HASH) {
        await this.click(this.page.locator(NAVBAR_CONTACTS).first());
      }
      // Also at the list's address: a move that failed half-way can leave the form, or its
      // question, on screen there.
      await this.leaveForm(LIST_HASH, () => this.listShown());
      return { ok: true, page: this.describePage() };
    });
  }

  async startNewContact(signal: AbortSignal): Promise<ActionResult<{ form: ContactSnapshot }>> {
    return this.attempt("start a new contact", signal, async () => {
      if (this.hash() !== LIST_HASH) {
        return fail(`Not on the Contacts list: the browser shows ${this.describePage()}.`);
      }
      await this.click(this.page.locator(CREATE_BUTTON));
      await this.page.waitForURL((url) => url.hash === CREATE_HASH);
      await this.page.locator(FIELD_INPUTS.lastName).waitFor({ state: "visible" });
      return { ok: true, form: await this.snapshot() };
    });
  }

  /**
   * Types each field in turn, replacing what it held. The abort signal is checked between
   * fields only, so an interruption never leaves half a value. A failure while typing can: the
   * result then names that field, keeps the fields typed before it, and reads the form back.
   */
  async fillForm(fields: Record<string, string>, signal: AbortSignal): Promise<FillResult> {
    const wrongPage = this.requireCreateForm();
    if (wrongPage !== undefined) {
      return { ...wrongPage, filled: {}, notFilled: [], form: null };
    }
    const filled: Record<string, string> = {};
    const notFilled: FieldNotFilled[] = [];
    const entries = Object.entries(fields);
    for (const [index, [name, raw]] of entries.entries()) {
      const value = raw.replaceAll("\r\n", "\n");
      const problem = isContactField(name) ? valueProblem(name, value) : undefined;
      if (signal.aborted) {
        notFilled.push({ field: name, reason: "not filled: the user interrupted" });
      } else if (!isContactField(name)) {
        notFilled.push({ field: name, reason: "the form has no such field" });
      } else if (problem !== undefined) {
        notFilled.push({ field: name, reason: `not filled: the value ${problem}` });
      } else {
        try {
          filled[name] = await this.typeInto(this.page.locator(FIELD_INPUTS[name]).first(), value);
        } catch (error) {
          const later = entries.slice(index + 1).map(([field]) => field);
          return this.fillFailed(name, error, later, filled, notFilled);
        }
      }
    }
    try {
      const form = await this.snapshot();
      return { ok: true, filled, notFilled, interrupted: signal.aborted, form };
    } catch (error) {
      return {
        ok: false,
        error: `Could not read the form back: ${firstLine(error)}`,
        filled,
        notFilled,
        form: null,
      };
    }
  }

  /**
   * Links one existing account through the autocomplete, with real key presses (a value set
   * from a script does not open the suggestions). The account linked before is replaced only
   * once the new one is linked: with no match, or several, it stays.
   */
  async selectAccount(name: string, signal: AbortSignal): Promise<ActionResult<AccountOutcome>> {
    return this.attempt("select the account", signal, async () => {
      const wrongPage = this.requireCreateForm();
      if (wrongPage !== undefined) {
        return wrongPage;
      }
      const wanted = clean(name);
      const problem = textProblem(wanted);
      if (problem !== undefined) {
        return fail(`Not an account name: it ${problem}.`);
      }
      const before = await this.linkedAccounts();
      if (before.length === 1 && sameName(before[0] ?? "", wanted)) {
        return { ok: true, linked: before[0] ?? null, offered: [], accounts: before };
      }
      const earlierLinks = await this.linkIds();
      const input = this.page.locator(`${ACCOUNTS_FIELD} input.main-element`);
      await this.point(input);
      await input.click();
      await input.fill("");
      // The autocomplete asks the server on every key press; the answer to the whole name
      // decides. Both are awaited together, so a failed key press leaves no waiter behind.
      const [response] = await Promise.all([
        this.page.waitForResponse((answer) => {
          const url = new URL(answer.url());
          return url.pathname.endsWith("/api/v1/Account") && url.searchParams.get("q") === wanted;
        }),
        input.pressSequentially(wanted, { delay: typingDelay(wanted) }),
      ]);
      const offered = accountListSchema
        .parse(await this.body(response))
        .list.map((item) => clean(item.name));
      const choice = chooseSuggestion(wanted, offered);
      if (choice < 0) {
        // Not Escape: on this form EspoCRM takes it as Cancel and leaves the page.
        await input.fill("");
        await input.blur();
        await this.page.locator(SUGGESTIONS).first().waitFor({ state: "hidden" });
        return { ok: true, linked: null, offered, accounts: await this.linkedAccounts() };
      }
      // Clicked by its exact name, so a list still showing an earlier prefix's entries is safe.
      const exactly = new RegExp(`^\\s*${RegExp.escape(offered[choice] ?? wanted)}\\s*$`, "i");
      await this.click(this.page.locator(SUGGESTIONS).filter({ hasText: exactly }).first());
      await this.linkRemover().nth(earlierLinks.length).waitFor({ state: "attached" });
      for (const id of earlierLinks) {
        await this.removeLink(id);
      }
      const accounts = await this.linkedAccounts();
      return { ok: true, linked: accounts[0] ?? null, offered, accounts };
    });
  }

  async clearAccount(signal: AbortSignal): Promise<ActionResult<{ accounts: string[] }>> {
    return this.attempt("clear the account", signal, async () => {
      const wrongPage = this.requireCreateForm();
      if (wrongPage !== undefined) {
        return wrongPage;
      }
      await this.removeLinkedAccounts();
      return { ok: true, accounts: await this.linkedAccounts() };
    });
  }

  /** Account names through the REST API, with the session's cookies: nothing on screen moves. */
  async listAccounts(): Promise<ActionResult<{ names: string[]; total: number }>> {
    try {
      const query = new URLSearchParams({
        maxSize: String(MAX_ACCOUNTS),
        select: "name",
        orderBy: "name",
        order: "asc",
      });
      const answer = await this.api(`Account?${query.toString()}`, "GET");
      if (answer.status !== 200) {
        return fail(`The CRM answered ${answer.status} to the account list.`);
      }
      const found = accountListSchema.parse(JSON.parse(answer.body));
      const names = found.list.map((item) => item.name).slice(0, MAX_ACCOUNTS);
      return { ok: true, names, total: Math.max(found.total ?? 0, names.length) };
    } catch (error) {
      return fail(`Could not list the accounts: ${firstLine(error)}`);
    }
  }

  async readForm(): Promise<ActionResult<{ form: ContactSnapshot }>> {
    const wrongPage = this.requireCreateForm();
    if (wrongPage !== undefined) {
      return wrongPage;
    }
    try {
      return { ok: true, form: await this.snapshot() };
    } catch (error) {
      return fail(`Could not read the form: ${firstLine(error)}`);
    }
  }

  /**
   * Saves through the form's own button. The signal is checked once more after the cursor has
   * reached the button: an interruption before the click cancels the save, one after it does
   * not. Success is reported only after the stored record was read back and compared. Once the
   * click is under way, a result that is not confirmed is `unknown`, never a plain failure: the
   * contact may be stored, and saving again could create it twice.
   */
  async save(signal: AbortSignal, known: ReadonlySet<string> = new Set()): Promise<SaveOutcome> {
    const wrongPage = this.requireCreateForm();
    if (wrongPage !== undefined) {
      return { ok: false, reason: "error", error: wrongPage.error };
    }
    const button = this.page.locator(SAVE_BUTTON);
    let form: ContactSnapshot;
    try {
      form = await this.snapshot();
      await this.page.evaluate(CLEAR_POPOVERS_SCRIPT);
      await this.point(button);
    } catch (error) {
      return { ok: false, reason: "error", error: `Not saved: ${firstLine(error)}` };
    }
    if (signal.aborted) {
      return { ok: false, reason: "interrupted", error: "Not saved: the user interrupted." };
    }
    try {
      await button.click();
      return await this.afterClick(form, signal, known);
    } catch (error) {
      return {
        ok: false,
        reason: "unknown",
        error:
          `Save was clicked, but what it led to could not be read: ${firstLine(error)}. ` +
          "The contact may be stored: search for it before saving again.",
      };
    }
  }

  async cancel(signal: AbortSignal): Promise<ActionResult<{ page: string }>> {
    return this.attempt("cancel the form", signal, async () => {
      const wrongPage = this.requireCreateForm();
      if (wrongPage !== undefined) {
        return wrongPage;
      }
      await this.click(this.page.locator(CANCEL_BUTTON));
      await this.leaveForm(LIST_HASH, () => this.listShown());
      return { ok: true, page: this.describePage() };
    });
  }

  /** What the click on Save led to; a failure here leaves the save `unknown` (see `save`). */
  private async afterClick(
    form: ContactSnapshot,
    signal: AbortSignal,
    known: ReadonlySet<string>,
  ): Promise<SaveOutcome> {
    let outcome = await this.saveOutcome();
    if (outcome?.kind === "duplicate" && outcome.existing.every(({ id }) => known.has(id))) {
      const pressed = await this.saveAnyway(signal);
      if (pressed === "unusable") {
        const dismissed = await this.dismissDuplicate(outcome.existing);
        return dismissed.reason === "duplicate"
          ? {
              ok: false,
              reason: "error",
              error:
                "Not saved: EspoCRM says a contact like this may already exist, and the button that " +
                "creates it anyway cannot be pressed.",
            }
          : dismissed;
      }
      if (pressed === "pressed") {
        outcome = await this.saveOutcome();
      }
    }
    if (outcome === undefined) {
      return {
        ok: false,
        reason: "unknown",
        error:
          "Save was clicked, but EspoCRM showed no outcome in time: the contact may be stored. " +
          "Search for it before saving again.",
      };
    }
    if (outcome.kind === "saved") {
      return await this.verifySaved(outcome.id, form);
    }
    if (outcome.kind === "duplicate") {
      return await this.dismissDuplicate(outcome.existing);
    }
    return {
      ok: false,
      reason: "validation",
      error: `Not saved. EspoCRM says: "${outcome.message}".`,
      fields: outcome.fields,
    };
  }

  /**
   * Searches the Contacts list by typing into its own filter. The text never becomes part of
   * an address built here; the result comes from the answer EspoCRM gave to its own request.
   */
  async findContacts(
    query: string,
    signal: AbortSignal,
  ): Promise<ActionResult<{ contacts: ContactSummary[]; total: number }>> {
    return this.attempt("search the contacts", signal, async () => {
      if (this.hash() !== LIST_HASH) {
        return fail(`Not on the Contacts list: the browser shows ${this.describePage()}.`);
      }
      const wanted = clean(query);
      const problem = textProblem(wanted);
      if (problem !== undefined) {
        return fail(`Not a search: the text ${problem}.`);
      }
      const filter = this.page.locator('.search-container input[data-name="textFilter"]');
      await this.typeInto(filter, wanted, false);
      const [answer] = await Promise.all([
        this.page.waitForResponse((response) => {
          const url = new URL(response.url());
          return (
            url.pathname.endsWith("/api/v1/Contact") &&
            url.searchParams.get("whereGroup[0][value]") === wanted
          );
        }),
        filter.press("Enter"),
      ]);
      const found = contactListSchema.parse(await this.body(answer));
      const contacts = found.list.slice(0, MAX_CONTACTS).map((item) => ({
        id: item.id,
        name: item.name,
        account: item.accountName,
        email: item.emailAddress,
      }));
      return { ok: true, contacts, total: Math.max(found.total, contacts.length) };
    });
  }

  /** Opens a contact by id. The id is checked first, so it can never carry a path or address. */
  async openRecord(
    id: string,
    signal: AbortSignal,
  ): Promise<ActionResult<{ record: ContactSnapshot }>> {
    if (!isRecordId(id)) {
      return fail("Not a record id: an id is up to 24 letters and digits.");
    }
    return this.attempt("open the record", signal, async () => {
      const record = await this.readStored(id);
      if (record === undefined) {
        return fail("The CRM has no contact with that id.");
      }
      const target = `#Contact/view/${id}`;
      if (this.hash() !== target) {
        const link = this.page.locator(`a[href="${target}"]:visible`).first();
        if ((await link.count()) > 0) {
          await this.click(link);
        } else {
          await this.page.evaluate(setHashScript(target));
        }
      }
      // From a changed form EspoCRM first asks whether to drop the changes. Checked at the
      // record's address too: a move that failed half-way can leave the form there.
      await this.leaveForm(target, () => this.recordShown());
      const title = this.page.locator(RECORD_TITLE);
      await title.waitFor({ state: "visible" });
      await this.point(title);
      return { ok: true, record };
    });
  }

  async highlight(
    target: HighlightTarget,
    signal: AbortSignal,
  ): Promise<ActionResult<{ target: HighlightTarget }>> {
    return this.attempt("highlight", signal, async () => {
      const locator = this.page.locator(this.highlightSelector(target)).first();
      if ((await locator.count()) === 0) {
        return fail(`Nothing to highlight: ${this.describePage()} does not show "${target}".`);
      }
      await locator.scrollIntoViewIfNeeded();
      const box = await locator.boundingBox();
      if (box === null) {
        return fail(`"${target}" is not visible on ${this.describePage()}.`);
      }
      await this.page.evaluate(highlightScript(box, HIGHLIGHT_MS));
      return { ok: true, target };
    });
  }

  /** For the live and agent checks only: removes a record they created from the shared demo. */
  async deleteContact(id: string): Promise<ActionResult<{ deleted: true }>> {
    if (!isRecordId(id)) {
      return fail("Not a record id.");
    }
    try {
      const answer = await this.api(`Contact/${id}`, "DELETE");
      // A record that is already gone, by another user's hand, needs no delete.
      if (answer.status === 404) {
        return { ok: true, deleted: true };
      }
      if (answer.status !== 200) {
        return fail(`The CRM answered ${answer.status} to the delete.`);
      }
      // A deleted record still answers 200, marked as deleted; anything else means it is there.
      return (await this.readStored(id)) === undefined
        ? { ok: true, deleted: true }
        : fail("The record is still there after the delete.");
    } catch (error) {
      return fail(`Could not delete the record: ${firstLine(error)}`);
    }
  }

  /**
   * For the live and agent checks only: the ids of the contacts with exactly this last name,
   * through the REST API. Each row's last name is checked here too, so a filter the CRM ignored
   * can never hand the cleanup somebody else's contact.
   */
  async contactsNamed(lastName: string): Promise<ActionResult<{ ids: string[] }>> {
    try {
      const query = new URLSearchParams({
        select: "id,lastName",
        maxSize: "20",
        "whereGroup[0][type]": "equals",
        "whereGroup[0][attribute]": "lastName",
        "whereGroup[0][value]": lastName,
      });
      const answer = await this.api(`Contact?${query.toString()}`, "GET");
      if (answer.status !== 200) {
        return fail(`The CRM answered ${answer.status} to the search.`);
      }
      const rows = z
        .object({ list: z.array(z.object({ id: z.string(), lastName: text })) })
        .parse(JSON.parse(answer.body)).list;
      return {
        ok: true,
        ids: rows.filter((row) => row.lastName === lastName).map((row) => row.id),
      };
    } catch (error) {
      return fail(`Could not search the contacts: ${firstLine(error)}`);
    }
  }

  describePage(): string {
    const hash = this.hash();
    if (hash === LIST_HASH) {
      return "the Contacts list";
    }
    if (hash === CREATE_HASH) {
      return "the new contact form";
    }
    if (hash.startsWith("#Contact/view/")) {
      return "a contact record";
    }
    return hash === "" ? "the CRM home page" : `the page ${hash.slice(0, 60)}`;
  }

  private hash(): string {
    return new URL(this.page.url()).hash;
  }

  isFormOpen(): boolean {
    return this.hash() === CREATE_HASH;
  }

  private requireCreateForm(): ActionFailure | undefined {
    return this.isFormOpen()
      ? undefined
      : fail(`Not on the new contact form: the browser shows ${this.describePage()}.`);
  }

  /** Runs a one-step action: it is not started after an interruption, and never cut in half. */
  private async attempt<T>(
    what: string,
    signal: AbortSignal,
    action: () => Promise<ActionResult<T>>,
  ): Promise<ActionResult<T>> {
    if (signal.aborted) {
      return fail(`Not executed: the user interrupted before the agent could ${what}.`);
    }
    try {
      return await action();
    } catch (error) {
      return fail(`Could not ${what}: ${firstLine(error)}`);
    }
  }

  /** Moves the visible cursor to the middle of an element and lets it arrive. */
  private async point(locator: Locator): Promise<void> {
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    if (box === null) {
      return;
    }
    await this.page.evaluate(moveCursorScript(box.x + box.width / 2, box.y + box.height / 2));
    await this.page.waitForTimeout(CURSOR_TRAVEL_MS);
  }

  private async click(locator: Locator): Promise<void> {
    await this.point(locator);
    await locator.click();
  }

  /**
   * Replaces a field's value: `pressSequentially` appends, so the field is emptied first.
   * Typing is paced by `typingDelay`. Leaving the field makes EspoCRM take the value into its
   * model.
   */
  private async typeInto(locator: Locator, value: string, leave = true): Promise<string> {
    await this.point(locator);
    await locator.click();
    await locator.fill("");
    if (value !== "") {
      await locator.pressSequentially(value, { delay: typingDelay(value) });
    }
    if (leave) {
      await locator.blur();
    }
    return locator.inputValue();
  }

  private async snapshot(): Promise<ContactSnapshot> {
    const entries = await Promise.all(
      CONTACT_FIELDS.map(
        async (field) =>
          [field, await this.page.locator(FIELD_INPUTS[field]).first().inputValue()] as const,
      ),
    );
    return {
      fields: Object.fromEntries(entries) as Record<ContactField, string>,
      accounts: await this.linkedAccounts(),
    };
  }

  private async linkedAccounts(): Promise<string[]> {
    const names = await this.page
      .locator(`${ACCOUNTS_FIELD} .link-container .link-item-name`)
      .allTextContents();
    return names.map(clean).filter((name) => name !== "");
  }

  private linkRemover(): Locator {
    return this.page.locator(`${ACCOUNTS_FIELD} .link-container a[data-action="clearLink"]`);
  }

  /** The ids of the linked accounts, as their remove buttons carry them. */
  private async linkIds(): Promise<string[]> {
    const remover = this.linkRemover();
    const ids: string[] = [];
    for (let index = 0; index < (await remover.count()); index += 1) {
      ids.push((await remover.nth(index).getAttribute("data-id")) ?? "");
    }
    return ids;
  }

  private async removeLink(id: string): Promise<void> {
    if (!isRecordId(id)) {
      throw new Error("a linked account carries no record id");
    }
    const remove = this.linkRemover().and(this.page.locator(`[data-id="${id}"]`));
    await this.click(remove);
    await remove.waitFor({ state: "detached" });
  }

  private async removeLinkedAccounts(): Promise<void> {
    for (const id of await this.linkIds()) {
      await this.removeLink(id);
    }
  }

  private async fillFailed(
    field: string,
    error: unknown,
    later: string[],
    filled: Record<string, string>,
    notFilled: FieldNotFilled[],
  ): Promise<FillFailure> {
    const skipped = later.map((name) => ({
      field: name,
      reason: "not reached: an earlier field failed",
    }));
    return {
      ok: false,
      error: `Could not fill ${field}: ${firstLine(error)}. It may hold part of the value; the form shows what it holds now.`,
      filled,
      notFilled: [...notFilled, { field, reason: "typing failed" }, ...skipped],
      form: await this.snapshot().catch(() => null),
    };
  }

  /** What Save led to, or undefined when nothing showed within the action timeout. */
  private async saveOutcome(): Promise<z.infer<typeof saveOutcomeSchema> | undefined> {
    try {
      const handle = await this.page.waitForFunction(SAVE_OUTCOME_SCRIPT);
      return saveOutcomeSchema.parse(await handle.jsonValue());
    } catch (error) {
      if (!(error instanceof errors.TimeoutError)) {
        throw error;
      }
      const late: unknown = await this.page.evaluate(SAVE_OUTCOME_SCRIPT);
      return late === false ? undefined : saveOutcomeSchema.parse(late);
    }
  }

  /**
   * Waits until the browser is at `hash` and `arrived` settles. From a changed form EspoCRM
   * moves the address first and then asks whether to leave, so the address alone does not tell;
   * the question is answered with yes, since the caller asked to leave.
   */
  private async leaveForm(hash: string, arrived: () => Promise<void>): Promise<void> {
    const confirm = this.page.locator('.modal-dialog button[data-name="confirm"]');
    const there = (async () => {
      await this.page.waitForURL((url) => url.hash === hash);
      await arrived();
      return false;
    })();
    // Handled here too: when the question comes first, `there` is awaited only after the click.
    there.catch(() => undefined);
    const asked = confirm.waitFor({ state: "visible" }).then(
      () => true,
      () => false,
    );
    // The race only tells whether EspoCRM asked; arriving is awaited either way.
    if (await Promise.race([there, asked])) {
      await this.click(confirm);
    }
    await there;
  }

  private async listShown(): Promise<void> {
    await this.page.locator(CREATE_BUTTON).waitFor({ state: "visible" });
  }

  /** The record view: its title, with no form field left (the form shows a title too). */
  private async recordShown(): Promise<void> {
    await this.page.locator(RECORD_TITLE).waitFor({ state: "visible" });
    await this.page.locator(FIELD_INPUTS.lastName).first().waitFor({ state: "hidden" });
  }

  /** An observed response's JSON, read within the action timeout. */
  private async body(response: Response): Promise<unknown> {
    return withDeadline(response.json(), this.config.actionTimeoutMs, "reading the answer");
  }

  private async verifySaved(id: string, form: ContactSnapshot): Promise<SaveOutcome> {
    let stored: ContactSnapshot | undefined;
    try {
      stored = await this.readStored(id);
    } catch (error) {
      return {
        ok: false,
        reason: "unknown",
        id,
        error: `The browser shows contact ${id} as saved, but reading it back failed: ${firstLine(error)}`,
      };
    }
    if (stored === undefined) {
      return {
        ok: false,
        reason: "unknown",
        id,
        error: `The browser shows contact ${id} as saved, but the CRM does not return it.`,
      };
    }
    return { ok: true, id, stored, differences: compareSnapshots(form, stored) };
  }

  /**
   * Tells the duplicate dialog to create the contact beside the existing ones, unless the user
   * interrupted while the cursor moved to its button, or the button cannot be pressed.
   */
  private async saveAnyway(signal: AbortSignal): Promise<"pressed" | "interrupted" | "unusable"> {
    const create = this.page.locator('.modal-dialog button[data-name="save"]');
    try {
      await this.point(create);
      await create.click({ trial: true });
    } catch {
      return signal.aborted ? "interrupted" : "unusable";
    }
    if (signal.aborted) {
      return "interrupted";
    }
    await create.click();
    await create.waitFor({ state: "hidden" });
    return "pressed";
  }

  /** The dialog stands before the record is created, so failing to close it is no `unknown`. */
  private async dismissDuplicate(existing: ContactSummary[]): Promise<SaveFailure> {
    const dismiss = this.page.locator('.modal-dialog button[data-name="cancel"]');
    try {
      await this.click(dismiss);
      await dismiss.waitFor({ state: "hidden" });
    } catch (error) {
      return {
        ok: false,
        reason: "error",
        error: `Not saved: EspoCRM says a contact like this may already exist, and its dialog did not close: ${firstLine(error)}`,
        existing,
      };
    }
    return {
      ok: false,
      reason: "duplicate",
      error: "Not saved: EspoCRM says a contact like this may already exist.",
      existing,
    };
  }

  /** The stored contact, or undefined when the CRM has none with this id (or it is deleted). */
  private async readStored(id: string): Promise<ContactSnapshot | undefined> {
    const answer = await this.api(`Contact/${id}`, "GET");
    if (answer.status === 404) {
      return undefined;
    }
    if (answer.status !== 200) {
      throw new Error(`the CRM answered ${answer.status} for contact ${id}`);
    }
    const stored = storedContactSchema.parse(JSON.parse(answer.body));
    return stored.deleted === true ? undefined : toSnapshot(stored);
  }

  /**
   * A REST call from inside the page, so it carries the session's cookies. `evaluate` has no
   * timeout of its own, so the request is aborted at the action timeout, body included.
   */
  private async api(path: string, method: "GET" | "DELETE"): Promise<ApiAnswer> {
    const address = new URL(`api/v1/${path}`, this.config.espoUrl).href;
    return this.page.evaluate(
      async ({ url, verb, timeoutMs }) => {
        const response = await fetch(url, {
          method: verb,
          headers: { "X-Requested-With": "XMLHttpRequest" },
          signal: AbortSignal.timeout(timeoutMs),
        });
        return { status: response.status, body: await response.text() };
      },
      { url: address, verb: method, timeoutMs: this.config.actionTimeoutMs },
    );
  }

  private highlightSelector(target: HighlightTarget): string {
    if (target === "saveButton") {
      return SAVE_BUTTON;
    }
    if (target === "recordTitle") {
      return RECORD_TITLE;
    }
    if (target === "account") {
      return '.record .cell[data-name="accounts"]';
    }
    return this.hash() === CREATE_HASH
      ? FIELD_INPUTS[target]
      : `.record .cell[data-name="${FIELD_CELLS[target]}"]`;
  }
}
