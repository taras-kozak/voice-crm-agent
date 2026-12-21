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

/** Empty fields are left out; an empty form is said to be empty. */
export function readBackSentence(form: ContactSnapshot): string {
  const parts = CONTACT_FIELDS.filter((field) => form.fields[field].trim() !== "").map(
    (field) => `${SPOKEN_LABELS[field]}: ${form.fields[field].trim()}.`,
  );
  if (form.accounts.length > 0) {
    parts.push(`Account: ${form.accounts.join(", ")}.`);
  }
  if (parts.length === 0) {
    return "The form is empty so far.";
  }
  return `Here is what the form holds. ${parts.join(" ")}`;
}
