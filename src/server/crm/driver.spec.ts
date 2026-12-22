import { describe, expect, it } from "vitest";

import { isInsideCrm, redirectTarget } from "./browser.ts";
import {
  chooseSuggestion,
  compareSnapshots,
  isRecordId,
  textProblem,
  valueProblem,
  withDeadline,
} from "./driver.ts";
import {
  CONTACT_FIELDS,
  MAX_VALUE_LENGTH,
  type ContactField,
  type ContactSnapshot,
} from "./types.ts";

function snapshot(
  fields: Partial<Record<ContactField, string>>,
  accounts: string[] = [],
): ContactSnapshot {
  const empty = Object.fromEntries(CONTACT_FIELDS.map((field) => [field, ""])) as Record<
    ContactField,
    string
  >;
  return { fields: { ...empty, ...fields }, accounts };
}

describe("isRecordId", () => {
  it("accepts an EspoCRM id", () => {
    expect(isRecordId("438261c26a5bc8c17")).toBe(true);
  });

  it.each(["../../Admin", "https://example.org/", "", "a".repeat(25), "abc/def", "abc?x=1", "a b"])(
    "refuses %j",
    (value) => {
      expect(isRecordId(value)).toBe(false);
    },
  );
});

describe("isInsideCrm", () => {
  const base = "https://demo.us.espocrm.com/";

  it("accepts addresses under the CRM address", () => {
    expect(isInsideCrm("https://demo.us.espocrm.com/?l=en_US#Contact", base)).toBe(true);
    expect(isInsideCrm("https://demo.us.espocrm.com/api/v1/Contact/1", base)).toBe(true);
  });

  it.each([
    "https://example.org/",
    "http://demo.us.espocrm.com/",
    "https://demo.us.espocrm.com.example.org/",
    "javascript:alert(1)",
    "not an address",
  ])("refuses %j", (address) => {
    expect(isInsideCrm(address, base)).toBe(false);
  });

  it("keeps to the path when the CRM lives under one", () => {
    expect(isInsideCrm("https://crm.example.org/other/", "https://crm.example.org/espo/")).toBe(
      false,
    );
  });
});

describe("redirectTarget", () => {
  const from = "https://demo.us.espocrm.com/";

  it("resolves a redirect against the address that answered", () => {
    expect(redirectTarget(302, "?l=en_US", from)).toBe("https://demo.us.espocrm.com/?l=en_US");
    expect(redirectTarget(301, "https://example.org/", from)).toBe("https://example.org/");
  });

  it("finds no redirect in any other answer", () => {
    expect(redirectTarget(200, "https://example.org/", from)).toBeUndefined();
    expect(redirectTarget(404, undefined, from)).toBeUndefined();
    expect(redirectTarget(302, undefined, from)).toBeUndefined();
  });

  it("sends an unreadable target outside the CRM", () => {
    const target = redirectTarget(302, "http://[::1", from) ?? "";

    expect(isInsideCrm(target, from)).toBe(false);
  });
});

describe("chooseSuggestion", () => {
  it("takes the only entry offered when it carries exactly that name", () => {
    expect(chooseSuggestion("stratabiz", ["Stratabiz"])).toBe(0);
  });

  it("takes nothing when the only entry offered has another name", () => {
    expect(chooseSuggestion("Strata", ["Stratabiz"])).toBe(-1);
  });

  it("takes the entry with exactly that name among several", () => {
    const offered = ["Irving's Sport Goods Branch", "Irving's Sport Goods"];

    expect(chooseSuggestion("irving's sport goods", offered)).toBe(1);
  });

  it("takes nothing when several entries match and none is exact", () => {
    expect(
      chooseSuggestion("Irving", ["Irving's Sport Goods Branch", "Irving's Sport Goods"]),
    ).toBe(-1);
  });

  it("takes nothing when two entries carry the same name", () => {
    expect(chooseSuggestion("Acme", ["Acme", "Acme"])).toBe(-1);
  });

  it("takes nothing when nothing is offered", () => {
    expect(chooseSuggestion("Strata Biz", [])).toBe(-1);
  });
});

describe("compareSnapshots", () => {
  it("finds no difference when the CRM stored what the form held", () => {
    const form = snapshot({ firstName: "Anna ", lastName: "Kovalenko" }, ["Stratabiz"]);
    const stored = snapshot({ firstName: "Anna", lastName: "Kovalenko" }, ["Stratabiz"]);

    expect(compareSnapshots(form, stored)).toEqual([]);
  });

  it("names a field stored in another form, with both values", () => {
    const form = snapshot({ phoneNumber: "050 123 45 67" });
    const stored = snapshot({ phoneNumber: "+380501234567" });

    expect(compareSnapshots(form, stored)).toEqual([
      { field: "phoneNumber", form: "050 123 45 67", stored: "+380501234567" },
    ]);
  });

  it("finds no difference when the accounts come back in another order", () => {
    const form = snapshot({}, ["Stratabiz", "Janeville"]);
    const stored = snapshot({}, ["Janeville", "Stratabiz"]);

    expect(compareSnapshots(form, stored)).toEqual([]);
  });

  it("names the account when one name with a comma came back as two accounts", () => {
    const form = snapshot({}, ["Alpha, Beta"]);
    const stored = snapshot({}, ["Alpha", "Beta"]);

    expect(compareSnapshots(form, stored).map((difference) => difference.field)).toEqual([
      "account",
    ]);
  });

  it("names the account when the link was not stored", () => {
    expect(compareSnapshots(snapshot({}, ["Stratabiz"]), snapshot({}))).toEqual([
      { field: "account", form: "Stratabiz", stored: "" },
    ]);
  });
});

describe("valueProblem", () => {
  it.each([
    ["firstName", "Anna"],
    ["firstName", ""],
    ["addressStreet", "1 Test Street\nFlat 2"],
    ["description", "x".repeat(MAX_VALUE_LENGTH)],
  ] as const)("lets %s take %j", (field, value) => {
    expect(valueProblem(field, value)).toBeUndefined();
  });

  it.each([
    ["firstName", "An\nna"],
    ["lastName", "Ko\tvalenko"],
    ["description", "one\ttab"],
    ["emailAddress", "a@example.com\u007f"],
    ["description", "x".repeat(MAX_VALUE_LENGTH + 1)],
  ] as const)("refuses %s %j", (field, value) => {
    expect(valueProblem(field, value)).toBeDefined();
  });
});

describe("textProblem", () => {
  it("lets a name through", () => {
    expect(textProblem("Irving's Sport Goods")).toBeUndefined();
  });

  it.each(["", "Strata\nbiz", "Strata\u0000", "x".repeat(MAX_VALUE_LENGTH + 1)])(
    "refuses %j",
    (value) => {
      expect(textProblem(value)).toBeDefined();
    },
  );
});

describe("withDeadline", () => {
  it("gives what the work gives when it settles in time", async () => {
    const work = Promise.resolve({ list: [] });

    await expect(withDeadline(work, 1000, "reading")).resolves.toEqual({ list: [] });
  });

  it("fails once the time has passed while the work still hangs", async () => {
    const hanging = new Promise<never>(() => undefined);

    await expect(withDeadline(hanging, 10, "reading")).rejects.toBeInstanceOf(Error);
  });
});
