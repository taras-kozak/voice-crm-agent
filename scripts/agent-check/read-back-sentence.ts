// How a script knows that the agent is reading the form back. The protocol does not mark it, but
// the server writes that sentence itself, not the model (`src/server/agent/read-back.ts`), so the
// script builds it again from the form in its CRM and compares the two word for word.
import { changesSentence, readBackSentence } from "../../src/server/agent/read-back.ts";
import { CONTACT_FIELDS, type ContactSnapshot } from "../../src/server/crm/types.ts";

const OPENINGS = ["Here is what the form holds.", "Here is what changed."];
/** Each field and the account: any of them can be among the changes. */
const VALUES = CONTACT_FIELDS.length + 1;

/** A sentence that starts as a reading does; the model's own words can, too. */
export function opensAsReadBack(sentence: string): boolean {
  return OPENINGS.some((opening) => sentence.startsWith(opening));
}

/** The form as it was before the values named by `changed`, a bit per value, took their new ones. */
function formBefore(form: ContactSnapshot, changed: number): ContactSnapshot {
  const fields = { ...form.fields };
  for (const [index, field] of CONTACT_FIELDS.entries()) {
    if ((changed & (1 << index)) !== 0) {
      fields[field] = `${fields[field]}~`;
    }
  }
  const accounts =
    (changed & (1 << CONTACT_FIELDS.length)) === 0 ? form.accounts : [...form.accounts, "~"];
  return { fields, accounts };
}

/**
 * Whether the server built this sentence from this form. A script does not know which form the
 * caller heard last, so a reading of the changes is tried against every set of changed values.
 */
export function isReadBack(sentence: string, form: ContactSnapshot): boolean {
  if (!opensAsReadBack(sentence)) {
    return false;
  }
  if (sentence === readBackSentence(form)) {
    return true;
  }
  return Array.from({ length: (1 << VALUES) - 1 }, (_, index) => index + 1).some(
    (changed) => sentence === changesSentence(form, formBefore(form, changed)),
  );
}

/** How much of a reading the caller heard before they cut it off. */
export type Heard = "nothing" | "part";

/** A part is the opening and the first value: enough for the server to count the form as seen. */
export function heardOf(reading: string, heard: Heard): string {
  if (heard === "nothing") {
    return "";
  }
  return `${reading.split(". ").slice(0, 2).join(". ").replace(/\.$/u, "")}.`;
}
