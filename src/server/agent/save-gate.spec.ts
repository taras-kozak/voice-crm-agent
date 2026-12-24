import { describe, expect, it } from "vitest";

import { SAVE_QUESTION } from "../../shared/agent-wording.ts";
import { checkSave, type SaveGateState } from "./save-gate.ts";

const VALUES = "Here is what the form holds. Last name: Testenko.";

/** A call in which the form was read to the user, who then said these things. */
function afterReading(said: string[], agentSentences = [VALUES, SAVE_QUESTION]): SaveGateState {
  return {
    formVersion: 3,
    shown: { formVersion: 3, userMessagesBefore: 1, agentSentencesBefore: 1 },
    userMessages: ["Create a contact called Anna Testenko", ...said],
    latestNotEcho: false,
    agentSentences: ["Okay, who is the contact?", ...agentSentences],
  };
}

function reasonFor(state: SaveGateState, quote: string): string {
  const decision = checkSave(state, quote);
  return decision.allowed ? "allowed" : decision.reason;
}

describe("checkSave", () => {
  it.each([
    "Yes",
    "Yes, create this contact",
    "Create",
    "Create it",
    "I love you create a contact.",
    "Are you listening? I told you. Yes, you can create.",
    "Oh come on, that is what I have been asking for",
    "Так, створюй",
  ])("leaves it to the model whether %j is consent", (said) => {
    expect(reasonFor(afterReading([said]), said)).toBe("allowed");
  });

  it.each([
    ["You can You can create create please create a contract.", "you can create a contact"],
    ["Yes — save it!", "yes save it"],
    ["O.K, it's fine", "OK, its fine"],
    ["O.K.", "OK"],
    ["O-K", "OK"],
    ["I love you create a contact.", "You can create the contact"],
  ])("takes for a quote of %j also %j, which tidies it up", (said, quote) => {
    expect(reasonFor(afterReading([said]), quote)).toBe("allowed");
  });

  it("refuses while the user does not know what the form holds", () => {
    expect(reasonFor({ ...afterReading(["Yes"]), shown: undefined }, "Yes")).toBe("not_shown");
  });

  it("refuses after a change the user does not know of", () => {
    expect(reasonFor({ ...afterReading(["Yes"]), formVersion: 4 }, "Yes")).toBe("form_changed");
  });

  it("refuses words from before the form held what it holds", () => {
    expect(reasonFor(afterReading([]), "Create a contact")).toBe("said_before");
  });

  it.each(["Yes, save it", "Yes, save the email now", "", "…"])(
    "refuses the quote %j when the user's latest message is another one",
    (quote) => {
      const state = afterReading(["Yes, save it", "Actually, what is the email?"]);

      expect(reasonFor(state, quote)).toBe("not_latest");
    },
  );

  describe("when the user's words may be the agent's own voice", () => {
    it.each([
      "Shall I create this contact?",
      "create this contact",
      "create this contract",
      "create this contracts",
      "create this contacts",
    ])("refuses %j, a piece of the save question", (echo) => {
      expect(reasonFor(afterReading([echo]), echo)).toBe("own_words");
    });

    it.each([
      ["Germany. Shall I create this contact?", "Country: Germany."],
      // A name that sounds like a word of consent, written down as the name it is.
      ["Wright. Shall I create this contact?", "Last name: Wright."],
    ])("refuses %j, the end of %j together with the question", (said, sentence) => {
      expect(reasonFor(afterReading([said], [sentence, SAVE_QUESTION]), said)).toBe("own_words");
    });

    it("allows the words of the question when the page knows they are no echo", () => {
      const state = { ...afterReading(["Create this contact"]), latestNotEcho: true };

      expect(reasonFor(state, "Create this contact")).toBe("allowed");
    });

    it.each([
      ["save it", "Description: Save it for May."],
      ["Okay", "Description: OK."],
      ["thats fine", "Description: That's fine."],
      // Offered beside a similar contact: the user has not asked for it.
      ["create a new one", "I can create a new one, or open the other one."],
      ["and one more", "The CRM already has a contact named Anna Testenko, and 1 more."],
      // Names the recognizer writes as the word of consent they sound like.
      ["Right", "Last name: Cartwright."],
      ["Sure", "Street: 5 Shore Road."],
      ["Do it", "Last name: De Witt."],
    ])("refuses %j after the agent said %j", (said, sentence) => {
      expect(reasonFor(afterReading([said], [sentence, SAVE_QUESTION]), said)).toBe("own_words");
    });

    it.each([
      ["Yes, that's right", "Last name: Wright."],
      ["Yes, save it", "Description: Save it for May."],
    ])("allows %j after %j, since the user said more than that", (said, sentence) => {
      expect(reasonFor(afterReading([said], [sentence, SAVE_QUESTION]), said)).toBe("allowed");
    });

    it("allows a word the agent said only before the user knew the form", () => {
      expect(reasonFor(afterReading(["Okay"]), "Okay")).toBe("allowed");
    });
  });

  // The tool's name is a contract with the model. Words of consent in a refusal would be spoken by
  // the agent, and the microphone could return them as the user's.
  it.each([
    ["the form is not known", { ...afterReading(["Yes"]), shown: undefined }],
    ["the form changed", { ...afterReading(["Yes"]), formVersion: 4 }],
    ["the words are older than the form", afterReading([])],
    ["the words may be the agent's own", afterReading(["Yes"], ["Description: Yes."])],
  ])("when %s, tells the model to ask, and not for certain words", (_case, state) => {
    const decision = checkSave(state, "Yes");

    const message = decision.allowed ? "" : decision.message;
    expect(message).toContain("read_back");
    expect(message).not.toMatch(/\b(?:save it|yes|okay|go ahead)\b/i);
  });
});
