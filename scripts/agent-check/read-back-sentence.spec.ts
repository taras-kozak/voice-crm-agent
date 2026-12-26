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

describe("Given the sentences the server says", () => {
  describe("when it reads the form, or what changed in it", () => {
    it.each<[string, ContactSnapshot]>([
      ["a full form", FULL],
      ["a form with an account only", { ...EMPTY, accounts: ["Stratabiz"] }],
    ])("then the reading of %s is recognised", (_what, form) => {
      expect(isReadBack(readBackSentence(form))).toBe(true);
    });

    it("then the reading of the changes is recognised", () => {
      const changes = changesSentence(
        { ...FULL, fields: { ...FULL.fields, addressCity: "Kyiv" } },
        FULL,
      );

      expect(changes).toBeDefined();
      expect(isReadBack(changes ?? "")).toBe(true);
    });
  });

  describe("when it says anything else", () => {
    it.each<[string, string]>([
      ["that the form is empty", readBackSentence(EMPTY)],
      ["the save question", SAVE_QUESTION],
      ["that the contact is saved", savedRecordSentence(FULL)],
      [
        "that a similar contact exists",
        similarSentence([{ id: "c1", name: "Anna Kowalski", account: "", email: "" }]),
      ],
    ])("then it is not taken for a reading: %s", (_what, sentence) => {
      expect(isReadBack(sentence)).toBe(false);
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
