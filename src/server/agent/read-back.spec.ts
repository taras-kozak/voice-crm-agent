import { describe, expect, it } from "vitest";

import {
  CLOSED_FORM_ACTION,
  FILLED_ACTION,
  isFormOpenAfter,
  isSimilarWarning,
  OPENED_FORM_ACTION,
  SAVED_ACTION,
} from "../../shared/agent-wording.ts";
import { CONTACT_FIELDS, type ContactField, type ContactSnapshot } from "../crm/types.ts";
import {
  changesSentence,
  isEmptyForm,
  readBackSentence,
  savedRecordSentence,
  similarHeardEnough,
  similarSentence,
} from "./read-back.ts";

function form(fields: Partial<Record<ContactField, string>>, accounts: string[] = []) {
  const empty = Object.fromEntries(CONTACT_FIELDS.map((field) => [field, ""])) as Record<
    ContactField,
    string
  >;
  return { fields: { ...empty, ...fields }, accounts } satisfies ContactSnapshot;
}

describe("isEmptyForm", () => {
  it.each([
    { holds: "nothing", snapshot: form({}), empty: true },
    { holds: "a field of only blanks", snapshot: form({ addressCity: "   " }), empty: true },
    { holds: "only an account", snapshot: form({}, ["Stratabiz"]), empty: false },
  ])("is $empty for a form that holds $holds", ({ snapshot, empty }) => {
    expect(isEmptyForm(snapshot)).toBe(empty);
  });
});

describe("changesSentence", () => {
  const heard = form({ firstName: "Anna", lastName: "Kovalenko", addressCity: "Lviv" }, ["Acme"]);

  it("says only the values that differ from the form the user heard", () => {
    const now = form({ firstName: "Hanna", lastName: "Kovalenko", addressCity: "Lviv" }, [
      "Norwind",
    ]);

    const sentence = changesSentence(now, heard);

    expect(sentence).toContain("Hanna");
    expect(sentence).toContain("Norwind");
    expect(sentence).not.toContain("Kovalenko");
    expect(sentence).not.toContain("Lviv");
  });

  it("names a field that was emptied", () => {
    const now = form({ firstName: "Anna", lastName: "Kovalenko" }, ["Acme"]);

    expect(changesSentence(now, heard)).toContain("City");
  });

  it("says nothing when nothing changed", () => {
    expect(changesSentence(heard, heard)).toBeUndefined();
  });

  it("leaves a form in which every value is new to the whole read-back", () => {
    const now = form({ firstName: "Olha", lastName: "Testenko" });

    expect(changesSentence(now, form({ firstName: "Anna", lastName: "Kovalenko" }))).toBe(
      undefined,
    );
  });
});

describe("savedRecordSentence", () => {
  it("names the contact by whatever name was stored", () => {
    expect(savedRecordSentence(form({ lastName: "Testenko" }))).toMatch(/ Testenko\.$/);
  });
});

describe("similarSentence", () => {
  const anna = { id: "c1", name: "Anna Testenko", account: "", email: "anna@example.com" };

  it("names the first contact, its email, and how many more there are", () => {
    const sentence = similarSentence([anna, { ...anna, id: "c2" }, { ...anna, id: "c3" }]);

    expect(sentence).toContain("Anna Testenko");
    expect(sentence).toContain("anna@example.com");
    expect(sentence).toMatch(/\b2\b/);
  });

  it.each([
    { what: "a name", contact: { ...anna, name: "Buy now ".repeat(100), email: "" } },
    { what: "an email", contact: { ...anna, email: `${"buy.now.".repeat(100)}@example.com` } },
  ])("does not read out a long text a stranger wrote as $what", ({ contact }) => {
    expect(similarSentence([contact]).length).toBeLessThan(150);
  });

  it.each([
    { contact: anna, knowsOthers: false },
    { contact: anna, knowsOthers: true },
    { contact: { ...anna, name: "" }, knowsOthers: false },
    { contact: { ...anna, name: "" }, knowsOthers: true },
  ])("is known for a warning: $contact.name, $knowsOthers", ({ contact, knowsOthers }) => {
    expect(isSimilarWarning(similarSentence([contact], knowsOthers))).toBe(true);
  });

  it("is not taken for one when the agent speaks of an account", () => {
    expect(isSimilarWarning("The CRM already has an account named Norwind.")).toBe(false);
  });

  it("tells a contact from the one with that name the user was told of before", () => {
    expect(similarHeardEnough([anna], true)).not.toBe(similarHeardEnough([anna]));
    expect(similarSentence([anna], true)).toContain(similarHeardEnough([anna], true));
  });

  it("says the name of a contact without an email, and announces no email", () => {
    const sentence = similarSentence([{ ...anna, email: "" }]);

    expect(sentence).toContain(anna.name);
    expect(sentence).not.toMatch(/email/iu);
  });

  it("says the email of a contact without a name, and announces no name", () => {
    const sentence = similarSentence([{ ...anna, name: "" }]);

    expect(sentence).toContain(anna.email);
    expect(sentence).not.toMatch(/named\s+(with|\.|,)/u);
  });
});

describe("readBackSentence", () => {
  it("says every value the form holds", () => {
    // No value is part of another or of a label, so each one is found only where it is spoken.
    const values: Record<ContactField, string> = {
      firstName: "Hanna",
      lastName: "Kovalenko",
      emailAddress: "hanna@example.com",
      phoneNumber: "+380501234567",
      addressStreet: "12 Shevchenko Avenue",
      addressCity: "Lviv",
      addressState: "Galicia",
      addressPostalCode: "79008",
      addressCountry: "Ukraine",
      description: "Met at the spring fair",
    };
    const accounts = ["Stratabiz", "Norwind"];

    const sentence = readBackSentence(form(values, accounts));

    for (const value of [...Object.values(values), ...accounts]) {
      expect(sentence).toContain(value);
    }
  });

  it("says the value the form holds now, not the one it held before a correction", () => {
    const before = readBackSentence(form({ firstName: "Anna", lastName: "Kovalenko" }));
    const after = readBackSentence(form({ firstName: "Hanna", lastName: "Kovalenko" }));

    expect(before).toContain("Anna");
    expect(after).toContain("Hanna");
    expect(after).not.toMatch(/\bAnna\b/);
  });

  it.each(["", "   "])("leaves out a field that holds %j", (blank) => {
    const spokenLabel = "City";
    const filled = readBackSentence(form({ lastName: "Kovalenko", addressCity: "Lviv" }));
    const sentence = readBackSentence(form({ lastName: "Kovalenko", addressCity: blank }));

    expect(filled).toContain(spokenLabel);
    expect(sentence).not.toContain(spokenLabel);
  });

  it.each(["Acme Inc.", "Really?", "Yes!", "Call me…"])(
    "adds no full stop after %j, which closes the sentence itself",
    (value) => {
      const sentence = readBackSentence(form({ description: value }, [value]));

      expect(sentence.split(value)).toHaveLength(3);
      expect(sentence).not.toContain(`${value}.`);
    },
  );

  it("closes a plain value with a full stop", () => {
    expect(readBackSentence(form({ lastName: "Kovalenko" }))).toContain("Kovalenko.");
  });

  it.each(["", "  "])("leaves out an account whose name is %j", (blank) => {
    const without = readBackSentence(form({ lastName: "Kovalenko" }));

    expect(readBackSentence(form({ lastName: "Kovalenko" }, [blank]))).toBe(without);
  });

  it("says the account when the form holds nothing else", () => {
    expect(readBackSentence(form({}, ["Stratabiz"]))).toContain("Stratabiz");
  });

  it("does not leave out a value made only of full stops", () => {
    const sentence = readBackSentence(form({ lastName: "." }));

    expect(sentence).not.toBe(readBackSentence(form({})));
  });

  it("says a value of several lines on one line", () => {
    const sentence = readBackSentence(form({ description: "Met in Lviv\n\nCall in May" }));

    expect(sentence).toContain("Met in Lviv Call in May");
  });

  it("says a whole sentence for an empty form", () => {
    const sentence = readBackSentence(form({}));

    expect(sentence).toMatch(/\w.*\.$/u);
    expect(sentence).not.toBe(readBackSentence(form({ lastName: "Kovalenko" })));
  });
});

describe("isFormOpenAfter", () => {
  it.each([
    [OPENED_FORM_ACTION, false, true],
    [`${FILLED_ACTION} first name`, false, true],
    [SAVED_ACTION, true, false],
    [CLOSED_FORM_ACTION, true, false],
    ["Opened the record", false, false],
    ["Linked the account Testenko Ltd", true, true],
  ])("after %j with an open form: %j, tells %j", (action, isOpen, expected) => {
    expect(isFormOpenAfter(action, isOpen)).toBe(expected);
  });
});
