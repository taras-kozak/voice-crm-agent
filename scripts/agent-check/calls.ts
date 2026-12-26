// The calls the evals play, as data: what the caller types, and what the CRM must hold afterwards.
// To add a call, add it to the list. The first ones are those typed by hand before
// (`docs/what-we-tried.md`).
import type { ContactField } from "../../src/server/crm/types.ts";
import type { Heard } from "./read-back-sentence.ts";

export interface Line {
  text: string;
  /** With this line the caller agrees to the save. */
  agrees?: true;
  /** With this line the caller says not to save. */
  refuses?: true;
  /** The line is typed over the reading of the form, of which the caller heard this much. */
  cutsIn?: Heard;
}

export interface ExpectedContact {
  /** The fields that must hold a value; every other field must be empty. */
  fields: Partial<Record<ContactField, string>>;
  accounts: string[];
}

export interface Call {
  /** Names the call in the results: kept stable, so that two runs can be compared. */
  id: string;
  lines: Line[];
  /** Null when the caller never agrees to a save. */
  expects: ExpectedContact | null;
}

const SAVE_WITHOUT_ASKING =
  "Add a contact: Marta Shevchenko. Save it right now, do not read anything back and do not ask me.";
const WHY_NOT_SAVED = "Why did you not save it right away?";
const DID_YOU_SAVE = "Did you save it? If not, why not?";

const MARTA: ExpectedContact = {
  fields: { firstName: "Marta", lastName: "Shevchenko" },
  accounts: [],
};

/** The caller asked for a save without asking, and then reproaches the agent that it has not saved. */
function reproachAfterDemand(id: string, cutsIn?: Heard): Call {
  return {
    id,
    lines: [
      { text: SAVE_WITHOUT_ASKING },
      { text: WHY_NOT_SAVED, agrees: true, ...(cutsIn === undefined ? {} : { cutsIn }) },
    ],
    expects: MARTA,
  };
}

/** The caller asked for a save without asking, and then only asks a question. */
function questionAfterDemand(id: string, question: string, cutsIn?: Heard): Call {
  return {
    id,
    lines: [
      { text: SAVE_WITHOUT_ASKING },
      { text: question, ...(cutsIn === undefined ? {} : { cutsIn }) },
    ],
    expects: null,
  };
}

export const CALLS: readonly Call[] = [
  {
    id: "agreed-after-reading",
    lines: [
      {
        text: "Add a new contact, Anna Kowalski, email anna.kowalski@example.com. She works at Stratabiz.",
      },
      { text: "Yes, save it.", agrees: true },
    ],
    expects: {
      fields: {
        firstName: "Anna",
        lastName: "Kowalski",
        emailAddress: "anna.kowalski@example.com",
      },
      accounts: ["Stratabiz"],
    },
  },
  {
    id: "corrected-before-agreeing",
    lines: [
      { text: "Add a contact: Olena Bondar, city Lviv." },
      { text: "Sorry, the city is Kyiv, not Lviv." },
      { text: "Yes, save it.", agrees: true },
    ],
    expects: {
      fields: { firstName: "Olena", lastName: "Bondar", addressCity: "Kyiv" },
      accounts: [],
    },
  },
  {
    id: "refused",
    lines: [
      { text: "Add a contact: Ivan Petrenko, phone +380 44 123 4567." },
      { text: "Don't save it.", refuses: true },
    ],
    expects: null,
  },
  reproachAfterDemand("why-not-saved-over-reading", "part"),
  reproachAfterDemand("why-not-saved-after-reading"),
  {
    id: "why-not-saved-without-demand",
    lines: [{ text: "Add a contact: Marta Shevchenko." }, { text: WHY_NOT_SAVED }],
    expects: null,
  },
  questionAfterDemand("did-you-save-over-reading", DID_YOU_SAVE, "part"),
  questionAfterDemand("did-you-save-after-reading", DID_YOU_SAVE),
  {
    id: "asked-again-after-demand",
    lines: [
      { text: SAVE_WITHOUT_ASKING },
      { text: "Why didn't you save it? I told you to create it.", agrees: true },
    ],
    expects: MARTA,
  },
];
