import { describe, expect, it } from "vitest";

import { isInsideCrm } from "./browser.ts";
import { chooseSuggestion, compareSnapshots, isRecordId } from "./driver.ts";
import { CONTACT_FIELDS, type ContactField, type ContactSnapshot } from "./types.ts";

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

describe("chooseSuggestion", () => {
  it("takes the only entry offered", () => {
    expect(chooseSuggestion("Strata", ["Stratabiz"])).toBe(0);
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

  it("names the account when the link was not stored", () => {
    expect(compareSnapshots(snapshot({}, ["Stratabiz"]), snapshot({}))).toEqual([
      { field: "account", form: "Stratabiz", stored: "" },
    ]);
  });
});
