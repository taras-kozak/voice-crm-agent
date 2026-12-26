// What the model is told after each action. The first line is written here and says what
// happened; every value read from the CRM follows inside a data block.
import { SAVE_QUESTION } from "../../shared/agent-wording.ts";
import type { FormState } from "../../shared/protocol.ts";
import type {
  AccountOutcome,
  ActionFailure,
  ContactSnapshot,
  ContactSummary,
  FillFailure,
  FillResult,
  SaveOutcome,
} from "../crm/types.ts";
import { crmDataBlock } from "./crm-text.ts";

export interface ToolOutcome {
  text: string;
  isError?: boolean;
  /** Not an error, but a value the action was given is not on the form. */
  isPartial?: boolean;
  /** A short line for the transcript, when the action changed something worth showing. */
  action?: string;
  /** The form on the screen after that action, when the action tells. */
  form?: FormState;
}

/** Goes with the save question, so the model reads it right before the user's answer. */
export const WHAT_ALLOWS_A_SAVE =
  "Save only on a message that agrees or asks for the save; before any try to save, a reproach that it is not saved yet does too, if they had asked for the save. If they only ask whether it is saved, also when they add why not, answer that instead.";

export const NOT_EXECUTED = "Not executed: the user interrupted.";

const FIELD_NAMES: Record<string, string> = {
  firstName: "first name",
  lastName: "last name",
  emailAddress: "email",
  phoneNumber: "phone",
  addressStreet: "street",
  addressCity: "city",
  addressState: "state",
  addressPostalCode: "postal code",
  addressCountry: "country",
  description: "description",
};

function fieldNames(fields: string[]): string {
  return fields.map((field) => FIELD_NAMES[field] ?? field).join(", ");
}

/** The form's filled fields only: empty ones tell the model nothing. */
function filledOf(snapshot: ContactSnapshot): Record<string, unknown> {
  const fields = Object.fromEntries(
    Object.entries(snapshot.fields).filter(([, value]) => value !== ""),
  );
  return { ...fields, accounts: snapshot.accounts };
}

function withData(text: string, values: unknown): string {
  return `${text}\n${crmDataBlock(values)}`;
}

/** A driver action that did not succeed. Its message may quote the page, so it is data. */
export function failed(failure: ActionFailure): ToolOutcome {
  return {
    text: withData("The action did not succeed. The page said:", { message: failure.error }),
    isError: true,
  };
}

/** A fill that stopped on a field: what was typed before it, and the form as it stands. */
export function describeFillFailure(failure: FillFailure): ToolOutcome {
  return {
    text: withData(
      "The action did not succeed, and the form may be partly filled. What the page said, and what the form holds when it could be read:",
      {
        message: failure.error,
        filled: failure.filled,
        notFilled: failure.notFilled,
        form: failure.form === null ? null : filledOf(failure.form),
      },
    ),
    isError: true,
  };
}

export function describeFill(outcome: Extract<FillResult, { ok: true }>): ToolOutcome {
  const filled = Object.keys(outcome.filled);
  const skipped = outcome.notFilled.map((entry) => entry.field);
  const parts = [filled.length > 0 ? `Filled: ${fieldNames(filled)}.` : "Filled nothing."];
  if (skipped.length > 0) {
    parts.push(`Not filled: ${fieldNames(skipped)}.`);
  }
  if (outcome.interrupted) {
    parts.push("The user interrupted, so the fields after the one being typed were skipped.");
  }
  parts.push("The form now holds:");
  return {
    text: withData(parts.join(" "), { form: filledOf(outcome.form), notFilled: outcome.notFilled }),
    action: filled.length > 0 ? `Filled ${fieldNames(filled)}` : undefined,
    form: "open",
    isPartial: skipped.length > 0,
  };
}

export function describeAccount(outcome: AccountOutcome): ToolOutcome {
  if (outcome.linked !== null) {
    return {
      text: withData("Linked one account:", { linked: outcome.linked, accounts: outcome.accounts }),
      action: `Linked the account ${outcome.linked}`,
      form: "open",
    };
  }
  // The driver leaves an account linked before in place, so the result names what is linked now.
  const { offered, accounts } = outcome;
  if (offered.length === 0) {
    return {
      text: withData(
        "No account matches that name, so nothing was changed. Call list_accounts to see the names, or ask the user. Linked now:",
        { accounts },
      ),
      isPartial: true,
    };
  }
  const why =
    offered.length === 1
      ? "No account has exactly that name, so nothing was changed. One is similar: select it by its own name if it is clearly what the user meant, or ask."
      : "Several accounts match, so nothing was changed. Name them to the user and ask which one.";
  return {
    text: withData(`${why} What the autocomplete offered, and what is linked now:`, {
      offered,
      accounts,
    }),
    isPartial: true,
  };
}

export function describeForm(text: string, form: ContactSnapshot): ToolOutcome {
  return { text: withData(text, { form: filledOf(form) }) };
}

export function describeAccountNames(names: string[], total: number): ToolOutcome {
  const shown =
    names.length < total
      ? `The first ${names.length} names, in alphabetical order:`
      : "Their names:";
  return { text: withData(`The CRM has ${total} accounts. ${shown}`, { names }) };
}

export function describeContacts(contacts: ContactSummary[], total: number): ToolOutcome {
  return { text: withData(`Found ${total} contacts. The first ones:`, { contacts }) };
}

const SAVED_AND_TOLD =
  "Saved, and the user was just told that the contact is saved: do not say that again.";
/** EspoCRM goes from the saved form to the new record by itself. */
const RECORD_SHOWN =
  "The save took the browser to the saved record, so it needs no open_record: do not offer to open it. Another contact starts with start_new_contact.";

interface SaveContext {
  /**
   * The server itself told the user, that the contact is saved or that the CRM has a similar one
   * (and then asked its save question).
   */
  told?: boolean;
  /** The result reaches the model as a later note: actions since may have moved the browser on. */
  late?: boolean;
}

/** The page learns of a save from the agent, before the user is told: there is no `action` here. */
export function describeSave(
  outcome: SaveOutcome,
  { told = false, late = false }: SaveContext = {},
): ToolOutcome {
  if (outcome.ok) {
    const differs = outcome.differences.length > 0;
    const note = differs
      ? "Some values were stored differently from the form: tell the user the stored values."
      : "The stored values match the form.";
    const place = late ? note : `${note} ${RECORD_SHOWN}`;
    return {
      text: withData(`${told ? SAVED_AND_TOLD : "Saved."} ${place} The stored record:`, {
        id: outcome.id,
        stored: filledOf(outcome.stored),
        differences: outcome.differences,
      }),
    };
  }
  if (outcome.reason === "interrupted") {
    return { text: "Not saved: the user interrupted." };
  }
  if (outcome.reason === "duplicate") {
    return {
      text: withData(
        told
          ? `Not saved yet: the CRM warns that a similar contact exists. The user was told so and asked "${SAVE_QUESTION}". When they agree, call save_contact with their words: it then creates the contact beside the existing one. When they want the existing one, open it with open_record. ${WHAT_ALLOWS_A_SAVE} The existing contacts:`
          : "Not saved: the CRM warns that a similar contact may already exist. The user may not have heard that. Deal with what they said first; if they still want the contact saved, call save_contact again. The existing contacts:",
        { existing: outcome.existing ?? [] },
      ),
    };
  }
  if (outcome.reason === "unknown") {
    return {
      text: withData(
        "Save was clicked, but the CRM did not confirm it, so the contact may be saved. Do not save again. Tell the user that you could not confirm the save, and offer to look for the contact. The page said:",
        { message: outcome.error, ...(outcome.id === undefined ? {} : { id: outcome.id }) },
      ),
      isError: true,
    };
  }
  const what =
    outcome.reason === "validation" ? "the CRM did not accept the form" : "the save failed";
  return {
    text: withData(`Not saved: ${what}. The page said:`, {
      message: outcome.error,
      fields: outcome.fields ?? [],
    }),
    isError: true,
  };
}
