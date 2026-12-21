import { describe, expect, it } from "vitest";

import { CONTACT_FIELDS, type ContactField, type ContactSnapshot } from "../crm/types.ts";
import { readBackSentence } from "./read-back.ts";

function form(fields: Partial<Record<ContactField, string>>, accounts: string[] = []) {
  const empty = Object.fromEntries(CONTACT_FIELDS.map((field) => [field, ""])) as Record<
    ContactField,
    string
  >;
  return { fields: { ...empty, ...fields }, accounts } satisfies ContactSnapshot;
}

describe("readBackSentence", () => {
  it("says every value the form holds", () => {
    const values = {
      firstName: "Hanna",
      lastName: "Kovalenko",
      emailAddress: "hanna@example.com",
      phoneNumber: "+380501234567",
      addressCity: "Lviv",
    };

    const sentence = readBackSentence(form(values, ["Stratabiz"]));

    for (const value of [...Object.values(values), "Stratabiz"]) {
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

  it("leaves out the fields that are empty", () => {
    const filled = readBackSentence(form({ lastName: "Kovalenko" }));
    const withCity = readBackSentence(form({ lastName: "Kovalenko", addressCity: "Lviv" }));

    expect(withCity.length).toBeGreaterThan(filled.length);
    expect(filled).not.toContain("Lviv");
  });

  it("says something for an empty form", () => {
    expect(readBackSentence(form({}))).not.toBe("");
  });
});
