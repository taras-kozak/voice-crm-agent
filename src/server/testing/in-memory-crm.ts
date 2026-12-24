// An in-memory CRM with the driver's interface: the fake that stands at the edge of the process
// in the tests. It keeps a form and a list of saved contacts, and behaves like the real driver
// where the agent can tell the difference: pages, replaced values, the autocomplete's one /
// none / several answers, the duplicate warning, and the abort signal between fields.
import { setTimeout as sleep } from "node:timers/promises";

import {
  CONTACT_FIELDS,
  isContactField,
  type AccountOutcome,
  type ActionResult,
  type ContactField,
  type ContactSnapshot,
  type ContactSummary,
  type CrmDriver,
  type FieldNotFilled,
  type FillResult,
  type HighlightTarget,
  type SaveOutcome,
} from "../crm/types.ts";

type Page = "home" | "list" | "create" | "record";

interface SavedContact {
  id: string;
  contact: ContactSnapshot;
}

function emptyForm(): ContactSnapshot {
  const fields = Object.fromEntries(CONTACT_FIELDS.map((field) => [field, ""])) as Record<
    ContactField,
    string
  >;
  return { fields, accounts: [] };
}

function copy(snapshot: ContactSnapshot): ContactSnapshot {
  return { fields: { ...snapshot.fields }, accounts: [...snapshot.accounts] };
}

export class InMemoryCrm implements CrmDriver {
  page: Page = "home";
  form: ContactSnapshot = emptyForm();
  /** The accounts the CRM knows. Tests may replace the list. */
  accounts = ["Stratabiz", "Janeville", "Irving's Sport Goods", "Irving's Sport Goods Branch"];
  readonly saved: SavedContact[] = [];
  /** The names of the actions that ran, in order. */
  readonly actions: string[] = [];
  /** How long typing one field takes, and how long any other action takes, in milliseconds. */
  fieldMs = 0;
  actionMs = 0;
  /** How long reading the form takes, in milliseconds. */
  readMs = 0;
  /** Lets a test make fill_form break after it typed its fields, by a failure or a throw. */
  fillBreaks: "fails" | "throws" | undefined = undefined;
  /** How long the CRM takes to store a record after the Save click, in milliseconds. */
  storeMs = 0;
  /** The CRM stores the record only once this settles. */
  storeHeld: Promise<void> | undefined = undefined;
  /** Save was clicked: an interruption from here on no longer stops it. */
  saveClicked = false;
  /** Lets a test make the save stall after the click, so that nothing confirms it. */
  storeFails = false;
  /** Lets a test make the save throw after the click. */
  storeThrows = false;
  /** Lets a test make the CRM store a value differently from the form, as EspoCRM may. */
  storeAs: (form: ContactSnapshot) => ContactSnapshot = copy;

  async openContacts(signal: AbortSignal): Promise<ActionResult<{ page: string }>> {
    return this.step("openContacts", signal, () => {
      this.page = "list";
      return { ok: true, page: "the Contacts list" };
    });
  }

  async startNewContact(signal: AbortSignal): Promise<ActionResult<{ form: ContactSnapshot }>> {
    return this.step<{ form: ContactSnapshot }>("startNewContact", signal, () => {
      if (this.page !== "list") {
        return { ok: false, error: `Not on the Contacts list: the browser shows ${this.page}.` };
      }
      this.page = "create";
      this.form = emptyForm();
      return { ok: true, form: copy(this.form) };
    });
  }

  async fillForm(fields: Record<string, string>, signal: AbortSignal): Promise<FillResult> {
    this.actions.push("fillForm");
    const filled: Record<string, string> = {};
    const notFilled: FieldNotFilled[] = [];
    if (this.page !== "create") {
      const error = `Not on the new contact form: the browser shows ${this.page}.`;
      return { ok: false, error, filled, notFilled, form: null };
    }
    for (const [name, value] of Object.entries(fields)) {
      if (signal.aborted) {
        notFilled.push({ field: name, reason: "not filled: the user interrupted" });
      } else if (isContactField(name)) {
        await sleep(this.fieldMs);
        this.form.fields[name] = value;
        filled[name] = value;
      } else {
        notFilled.push({ field: name, reason: "the form has no such field" });
      }
    }
    if (this.fillBreaks === "throws") {
      throw new Error("The page stopped answering.");
    }
    if (this.fillBreaks === "fails") {
      const error = "The page stopped answering.";
      return { ok: false, error, filled, notFilled, form: copy(this.form) };
    }
    return { ok: true, filled, notFilled, interrupted: signal.aborted, form: copy(this.form) };
  }

  async selectAccount(name: string, signal: AbortSignal): Promise<ActionResult<AccountOutcome>> {
    return this.step<AccountOutcome>("selectAccount", signal, () => {
      if (this.page !== "create") {
        return { ok: false, error: `Not on the new contact form: the browser shows ${this.page}.` };
      }
      const wanted = name.trim().toLowerCase();
      const offered = this.accounts.filter((account) => account.toLowerCase().includes(wanted));
      const exact = offered.filter((account) => account.toLowerCase() === wanted);
      // Only the exact name is linked; without one, the account linked before stays.
      const chosen = exact.length === 1 ? exact[0] : undefined;
      if (chosen !== undefined) {
        this.form.accounts = [chosen];
      }
      return { ok: true, linked: chosen ?? null, offered, accounts: [...this.form.accounts] };
    });
  }

  async clearAccount(signal: AbortSignal): Promise<ActionResult<{ accounts: string[] }>> {
    return this.step("clearAccount", signal, () => {
      this.form.accounts = [];
      return { ok: true, accounts: [] };
    });
  }

  async listAccounts(): Promise<ActionResult<{ names: string[]; total: number }>> {
    this.actions.push("listAccounts");
    return { ok: true, names: [...this.accounts], total: this.accounts.length };
  }

  async readForm(): Promise<ActionResult<{ form: ContactSnapshot }>> {
    this.actions.push("readForm");
    await sleep(this.readMs);
    if (this.page !== "create") {
      return { ok: false, error: `Not on the new contact form: the browser shows ${this.page}.` };
    }
    return { ok: true, form: copy(this.form) };
  }

  isFormOpen(): boolean {
    return this.page === "create";
  }

  /** Like the real driver: the signal is checked after the cursor reached the button. */
  async save(signal: AbortSignal, known: ReadonlySet<string> = new Set()): Promise<SaveOutcome> {
    this.actions.push("save");
    if (this.page !== "create") {
      return { ok: false, reason: "error", error: `Not on the new contact form (${this.page}).` };
    }
    await sleep(this.actionMs);
    if (signal.aborted) {
      return { ok: false, reason: "interrupted", error: "Not saved: the user interrupted." };
    }
    // Clicked: from here on the save goes through, whatever the signal says.
    this.saveClicked = true;
    await sleep(this.storeMs);
    await this.storeHeld;
    if (this.storeThrows) {
      throw new Error("The browser went away.");
    }
    if (this.storeFails) {
      return { ok: false, reason: "unknown", error: "The save did not finish: timed out." };
    }
    if (this.form.fields.lastName === "") {
      return { ok: false, reason: "validation", error: "Last Name is required", fields: ["name"] };
    }
    const existing = this.matching(`${this.form.fields.firstName} ${this.form.fields.lastName}`);
    if (existing.some(({ id }) => !known.has(id))) {
      return { ok: false, reason: "duplicate", error: "A contact like this may exist.", existing };
    }
    const id = `c${String(this.saved.length + 1).padStart(16, "0")}`;
    const stored = this.storeAs(this.form);
    this.saved.push({ id, contact: stored });
    this.page = "record";
    const differences = CONTACT_FIELDS.filter(
      (field) => stored.fields[field] !== this.form.fields[field],
    ).map((field) => ({ field, form: this.form.fields[field], stored: stored.fields[field] }));
    return { ok: true, id, stored: copy(stored), differences };
  }

  async cancel(signal: AbortSignal): Promise<ActionResult<{ page: string }>> {
    return this.step("cancel", signal, () => {
      this.page = "list";
      this.form = emptyForm();
      return { ok: true, page: "the Contacts list" };
    });
  }

  async findContacts(
    query: string,
    signal: AbortSignal,
  ): Promise<ActionResult<{ contacts: ContactSummary[]; total: number }>> {
    return this.step("findContacts", signal, () => {
      const contacts = this.matching(query);
      return { ok: true, contacts, total: contacts.length };
    });
  }

  async openRecord(
    id: string,
    signal: AbortSignal,
  ): Promise<ActionResult<{ record: ContactSnapshot }>> {
    return this.step<{ record: ContactSnapshot }>("openRecord", signal, () => {
      const found = this.saved.find((entry) => entry.id === id);
      if (found === undefined) {
        return { ok: false, error: "The CRM has no contact with that id." };
      }
      this.page = "record";
      return { ok: true, record: copy(found.contact) };
    });
  }

  async highlight(
    target: HighlightTarget,
    signal: AbortSignal,
  ): Promise<ActionResult<{ target: HighlightTarget }>> {
    return this.step("highlight", signal, () => ({ ok: true, target }));
  }

  private matching(query: string): ContactSummary[] {
    const wanted = query.trim().toLowerCase();
    return this.saved
      .map(({ id, contact }) => ({
        id,
        name: `${contact.fields.firstName} ${contact.fields.lastName}`.trim(),
        account: contact.accounts.join(", "),
        email: contact.fields.emailAddress,
      }))
      .filter((summary) => summary.name.toLowerCase().includes(wanted));
  }

  /** A one-step action: not started after an interruption, finished once started. */
  private async step<T>(
    name: string,
    signal: AbortSignal,
    action: () => ActionResult<T>,
  ): Promise<ActionResult<T>> {
    if (signal.aborted) {
      return { ok: false, error: "Not executed: the user interrupted." };
    }
    this.actions.push(name);
    await sleep(this.actionMs);
    return action();
  }
}
