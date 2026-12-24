// What the agent can do in the CRM, and what each action reports back. Every result is what the
// driver observed on the page or read from the CRM after acting, never what it meant to do.

export const CONTACT_FIELDS = [
  "firstName",
  "lastName",
  "emailAddress",
  "phoneNumber",
  "addressStreet",
  "addressCity",
  "addressState",
  "addressPostalCode",
  "addressCountry",
  "description",
] as const;

export type ContactField = (typeof CONTACT_FIELDS)[number];

export function isContactField(name: string): name is ContactField {
  return (CONTACT_FIELDS as readonly string[]).includes(name);
}

/**
 * The longest value the driver types into a field. At 5 ms a key at the fastest, a value this
 * long stays well inside the action timeout.
 */
export const MAX_VALUE_LENGTH = 500;

/** An EspoCRM record id: letters and digits only. */
export const RECORD_ID = /^[A-Za-z0-9]{1,24}$/;

export const HIGHLIGHT_TARGETS = [
  ...CONTACT_FIELDS,
  "account",
  "saveButton",
  "recordTitle",
] as const;

export type HighlightTarget = (typeof HIGHLIGHT_TARGETS)[number];

/** The create form, or a stored contact, in the same shape so the two can be compared. */
export interface ContactSnapshot {
  fields: Record<ContactField, string>;
  accounts: string[];
}

export interface ActionFailure {
  ok: false;
  error: string;
}

export type ActionResult<T> = ({ ok: true } & T) | ActionFailure;

export interface FieldNotFilled {
  field: string;
  reason: string;
}

interface FillOutcome {
  /** Field name to the value its input holds after typing, read from the page. */
  filled: Record<string, string>;
  notFilled: FieldNotFilled[];
  interrupted: boolean;
  form: ContactSnapshot;
}

/**
 * A fill that stopped on a field it could not type. That field may hold part of its value, so
 * the form is read back as it stands (null when even that failed).
 */
export interface FillFailure extends ActionFailure {
  filled: Record<string, string>;
  notFilled: FieldNotFilled[];
  form: ContactSnapshot | null;
}

export type FillResult = ({ ok: true } & FillOutcome) | FillFailure;

export interface AccountOutcome {
  /** The account linked by this call, or null when nothing was chosen. */
  linked: string | null;
  /** What the autocomplete offered for the typed name. */
  offered: string[];
  /** Every account linked to the form afterwards. */
  accounts: string[];
}

export interface FieldDifference {
  field: string;
  form: string;
  stored: string;
}

export interface ContactSummary {
  id: string;
  name: string;
  account: string;
  email: string;
}

interface SaveSuccess {
  ok: true;
  id: string;
  stored: ContactSnapshot;
  differences: FieldDifference[];
}

export interface SaveFailure {
  ok: false;
  /** `unknown`: Save was clicked, but whether the contact is stored could not be told. */
  reason: "interrupted" | "validation" | "duplicate" | "error" | "unknown";
  error: string;
  /** Unknown: the id of the record EspoCRM showed, when it showed one. */
  id?: string;
  /** Validation: the form cells EspoCRM marked. */
  fields?: string[];
  /** Duplicate: the existing contacts the dialog named. */
  existing?: ContactSummary[];
}

export type SaveOutcome = SaveSuccess | SaveFailure;

export interface CrmDriver {
  openContacts(signal: AbortSignal): Promise<ActionResult<{ page: string }>>;
  startNewContact(signal: AbortSignal): Promise<ActionResult<{ form: ContactSnapshot }>>;
  fillForm(fields: Record<string, string>, signal: AbortSignal): Promise<FillResult>;
  selectAccount(name: string, signal: AbortSignal): Promise<ActionResult<AccountOutcome>>;
  clearAccount(signal: AbortSignal): Promise<ActionResult<{ accounts: string[] }>>;
  /** At most 50 names; `total` says how many accounts the CRM has. */
  listAccounts(): Promise<ActionResult<{ names: string[]; total: number }>>;
  readForm(): Promise<ActionResult<{ form: ContactSnapshot }>>;
  /** Whether the browser is at the new contact form, also while its fields still load. */
  isFormOpen(): boolean;
  /**
   * A warning about similar contacts stops the save, unless the user already knows of each: `known`
   * holds their ids.
   */
  save(signal: AbortSignal, known?: ReadonlySet<string>): Promise<SaveOutcome>;
  cancel(signal: AbortSignal): Promise<ActionResult<{ page: string }>>;
  findContacts(
    query: string,
    signal: AbortSignal,
  ): Promise<ActionResult<{ contacts: ContactSummary[]; total: number }>>;
  openRecord(id: string, signal: AbortSignal): Promise<ActionResult<{ record: ContactSnapshot }>>;
  highlight(
    target: HighlightTarget,
    signal: AbortSignal,
  ): Promise<ActionResult<{ target: HighlightTarget }>>;
}
