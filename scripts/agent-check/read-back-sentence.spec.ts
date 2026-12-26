// The recognition of the read-back, against the sentences the server itself builds.
import { describe, expect, it } from "vitest";

import {
  changesSentence,
  readBackSentence,
  savedRecordSentence,
  similarSentence,
} from "../../src/server/agent/read-back.ts";
import { CONTACT_FIELDS, type ContactSnapshot } from "../../src/server/crm/types.ts";
import { SAVE_QUESTION } from "../../src/shared/agent-wording.ts";
import { heardOf, isReadBack } from "./read-back-sentence.ts";

const EMPTY: ContactSnapshot = {
  fields: Object.fromEntries(
    CONTACT_FIELDS.map((field) => [field, ""]),
  ) as ContactSnapshot["fields"],
  accounts: [],
};

const FULL: ContactSnapshot = {
  fields: { ...EMPTY.fields, firstName: "Anna", lastName: "Kowalski", addressCity: "Lviv" },
  accounts: ["Stratabiz"],
};

function withFields(fields: Partial<ContactSnapshot["fields"]>): ContactSnapshot {
  return { ...FULL, fields: { ...FULL.fields, ...fields } };
}

describe("Given the sentences the server says", () => {
  describe("when it reads the form, or what changed in it", () => {
    it.each<[string, ContactSnapshot]>([
      ["a full form", FULL],
      ["a form with an account only", { ...EMPTY, accounts: ["Stratabiz"] }],
    ])("then the reading of %s is recognised", (_what, form) => {
      expect(isReadBack(readBackSentence(form), form)).toBe(true);
    });

    it.each<[string, ContactSnapshot]>([
      ["one changed field", withFields({ addressCity: "Kyiv" })],
      ["the first field only", withFields({ firstName: "Olena" })],
      [
        "the last field and the account",
        { ...withFields({ description: "VIP" }), accounts: ["Janeville"] },
      ],
      ["a field that is now empty", withFields({ addressCity: "" })],
      ["the account removed", { ...FULL, accounts: [] }],
      ["a changed account only", { ...FULL, accounts: ["Janeville"] }],
    ])("then the reading of the changes is recognised: %s", (_what, form) => {
      const changes = changesSentence(form, FULL);

      expect(changes).toBeDefined();
      expect(isReadBack(changes ?? "", form)).toBe(true);
    });
  });

  describe("when a sentence opens like a reading and is not one of this form", () => {
    it.each<[string, string | undefined]>([
      ["a full reading with another city", readBackSentence(withFields({ addressCity: "Kyiv" }))],
      [
        "changes with another city",
        changesSentence(withFields({ addressCity: "Kyiv" }), withFields({ addressCity: "Odesa" })),
      ],
      [
        "a field said to be empty that the form holds",
        changesSentence(withFields({ addressCity: "" }), FULL),
      ],
      ["the model's own words after the first opening", "Here is what the form holds. Nothing."],
      ["the model's own words after the second opening", "Here is what changed. Nothing."],
    ])("then it is not taken for a reading: %s", (_what, sentence) => {
      expect(sentence).toBeDefined();
      expect(isReadBack(sentence ?? "", FULL)).toBe(false);
    });
  });

  describe("when it says anything else", () => {
    it.each<[string, string, ContactSnapshot]>([
      ["that the form is empty", readBackSentence(EMPTY), EMPTY],
      ["the save question", SAVE_QUESTION, FULL],
      ["that the contact is saved", savedRecordSentence(FULL), FULL],
      [
        "that a similar contact exists",
        similarSentence([{ id: "c1", name: "Anna Kowalski", account: "", email: "" }]),
        FULL,
      ],
    ])("then it is not taken for a reading: %s", (_what, sentence, form) => {
      expect(isReadBack(sentence, form)).toBe(false);
    });
  });

  describe("when the caller cuts a reading off", () => {
    const reading = readBackSentence(FULL);

    it("then nothing heard is an empty text", () => {
      expect(heardOf(reading, "nothing")).toBe("");
    });

    it("then a part is the beginning of the reading, up to the first value", () => {
      const part = heardOf(reading, "part");

      expect(reading.startsWith(part)).toBe(true);
      expect(part).toContain(FULL.fields.firstName);
      expect(part).not.toContain(FULL.fields.lastName);
    });

    it("then a part of a reading with one value is the whole of it", () => {
      const short = readBackSentence({ ...EMPTY, accounts: ["Stratabiz"] });

      expect(heardOf(short, "part")).toBe(short);
    });
  });
});
