import { describe, expect, it } from "vitest";

import { checkSave, type SaveGateState } from "./save-gate.ts";

/** A call in which the form was read back to its end, and the user then said these things. */
function afterReadBack(...said: string[]): SaveGateState {
  return {
    formVersion: 3,
    readBack: { formVersion: 3, userMessagesBefore: 1 },
    userMessages: ["Create a contact called Anna Kovalenko", ...said],
  };
}

function reasonFor(state: SaveGateState, quote: string): string {
  const decision = checkSave(state, quote);
  return decision.allowed ? "allowed" : decision.reason;
}

describe("checkSave", () => {
  it("allows a save the user confirmed after hearing the read-back", () => {
    const state = afterReadBack("Yes, save it");

    expect(checkSave(state, "Yes, save it")).toEqual({ allowed: true });
  });

  it("finds the quote whatever its case and punctuation", () => {
    const state = afterReadBack("Yes — save it!");

    expect(reasonFor(state, "yes save it")).toBe("allowed");
  });

  it("refuses when no read-back was heard to its end", () => {
    const state: SaveGateState = { ...afterReadBack("Save it"), readBack: undefined };

    expect(reasonFor(state, "Save it")).toBe("no_read_back");
  });

  it("refuses a confirmation older than a change to the form", () => {
    const state: SaveGateState = { ...afterReadBack("Yes, save it"), formVersion: 4 };

    expect(reasonFor(state, "Yes, save it")).toBe("form_changed");
  });

  it("refuses a quote no user message contains", () => {
    const state = afterReadBack("Hmm");

    expect(reasonFor(state, "Yes, save it")).toBe("quote_not_found");
  });

  it("refuses a quote that only matches a part of a word", () => {
    const state = afterReadBack("Yes, save item");

    expect(reasonFor(state, "save it")).toBe("quote_not_found");
  });

  it("refuses an empty quote", () => {
    const state = afterReadBack("Yes, save it");

    expect(reasonFor(state, "…")).toBe("quote_not_found");
  });

  it("refuses a quote from a message that is no longer the latest", () => {
    const state = afterReadBack("Yes, save it", "Actually, what is the email?");

    expect(reasonFor(state, "Yes, save it")).toBe("not_latest");
  });

  it("refuses a quote from a message said before the read-back ended", () => {
    const state: SaveGateState = {
      formVersion: 3,
      readBack: { formVersion: 3, userMessagesBefore: 2 },
      userMessages: ["Create a contact", "Save it"],
    };

    expect(reasonFor(state, "Save it")).toBe("not_latest");
  });

  it.each([
    "Don't save it yet",
    "No, save it later",
    "Wait, save it in a minute",
    "Do not save it",
    "I can't confirm, hold on",
    "Doesn’t look right, save nothing",
    "Stop, cancel that save",
    "Okay but change the email first",
  ])("refuses %j, which holds a word of refusal or delay", (said) => {
    expect(reasonFor(afterReadBack(said), said)).toBe("not_a_confirmation");
  });

  it.each(["What happens next?", "Shall I save it?", "How do I save it?", "Yes, which email?"])(
    "refuses %j, which is a question",
    (said) => {
      expect(reasonFor(afterReadBack(said), said)).toBe("not_a_confirmation");
    },
  );

  it.each(["That is Anna", "Mm", "It looks fine to me"])(
    "refuses %j, which holds no word of consent",
    (said) => {
      expect(reasonFor(afterReadBack(said), said)).toBe("not_a_confirmation");
    },
  );

  it.each([
    "Yes",
    "yeah go on",
    "Yep.",
    "Sure",
    "Okay",
    "OK, save",
    "That's correct",
    "Save it",
    "Go ahead",
    "I confirm",
  ])("allows %j", (said) => {
    expect(reasonFor(afterReadBack(said), said)).toBe("allowed");
  });

  it("tells the model what to do next when it refuses", () => {
    const decision = checkSave(afterReadBack("Hmm"), "Hmm");

    expect(decision.allowed).toBe(false);
    expect(decision.allowed ? "" : decision.message).not.toBe("");
  });
});
