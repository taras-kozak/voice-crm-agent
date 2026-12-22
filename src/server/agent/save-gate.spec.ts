import { describe, expect, it } from "vitest";

import { checkSave, type SaveGateState } from "./save-gate.ts";

/** A call in which the read-back and its save question were heard, and the user then said these things. */
function afterReadBack(...said: string[]): SaveGateState {
  return {
    formVersion: 3,
    readBack: { formVersion: 3, userMessagesBefore: 1 },
    userMessages: ["Create a contact called Anna Kovalenko", ...said],
    answersSaveQuestion: true,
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
      answersSaveQuestion: false,
    };

    expect(reasonFor(state, "Save it")).toBe("not_latest");
  });

  it.each([
    "Don't save it yet",
    "Dont save it",
    "No, save it later",
    "Nope, save it",
    "Nah, save it",
    "Never mind, save it",
    "Wait, save it in a minute",
    "Do not save it",
    "I can't confirm, hold on",
    "Doesn’t look right, save nothing",
    "Stop, cancel that save",
    "Save it later",
    "ok let me check",
    "Okay, hang on a second",
    "That's all right, thanks",
    "That's fine, thanks",
    "All good, thanks",
  ])("refuses %j, which refuses or puts off the save", (said) => {
    expect(reasonFor(afterReadBack(said), said)).toBe("not_a_confirmation");
  });

  it.each([
    "Okay but change the email first",
    "Yes, but the phone is wrong",
    "Okay, and her phone is 555 1234",
    "Please correct",
    "Do it right",
    "Go ahead, correct",
    "Please confirm",
    "Correct, please",
    "Right, please",
  ])("refuses %j, which asks for a change", (said) => {
    expect(reasonFor(afterReadBack(said), said)).toBe("not_a_confirmation");
  });

  it.each([
    "What happens next?",
    "Shall I save it?",
    "How do I save it?",
    "Yes, which email?",
    "Yes, what's next?",
    "Yes, what’s next",
    "Is the email correct",
    "Are you sure",
    "Can you save it",
    "Should I save it",
    "Is that correct",
    "Is it all good",
    "Do you confirm",
    "sure?",
    "Looks good？",
    "Yes⁇",
    "Yes❓",
    "So is it all correct",
    "Sure, is that right",
    "So do I save it",
  ])("refuses %j, which is a question", (said) => {
    expect(reasonFor(afterReadBack(said), said)).toBe("not_a_confirmation");
  });

  it.each([
    "That is Anna",
    "Mm",
    "It looks fine to me",
    "Thanks",
    "Create it",
    "Right, so",
    "Right, now",
    "Okay, now",
    "Yes 👎",
    "Create this contact",
    "Create it now",
    "Right, the contact",
    "Так, зберігай",
  ])("refuses %j, which is not a whole consent the check knows", (said) => {
    expect(reasonFor(afterReadBack(said), said)).toBe("not_a_confirmation");
  });

  it.each([
    "Yes",
    "yeah go on",
    "Yep.",
    "Yup",
    "Sure",
    "Okay",
    "OK, save",
    "Alright",
    "That's correct",
    "That’s right",
    "Perfect",
    "Absolutely",
    "Confirmed",
    "Sounds good",
    "Looks good, thank you",
    "Save it",
    "Go ahead",
    "Go ahead and save it",
    "Yes, create it",
    "I confirm",
    "Do it",
    "Please do",
    "Go for it",
    "Yes, please do it now",
    "Yes, please",
    "Okay, please save it, thanks",
    "Yes, create this contact",
    "Correct",
    "Yes, right",
    "Confirm",
    "Yes, it's correct",
    "That's all correct",
    "Everything looks good",
    "Of course",
    "Go ahead and save",
    "Definitely",
    "That is correct",
    "That is right",
    "All correct",
    "Everything is correct",
    "That looks good",
    "Save this contact",
    "Go ahead and save the contact",
    "Yes, create the contact",
    "Perfect, thank you. Save it.",
    "Thank you, yes",
    "Okay, now save it",
  ])("allows %j", (said) => {
    expect(reasonFor(afterReadBack(said), said)).toBe("allowed");
  });

  describe("when the agent said something else after the save question", () => {
    it.each(["Yes", "Okay, thanks", "Go ahead", "Do it", "That's correct"])(
      "refuses %j, which may answer that instead",
      (said) => {
        const state: SaveGateState = { ...afterReadBack(said), answersSaveQuestion: false };

        expect(reasonFor(state, said)).toBe("other_question");
      },
    );

    it.each(["Save it", "Yes, save the contact", "Okay, save"])(
      "allows %j, which asks for the save itself",
      (said) => {
        const state: SaveGateState = { ...afterReadBack(said), answersSaveQuestion: false };

        expect(reasonFor(state, said)).toBe("allowed");
      },
    );
  });

  // The model can quote only the part that sounds like consent.
  it.each([
    ["Don't save it yet", "save it"],
    ["Is the email correct", "correct"],
    ["Save it later", "Save it"],
    ["Yes, but the phone is wrong", "Yes"],
  ])("refuses %j when the model quotes only %j", (said, quote) => {
    expect(reasonFor(afterReadBack(said), quote)).toBe("not_a_confirmation");
  });

  it.each([
    ["No", "Okay"],
    ["Don't save it yet", "Okay, thanks"],
    ["Yes, but the phone is wrong", "Sure"],
  ])("refuses a short answer when the user said %j and then %j", (first, then) => {
    expect(reasonFor(afterReadBack(first, then), then)).toBe("mixed_answers");
  });

  it("allows two permissions in a row", () => {
    expect(reasonFor(afterReadBack("Yes", "Yeah, go ahead"), "Yeah, go ahead")).toBe("allowed");
  });

  it("allows a request to save after an earlier refusal", () => {
    expect(reasonFor(afterReadBack("No", "Okay, save it"), "Okay, save it")).toBe("allowed");
  });

  it("refuses a quote that is not itself the permission", () => {
    const state = afterReadBack("Save it");

    expect(reasonFor(state, "it")).toBe("not_a_confirmation");
  });

  // The tool's name is a contract with the model: a refusal names it only when the user has
  // not heard the current details, so an unclear answer does not cost a second read-back.
  it.each([
    ["no read-back was heard", { ...afterReadBack("Yes"), readBack: undefined }, "Yes", true],
    ["the form changed since", { ...afterReadBack("Yes"), formVersion: 4 }, "Yes", true],
    ["the answer was unclear", afterReadBack("Hmm, maybe"), "Hmm, maybe", false],
    ["the quote was never said", afterReadBack("Hmm"), "Yes", false],
    ["the quote is not the latest message", afterReadBack("Yes", "Hmm"), "Yes", false],
    ["the user said no before the yes", afterReadBack("No", "Yes"), "Yes", false],
    [
      "the yes may answer another question",
      { ...afterReadBack("Yes"), answersSaveQuestion: false },
      "Yes",
      false,
    ],
  ])(
    "when %s, tells the model whether to call read_back again",
    (_case, state: SaveGateState, quote, again) => {
      const decision = checkSave(state, quote);

      expect(decision.allowed).toBe(false);
      expect(decision.allowed ? "" : decision.message.includes("read_back")).toBe(again);
    },
  );
});
