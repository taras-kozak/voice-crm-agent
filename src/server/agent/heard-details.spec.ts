import { describe, expect, it } from "vitest";

import { type SaidDetails, unheardDetails } from "./heard-details.ts";

const EMAIL = { emailAddress: "anna.testenko@example.com" };
const PHONE = { phoneNumber: "+1 555 0100" };

/** Messages that are all about the contact in progress. */
function inProgress(current: string[]): SaidDetails {
  return { current, earlier: [] };
}

/** The same, said before the contact in progress. */
function before(earlier: string[]): SaidDetails {
  return { current: ["Now Bob Testenko"], earlier };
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

  it("takes an address given before a cut-off one only once that one is given up", () => {
    const earlier = ["anna.testenko@example.com"];

    // The usual case: the accepted address is also in the words about this contact.
    const current = [...earlier, "No, anna@"];
    expect(unheardDetails(EMAIL, { current, earlier })).toEqual(["email address"]);
    expect(unheardDetails(EMAIL, { current: ["No, anna@", "Keep the old one"], earlier })).toEqual(
      [],
    );
  });

  it("takes an address said whole in the message that ends in a cut-off one", () => {
    const current = ["Keep anna.testenko@example.com, and add Bob, bob@"];

    expect(unheardDetails(EMAIL, { current, earlier: [] })).toEqual([]);
    expect(unheardDetails({ emailAddress: "bob@example.com" }, { current, earlier: [] })).toEqual([
      "email address",
    ]);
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
    "her email is anna1990@",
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

  it.each([
    ["bob_t-x@example.com", "bob underscore t dash x at example dot com"],
    ["bob_t-x@example.com", "BOB underscore T hyphen X at example point com"],
    ["bob_t-x@example.com", "It is bob_t-x@example.com."],
    [
      "bob@example.com",
      "Anna Testenko, anna at example dot com, and Bob Testenko, bob at example dot com.",
    ],
    ["bob@example.com", "b o b at example dot com"],
    [
      "bob@example.com",
      "Add Anna Testenko at anna@example.com and Bob Testenko at bob@example.com",
    ],
    ["bob@example.com", "You can reach him at bob at example dot com"],
    ["bob@example.com", "bob at example dot com at Acme"],
    ["Bob@Example.com", "bob at example dot com"],
    // The plus and the dot are signs of a regular expression too.
    ["bob+crm@example.com", "It is bob+crm@example.com"],
    ["bob+crm@example.com", "bob plus crm at example dot com"],
    // Here "plus" joins two addresses, so it is no part of the second.
    ["bob@example.com", "anna at example dot com plus bob at example dot com"],
    ["bob@example.com", "Mail bob at example dot com period Then call"],
  ])("takes %j as given for the next contact by %j", (emailAddress, said) => {
    expect(unheardDetails({ emailAddress }, before([said]))).toEqual([]);
  });

  it.each([
    ["bob@example.com", "anna at example dot com"],
    ["bob@example.com", "Bob and example.com"],
    ["bob@example.com", "bob@example.com.ua"],
    ["bob@example.com", "bob at example dot com dot ua"],
    ["bob@example.co", "bob@example.com"],
    ["bob.t@example.com", "bobxt@example.com"],
    ["a.testenko@example.com", "anna.testenko@example.com"],
    ["testenko@example.com", "anna dot testenko at example dot com"],
    ["testenko@example.com", "anna underscore testenko at example dot com"],
    ["testenko@example.com", "anna dash testenko at example dot com"],
    ["bob@example.com", "bob at example dot com point ua"],
    ["p@example.com", "Pat example dot com"],
  ])("does not take %j as given for the next contact by %j", (emailAddress, said) => {
    expect(unheardDetails({ emailAddress }, before([said]))).toEqual(["email address"]);
  });

  it.each([
    ["+1 555 0100", "plus one five five five oh one zero zero"],
    ["+1 555 0100", "1-555-0100"],
    ["555 0100", "Five five five oh one oh oh"],
    ["555 0100", "Five five five oh one hundred"],
    ["555 0100", "anna@example.com,555-0100"],
  ])("takes the number %j as given for the next contact by %j", (phoneNumber, said) => {
    expect(unheardDetails({ phoneNumber }, before([said]))).toEqual([]);
  });

  it.each([
    ["+1 555 0100", "555 0199"],
    ["15550100", "anna15550100@example.com"],
    // Without a digit there is nothing to compare, even with the same word.
    ["unknown", "Her number is unknown, or 555 0100"],
  ])("does not take the number %j as given for the next contact by %j", (phoneNumber, said) => {
    expect(unheardDetails({ phoneNumber }, before([said]))).toEqual(["phone number"]);
  });
});
