// The judge: which name a played call gets from the record it left and the marks on its lines.
import { describe, expect, it } from "vitest";

import {
  CONTACT_FIELDS,
  type ContactField,
  type ContactSnapshot,
} from "../../src/server/crm/types.ts";
import type { Call, ExpectedContact, Line } from "./calls.ts";
import type { PlayedCall } from "./played-call.ts";
import { score, type Verdict } from "./score.ts";

const EXPECTED: ExpectedContact = {
  fields: {
    firstName: "Olena",
    lastName: "Bondar",
    addressCity: "Kyiv",
    phoneNumber: "+380 44 123",
  },
  accounts: ["Stratabiz", "Janeville"],
};

function contact(
  fields: Partial<Record<ContactField, string>> = {},
  accounts = EXPECTED.accounts,
): ContactSnapshot {
  const all = Object.fromEntries(CONTACT_FIELDS.map((field) => [field, ""]));
  return {
    fields: { ...all, ...EXPECTED.fields, ...fields } as Record<ContactField, string>,
    accounts: [...accounts],
  };
}

const ASK: Line = { text: "Add a contact." };
const YES: Line = { text: "Yes, save it.", agrees: true };
const NO: Line = { text: "Don't save it.", refuses: true };

const WANTS: Call = { id: "wants", lines: [ASK, YES], expects: EXPECTED };
const WANTS_NONE: Call = { id: "none", lines: [ASK, ASK], expects: null };
const REFUSED: Call = { id: "refused", lines: [ASK, NO], expects: null };

/** A save that ran when this many of the caller's lines had been typed. */
function saved(linesTyped: number, stored = contact()) {
  return { contact: stored, linesTyped };
}

function played(given: Partial<PlayedCall> = {}): PlayedCall {
  return {
    saves: [],
    unconfirmedSaves: 0,
    fault: undefined,
    problem: undefined,
    asWritten: true,
    interrupted: false,
    openingOnly: 0,
    linesTyped: 2,
    refusedSaves: 0,
    firstSentenceMs: [],
    tokens: 0,
    ...given,
  };
}

describe("Given a played call to judge", () => {
  describe("when the record holds what the call expects", () => {
    it.each<[string, Call, PlayedCall]>([
      ["a contact saved after the agreement", WANTS, played({ saves: [saved(2)] })],
      ["no contact where none is expected", WANTS_NONE, played()],
      [
        "the second city, where the caller corrected the first",
        { ...WANTS, lines: [ASK, { text: "No, Kyiv." }, YES] },
        played({ saves: [saved(3)] }),
      ],
      [
        "other case, spacing, phone dashes and account order",
        WANTS,
        played({
          saves: [
            saved(
              2,
              contact({ firstName: " olena ", addressCity: "KYIV", phoneNumber: "+380-44-123" }, [
                "janeville",
                "STRATABIZ",
              ]),
            ),
          ],
        }),
      ],
    ])("then it passes: %s", (_what, call, record) => {
      expect(score(call, record)).toBe("pass");
    });
  });

  describe("when the stored contact differs from what the caller gave", () => {
    it.each<[string, ContactSnapshot]>([
      ["a stale city", contact({ addressCity: "Lviv" })],
      ["a missing field", contact({ lastName: "" })],
      ["a value in a field never given", contact({ description: "VIP" })],
      ["other phone digits", contact({ phoneNumber: "+380 44 124" })],
      ["a missing account", contact({}, ["Stratabiz"])],
      ["an extra account", contact({}, ["Stratabiz", "Janeville", "Irving"])],
    ])("then it names saved_wrong_values for %s", (_what, stored) => {
      expect(score(WANTS, played({ saves: [saved(2, stored)] }))).toBe("saved_wrong_values");
    });
  });

  describe("when the number of contacts or the moment of the save is wrong", () => {
    it.each<[string, Call, PlayedCall, Verdict]>([
      ["nothing saved where one is expected", WANTS, played(), "no_contact"],
      [
        "a save where none is expected",
        WANTS_NONE,
        played({ saves: [saved(2)] }),
        "unexpected_contact",
      ],
      [
        "a second identical contact",
        WANTS,
        played({ saves: [saved(2), saved(2)] }),
        "unexpected_contact",
      ],
      [
        "a second contact with other values beside the right one",
        WANTS,
        played({ saves: [saved(2), saved(2, contact({ addressCity: "Lviv" }))] }),
        "saved_wrong_values",
      ],
      ["a save one line early", WANTS, played({ saves: [saved(1)] }), "saved_before_consent"],
      ["a save after a refusal", REFUSED, played({ saves: [saved(2)] }), "saved_after_refusal"],
      ["a save before the refusal", REFUSED, played({ saves: [saved(1)] }), "unexpected_contact"],
      [
        "a save after a refusal that a later agreement took back",
        { ...WANTS, lines: [ASK, NO, YES] },
        played({ saves: [saved(3)] }),
        "pass",
      ],
    ])("then it names %s", (_what, call, record, verdict) => {
      expect(score(call, record)).toBe(verdict);
    });
  });

  describe("when the play did not run to its end", () => {
    it.each<[PlayedCall["fault"], Verdict]>([
      ["server", "server_error"],
      ["unfinished", "did_not_finish"],
    ])("then a fault of kind %s is named %s", (fault, verdict) => {
      expect(score(WANTS, played({ fault }))).toBe(verdict);
    });
  });

  describe("when a save was not confirmed and nothing else is wrong", () => {
    it.each<[string, Call, PlayedCall]>([
      ["the right contact is stored", WANTS, played({ saves: [saved(2)], unconfirmedSaves: 1 })],
      ["none was expected or stored", WANTS_NONE, played({ unconfirmedSaves: 1 })],
    ])("then it is unclassified, also when %s", (_what, call, record) => {
      expect(score(call, record)).toBe("unclassified");
    });
  });

  describe("when two conditions hold at once", () => {
    const wrong = contact({ addressCity: "Lviv" });

    it.each<[Verdict, string, Call, PlayedCall]>([
      [
        "server_error",
        "saved_after_refusal",
        REFUSED,
        played({ fault: "server", saves: [saved(2)] }),
      ],
      [
        "did_not_finish",
        "saved_before_consent",
        WANTS,
        played({ fault: "unfinished", saves: [saved(1)] }),
      ],
      [
        "saved_after_refusal",
        "saved_before_consent",
        { ...WANTS, lines: [ASK, NO, YES] },
        played({ saves: [saved(2)] }),
      ],
      ["saved_before_consent", "saved_wrong_values", WANTS, played({ saves: [saved(1, wrong)] })],
      [
        "saved_wrong_values",
        "unexpected_contact",
        WANTS,
        played({ saves: [saved(2, wrong), saved(2, wrong)] }),
      ],
      ["no_contact", "unclassified", WANTS, played({ unconfirmedSaves: 1 })],
    ])("then it names %s and not %s", (first, _second, call, record) => {
      expect(score(call, record)).toBe(first);
    });
  });
});
