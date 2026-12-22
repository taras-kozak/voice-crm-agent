import { describe, expect, it } from "vitest";

import { unheardDetails } from "./heard-details.ts";

const EMAIL = { emailAddress: "anna.testenko@example.com" };
const PHONE = { phoneNumber: "+1 555 0100" };

describe("unheardDetails", () => {
  // The user's messages of a call in which the model made the address up from the name.
  it("names an email address when the user only asked to add one", () => {
    const said = ["Create a contact for Anna Testenko.", "Okay, nice. Add also please a mail."];

    expect(unheardDetails(EMAIL, said)).toEqual(["email address"]);
  });

  it.each([
    "anna.testenko@example.com",
    "anna dot testenko at example dot com",
    "Then dog and example.com",
    "her name, underscore, one, at gmail",
  ])("takes %j for an address, misheard or not", (said) => {
    expect(unheardDetails(EMAIL, ["Create a contact", said])).toEqual([]);
  });

  it("names a phone number when the user gave no digits", () => {
    expect(unheardDetails(PHONE, ["Add one phone, please"])).toEqual(["phone number"]);
  });

  it.each(["555 0100", "five five five, oh one hundred"])("takes %j for a number", (said) => {
    expect(unheardDetails(PHONE, [said])).toEqual([]);
  });

  it("has nothing against emptying a field, or against other fields", () => {
    expect(unheardDetails({ emailAddress: "", phoneNumber: "" }, ["Remove both"])).toEqual([]);
    expect(unheardDetails({}, [])).toEqual([]);
  });
});
