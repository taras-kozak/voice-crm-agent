// The sentence the user hears before a save. It is built here from the values the driver read
// from the form, so the user confirms what the form holds and not what the model remembers.
import {
  CONTACT_FIELDS,
  type ContactField,
  type ContactSnapshot,
  type ContactSummary,
} from "../crm/types.ts";
import { cutText } from "./crm-text.ts";

const SPOKEN_LABELS: Record<ContactField, string> = {
  firstName: "First name",
  lastName: "Last name",
  emailAddress: "Email",
  phoneNumber: "Phone",
  addressStreet: "Street",
  addressCity: "City",
  addressState: "State",
  addressPostalCode: "Postal code",
  addressCountry: "Country",
  description: "Description",
};

/** A value on one line, as it stands in the form otherwise. */
function spoken(value: string): string {
  return value.trim().replaceAll(/\s+/gu, " ");
}

/** One spoken item. A value that closes a sentence itself gets no second full stop. */
function item(label: string, value: string): string {
  return `${label}: ${value}${/[.!?…]$/u.test(value) ? "" : "."}`;
}

/**
 * Asked by the server after every read-back, so a bare "yes" has one question to answer. The
 * microphone may return the end of it as the user's words, and the Save check knows it by its text.
 */
export const SAVE_QUESTION = "Shall I create this contact?";

/** The `action` that tells the page the contact is stored: a permission to save is used up then. */
export const SAVED_ACTION = "Saved the contact";
export const OPENED_FORM_ACTION = "Opened a new contact form";
export const CLOSED_FORM_ACTION = "Closed the form without saving";
export const FILLED_ACTION = "Filled";

/** Whether the page shows a form that can be saved after this `action`. Most change nothing. */
export function isFormOpenAfter(action: string, isOpen: boolean): boolean {
  if (action === SAVED_ACTION || action === CLOSED_FORM_ACTION) {
    return false;
  }
  return isOpen || action === OPENED_FORM_ACTION || action.startsWith(`${FILLED_ACTION} `);
}

export function isEmptyForm(form: ContactSnapshot): boolean {
  return (
    form.accounts.length === 0 && CONTACT_FIELDS.every((field) => spoken(form.fields[field]) === "")
  );
}

/** Every value the form can hold with its label, in the order they are read; "" for an empty one. */
function valuesOf(form: ContactSnapshot): { label: string; value: string }[] {
  const accounts = form.accounts.map(spoken).filter((name) => name !== "");
  return [
    ...CONTACT_FIELDS.map((field) => ({
      label: SPOKEN_LABELS[field],
      value: spoken(form.fields[field]),
    })),
    { label: "Account", value: accounts.join(", ") },
  ];
}

/**
 * Only what differs from the form the user has already heard. Undefined when nothing does, or when
 * the whole form is no longer to say.
 */
export function changesSentence(form: ContactSnapshot, heard: ContactSnapshot): string | undefined {
  const before = valuesOf(heard);
  const now = valuesOf(form);
  const changed = now.filter(({ value }, index) => value !== before[index]?.value);
  if (changed.length === 0 || changed.length >= now.filter(({ value }) => value !== "").length) {
    return undefined;
  }
  const parts = changed.map(({ label, value }) => item(label, value === "" ? "now empty" : value));
  return `Here is what changed. ${parts.join(" ")}`;
}

/** The longest name or address of another contact that is said aloud: strangers write them. */
const MAX_SPOKEN_LENGTH = 60;

/** What the CRM warns about before a save; the save question follows it. */
export function similarSentence(existing: readonly ContactSummary[]): string {
  const [first, ...others] = existing;
  const name = cutText(spoken(first?.name ?? ""), MAX_SPOKEN_LENGTH);
  const email = cutText(spoken(first?.email ?? ""), MAX_SPOKEN_LENGTH);
  const named = name === "" ? "a similar contact" : `a contact named ${name}`;
  const more = others.length === 0 ? "" : `, and ${others.length} more like it`;
  return `The CRM already has ${named}${email === "" ? "" : ` with the email ${email}`}${more}.`;
}

export function contactName({ fields }: ContactSnapshot): string {
  return spoken(`${fields.firstName} ${fields.lastName}`);
}

/** Said as soon as the CRM stored the contact, without waiting for the model. */
export function savedRecordSentence(stored: ContactSnapshot): string {
  const name = contactName(stored);
  return `${name === "" ? "The contact" : name} is saved.`;
}

/** Empty fields are left out; an empty form is said to be empty. */
export function readBackSentence(form: ContactSnapshot): string {
  const parts = valuesOf(form)
    .filter(({ value }) => value !== "")
    .map(({ label, value }) => item(label, value));
  if (parts.length === 0) {
    return "The form is empty so far.";
  }
  return `Here is what the form holds. ${parts.join(" ")}`;
}
