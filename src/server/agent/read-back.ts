// The sentence the user hears before a save. It is built here from the values the driver read
// from the form, so the user confirms what the form holds and not what the model remembers.
import { CONTACT_FIELDS, type ContactField, type ContactSnapshot } from "../crm/types.ts";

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
 * Asked by the server after every read-back, so a bare "yes" has one question to answer. No part
 * of it is consent for the Save check: the microphone may return the end of it as the user's words.
 */
export const SAVE_QUESTION = "Shall I create this contact?";

export function isEmptyForm(form: ContactSnapshot): boolean {
  return (
    form.accounts.length === 0 && CONTACT_FIELDS.every((field) => spoken(form.fields[field]) === "")
  );
}

/** Empty fields are left out; an empty form is said to be empty. */
export function readBackSentence(form: ContactSnapshot): string {
  const parts = CONTACT_FIELDS.filter((field) => spoken(form.fields[field]) !== "").map((field) =>
    item(SPOKEN_LABELS[field], spoken(form.fields[field])),
  );
  const accounts = form.accounts.map(spoken).filter((name) => name !== "");
  if (accounts.length > 0) {
    parts.push(item("Account", accounts.join(", ")));
  }
  if (parts.length === 0) {
    return "The form is empty so far.";
  }
  return `Here is what the form holds. ${parts.join(" ")}`;
}
