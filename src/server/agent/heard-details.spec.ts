import { describe, expect, it } from "vitest";

import { type SaidDetails, unheardDetails } from "./heard-details.ts";

const EMAIL = { emailAddress: "anna.testenko@example.com" };
const PHONE = { phoneNumber: "+1 555 0100" };

/** Messages that are all about the contact in progress. */
function inProgress(current: string[]): SaidDetails {
  return { current, earlier: [] };
}

describe("unheardDetails", () => {
  // The user's messages of a call in which the model made the address up from the name.
  it("names an email address when the user only asked to add one", () => {
    const said = ["Create a contact for Anna Testenko.", "Okay, nice. Add also please a mail."];

    expect(unheardDetails(EMAIL, inProgress(said))).toEqual(["email address"]);
  });

  it.each([
    "anna.testenko@example.com",
    "anna dot testenko at example dot com",
    "Then dog and example.com",
    "her name, underscore, one, at gmail",
    "anna at yahoo",
    "anna at example point com",
    "anna at acme point biz",
    "hans@firma.at",
    "hans at firma dot at",
    "It is anna@example.com, and her office is at",
    "anna at example dot com, add that",
    "anna at northwind period biz",
  ])("takes %j for an address, misheard or not", (said) => {
    expect(unheardDetails(EMAIL, inProgress(["Create a contact", said]))).toEqual([]);
  });

  it.each(["a.testenko@", "Her email is a.testenko@.", "anna dot testenko at"])(
    "does not take %j for an address: its end is missing",
    (said) => {
      expect(unheardDetails(EMAIL, inProgress([said]))).toEqual(["email address"]);
      expect(unheardDetails(EMAIL, inProgress([said, "gmail.com"]))).toEqual([]);
    },
  );

  it("does not take an earlier address for a new one that was cut off", () => {
    const said = ["Her email is b.testenko@example.com", "No, a.testenko@"];

    expect(unheardDetails(EMAIL, inProgress(said))).toEqual(["email address"]);
    expect(unheardDetails(EMAIL, inProgress([...said, "at gmail"]))).toEqual([]);
  });

  it.each([
    "At this point, add her email",
    "At another point, add her email",
    "That's a good point, add an email",
  ])("does not take %j for an address", (said) => {
    expect(unheardDetails(EMAIL, inProgress([said]))).toEqual(["email address"]);
  });

  it.each([
    "Add one phone, please",
    "Create a new one. Oh, wait, one moment",
    "her email is anna1990@example.com",
  ])("does not take %j for a phone number", (said) => {
    expect(unheardDetails(PHONE, inProgress([said]))).toEqual(["phone number"]);
  });

  it.each(["555 0100", "five five five, oh one hundred", "fifty fifty twelve twenty"])(
    "takes %j for a number",
    (said) => {
      expect(unheardDetails(PHONE, inProgress([said]))).toEqual([]);
    },
  );

  it("has nothing against emptying a field, or against other fields", () => {
    expect(
      unheardDetails({ emailAddress: "", phoneNumber: "" }, inProgress(["Remove both"])),
    ).toEqual([]);
    expect(unheardDetails({}, inProgress([]))).toEqual([]);
  });
});
