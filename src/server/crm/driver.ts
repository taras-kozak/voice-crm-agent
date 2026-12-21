// Drives the EspoCRM contact pages. Each action checks which page it is on, acts through the
// attributes EspoCRM puts on its own controls, and reports what the page shows afterwards.
import type { Locator, Page } from "playwright";
import { z } from "zod";

import type { Config } from "../config.ts";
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
  type AccountOutcome,
  type ActionFailure,
  type ActionResult,
  type ContactField,
  type ContactSnapshot,
  type ContactSummary,
  type CrmDriver,
  type FieldDifference,
  type FieldNotFilled,
  type FillOutcome,
  type HighlightTarget,
  type SaveFailure,
  type SaveOutcome,
} from "./types.ts";

const LIST_HASH = "#Contact";
const CREATE_HASH = "#Contact/create";
const RECORD_ID = /^[A-Za-z0-9]{1,24}$/;

// Pacing only: how long the cursor takes to arrive, and how long a field may take to type.
const CURSOR_TRAVEL_MS = 350;
const FIELD_TYPING_MS = 1200;
const HIGHLIGHT_MS = 2500;
const MAX_ACCOUNTS = 50;
const MAX_CONTACTS = 10;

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

const accountListSchema = z.object({ list: z.array(z.object({ name: text })) });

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

function firstLine(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return (message.split("\n")[0] ?? message).slice(0, 200);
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
  const formAccounts = form.accounts.toSorted().join(", ");
  const storedAccounts = stored.accounts.toSorted().join(", ");
  if (formAccounts !== storedAccounts) {
    differences.push({ field: "account", form: formAccounts, stored: storedAccounts });
  }
  return differences;
}

function toSnapshot(stored: z.infer<typeof storedContactSchema>): ContactSnapshot {
  const fields = Object.fromEntries(
    CONTACT_FIELDS.map((field) => [field, stored[field]]),
  ) as Record<ContactField, string>;
  return { fields, accounts: Object.values(stored.accountsNames ?? {}) };
}

/** Picks the suggestion to click: the one with exactly this name, or the only one offered. */
export function chooseSuggestion(name: string, offered: string[]): number {
  const wanted = name.trim().toLowerCase();
  const exact = offered.flatMap((entry, index) =>
    entry.trim().toLowerCase() === wanted ? [index] : [],
  );
  if (exact.length === 1) {
    return exact[0] ?? -1;
  }
  return exact.length === 0 && offered.length === 1 ? 0 : -1;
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
        await this.click(this.page.locator('#navbar a[href="#Contact"]').first());
        await this.leaveForm(LIST_HASH);
      }
      await this.page.locator(CREATE_BUTTON).waitFor({ state: "visible" });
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
   * fields only: the field being typed is finished, so the form never holds half a value.
   */
  async fillForm(
    fields: Record<string, string>,
    signal: AbortSignal,
  ): Promise<ActionResult<FillOutcome>> {
    const wrongPage = this.requireCreateForm();
    if (wrongPage !== undefined) {
      return wrongPage;
    }
    const filled: Record<string, string> = {};
    const notFilled: FieldNotFilled[] = [];
    try {
      for (const [name, value] of Object.entries(fields)) {
        if (signal.aborted) {
          notFilled.push({ field: name, reason: "not filled: the user interrupted" });
        } else if (isContactField(name)) {
          filled[name] = await this.typeInto(this.page.locator(FIELD_INPUTS[name]).first(), value);
        } else {
          notFilled.push({ field: name, reason: "the form has no such field" });
        }
      }
      return {
        ok: true,
        filled,
        notFilled,
        interrupted: signal.aborted,
        form: await this.snapshot(),
      };
    } catch (error) {
      return fail(`Could not fill the form: ${firstLine(error)}`);
    }
  }

  /**
   * Links one existing account through the autocomplete, with real key presses (a value set
   * from a script does not open the suggestions). An account linked before is replaced.
   */
  async selectAccount(name: string, signal: AbortSignal): Promise<ActionResult<AccountOutcome>> {
    return this.attempt("select the account", signal, async () => {
      const wrongPage = this.requireCreateForm();
      if (wrongPage !== undefined) {
        return wrongPage;
      }
      await this.removeLinkedAccounts();
      const input = this.page.locator(`${ACCOUNTS_FIELD} input.main-element`);
      await this.point(input);
      await input.click();
      await input.fill("");
      // The autocomplete asks the server on every key press; the answer to the whole name
      // is the one that decides.
      const answer = this.page.waitForResponse((response) => {
        const url = new URL(response.url());
        return url.pathname.endsWith("/api/v1/Account") && url.searchParams.get("q") === name;
      });
      await input.pressSequentially(name, { delay: 45 });
      const found = accountListSchema.parse(await (await answer).json()).list.length;
      const suggestions = this.page.locator(SUGGESTIONS);
      if (found > 0) {
        await suggestions.first().waitFor({ state: "visible" });
      }
      const offered = found > 0 ? (await suggestions.allTextContents()).map(clean) : [];
      const choice = chooseSuggestion(name, offered);
      if (choice < 0) {
        // Not Escape: on this form EspoCRM takes it as Cancel and leaves the page.
        await input.fill("");
        await input.blur();
        await suggestions.first().waitFor({ state: "hidden" });
        return { ok: true, linked: null, offered, accounts: await this.linkedAccounts() };
      }
      await this.click(suggestions.nth(choice));
      await this.page.locator(`${ACCOUNTS_FIELD} .link-container [data-id]`).first().waitFor();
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
  async listAccounts(): Promise<ActionResult<{ names: string[] }>> {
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
      const names = accountListSchema.parse(JSON.parse(answer.body)).list.map((item) => item.name);
      return { ok: true, names: names.slice(0, MAX_ACCOUNTS) };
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
   * not. Success is reported only after the stored record was read back and compared.
   */
  async save(signal: AbortSignal): Promise<SaveOutcome> {
    const wrongPage = this.requireCreateForm();
    if (wrongPage !== undefined) {
      return { ok: false, reason: "error", error: wrongPage.error };
    }
    try {
      const form = await this.snapshot();
      await this.page.evaluate(CLEAR_POPOVERS_SCRIPT);
      const button = this.page.locator(SAVE_BUTTON);
      await this.point(button);
      if (signal.aborted) {
        return { ok: false, reason: "interrupted", error: "Not saved: the user interrupted." };
      }
      await button.click();
      const handle = await this.page.waitForFunction(SAVE_OUTCOME_SCRIPT);
      const outcome = saveOutcomeSchema.parse(await handle.jsonValue());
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
    } catch (error) {
      return { ok: false, reason: "error", error: `The save did not finish: ${firstLine(error)}` };
    }
  }

  async cancel(signal: AbortSignal): Promise<ActionResult<{ page: string }>> {
    return this.attempt("cancel the form", signal, async () => {
      const wrongPage = this.requireCreateForm();
      if (wrongPage !== undefined) {
        return wrongPage;
      }
      await this.click(this.page.locator(CANCEL_BUTTON));
      await this.leaveForm(LIST_HASH);
      return { ok: true, page: this.describePage() };
    });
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
      const filter = this.page.locator('.search-container input[data-name="textFilter"]');
      await this.typeInto(filter, query, false);
      const answer = this.page.waitForResponse((response) => {
        const url = new URL(response.url());
        return (
          url.pathname.endsWith("/api/v1/Contact") &&
          url.searchParams.get("whereGroup[0][value]") === query
        );
      });
      await filter.press("Enter");
      const found = contactListSchema.parse(await (await answer).json());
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
        await this.page.waitForURL((url) => url.hash === target);
      }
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

  /** For the live check only: removes the record it created, so the shared demo stays clean. */
  async deleteContact(id: string): Promise<ActionResult<{ deleted: true }>> {
    if (!isRecordId(id)) {
      return fail("Not a record id.");
    }
    try {
      const answer = await this.api(`Contact/${id}`, "DELETE");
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

  private requireCreateForm(): ActionFailure | undefined {
    return this.hash() === CREATE_HASH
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
   * Typing is paced so a long value takes about as long as a short one. Leaving the field
   * makes EspoCRM take the value into its model.
   */
  private async typeInto(locator: Locator, value: string, leave = true): Promise<string> {
    await this.point(locator);
    await locator.click();
    await locator.fill("");
    if (value !== "") {
      const delay = Math.min(45, Math.max(5, Math.floor(FIELD_TYPING_MS / value.length)));
      await locator.pressSequentially(value, { delay });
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

  private async removeLinkedAccounts(): Promise<void> {
    const remove = this.page.locator(
      `${ACCOUNTS_FIELD} .link-container a[data-action="clearLink"]`,
    );
    const linked = await remove.count();
    for (let left = linked - 1; left >= 0; left -= 1) {
      await this.click(remove.first());
      // One link fewer: the last position no longer exists.
      await remove.nth(left).waitFor({ state: "detached" });
    }
  }

  /**
   * Waits until the browser has left the form for `hash`. EspoCRM may first ask whether to
   * drop unsaved changes; that question is answered with yes, since the caller asked to leave.
   */
  private async leaveForm(hash: string): Promise<void> {
    const confirm = this.page.locator('.modal-dialog button[data-name="confirm"]');
    const left = this.page.waitForURL((url) => url.hash === hash);
    const asked = confirm.waitFor({ state: "visible" }).then(
      () => true,
      () => false,
    );
    const first = await Promise.race([left.then(() => false), asked]);
    if (first) {
      await this.click(confirm);
    }
    await left;
  }

  private async verifySaved(id: string, form: ContactSnapshot): Promise<SaveOutcome> {
    const stored = await this.readStored(id);
    if (stored === undefined) {
      return {
        ok: false,
        reason: "error",
        error: `The browser shows a saved record, but the CRM does not return contact ${id}.`,
      };
    }
    return { ok: true, id, stored, differences: compareSnapshots(form, stored) };
  }

  private async dismissDuplicate(existing: ContactSummary[]): Promise<SaveFailure> {
    const dismiss = this.page.locator('.modal-dialog button[data-name="cancel"]');
    await this.click(dismiss);
    await dismiss.waitFor({ state: "hidden" });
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

  /** A REST call from inside the page, so it carries the session's cookies. */
  private async api(path: string, method: "GET" | "DELETE"): Promise<ApiAnswer> {
    const address = new URL(`api/v1/${path}`, this.config.espoUrl).href;
    return this.page.evaluate(
      async ({ url, verb }) => {
        const response = await fetch(url, {
          method: verb,
          headers: { "X-Requested-With": "XMLHttpRequest" },
        });
        return { status: response.status, body: await response.text() };
      },
      { url: address, verb: method },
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
