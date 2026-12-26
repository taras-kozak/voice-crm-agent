import { describe, expect, it } from "vitest";

import { SAVE_QUESTION } from "../../shared/agent-wording.ts";
import { SaveGate } from "./save-gate.ts";

const VALUES = "Here is what the form holds. Last name: Testenko.";

const HEARD = { notEcho: false, behind: false };

/** A call in which the form was read to the user, who then said these things. */
function afterReading(said: string[], agentSentences = [VALUES, SAVE_QUESTION]): SaveGate {
  const gate = new SaveGate();
  gate.userSaid("Create a contact called Anna Testenko", HEARD);
  gate.agentSaid("Okay, who is the contact?");
  gate.formChanged();
  const before = gate.now();
  for (const sentence of agentSentences) {
    gate.agentSaid(sentence);
  }
  gate.userKnowsForm(before);
  gate.asked();
  for (const message of said) {
    gate.userSaid(message, HEARD);
  }
  return gate;
}

/** A call in which the user agrees to a form nobody has read to them. */
function beforeReading(): SaveGate {
  const gate = new SaveGate();
  gate.formChanged();
  gate.userSaid("Yes", HEARD);
  return gate;
}

function afterChange(): SaveGate {
  const gate = afterReading(["Yes"]);
  gate.formChanged();
  return gate;
}

function afterTry(): SaveGate {
  const gate = afterReading(["Yes"]);
  gate.consentUsed();
  return gate;
}

function reasonFor(gate: SaveGate, quote: string, agrees = true): string {
  const decision = gate.check({ quote, agrees });
  return decision.allowed ? "allowed" : decision.reason;
}

describe("SaveGate", () => {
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
    expect(reasonFor(beforeReading(), "Yes")).toBe("not_shown");
  });

  it("refuses after a change the user does not know of", () => {
    expect(reasonFor(afterChange(), "Yes")).toBe("form_changed");
  });

  it("refuses words from before the form held what it holds", () => {
    expect(reasonFor(afterReading([]), "Create a contact")).toBe("said_before");
  });

  it.each(["Yes, save it", "Yes, save the email now", "", "…"])(
    "refuses the quote %j when the user's latest message is another one",
    (quote) => {
      const gate = afterReading(["Yes, save it", "Actually, what is the email?"]);

      expect(reasonFor(gate, quote)).toBe("not_latest");
    },
  );

  describe("when the model says that the latest message does not agree", () => {
    const QUESTION = "Did you save it? If not, why not?";

    it("refuses, also a message that would allow the save otherwise", () => {
      expect(reasonFor(afterReading([QUESTION]), QUESTION, false)).toBe("no_agreement");
      expect(reasonFor(afterReading([QUESTION]), QUESTION, true)).toBe("allowed");
    });

    it("names first that the words are older than the form", () => {
      expect(reasonFor(afterReading([]), "Create a contact", false)).toBe("said_before");
    });

    it("names first that the quote is from another message", () => {
      const gate = afterReading(["Yes, create the contact", QUESTION]);

      expect(reasonFor(gate, "Yes, create the contact", false)).toBe("not_latest");
    });

    // A wrong first judgement does not cost the user a second request.
    it("lets the model correct itself on the same message", () => {
      const gate = afterReading(["Why not? I told you to create it"]);
      expect(reasonFor(gate, "I told you to create it", false)).toBe("no_agreement");

      expect(reasonFor(gate, "I told you to create it")).toBe("allowed");
    });

    it("allows the next message that agrees", () => {
      const gate = afterReading([QUESTION]);
      expect(reasonFor(gate, QUESTION, false)).toBe("no_agreement");

      gate.userSaid("Yes, go ahead", HEARD);

      expect(reasonFor(gate, "Yes, go ahead")).toBe("allowed");
    });
  });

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
      const gate = afterReading([]);

      gate.userSaid("Create this contact", { notEcho: true, behind: false });

      expect(reasonFor(gate, "Create this contact")).toBe("allowed");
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

    it("allows a word the agent said only after the user", () => {
      const gate = afterReading(["Right"]);

      gate.agentSaid("Last name: Wright.");

      expect(reasonFor(gate, "Right")).toBe("allowed");
    });
  });

  describe("when the user has agreed", () => {
    it("allows one try, and another one only after new words", () => {
      const gate = afterReading(["Yes"]);
      expect(reasonFor(gate, "Yes")).toBe("allowed");

      gate.consentUsed();
      expect(reasonFor(gate, "Yes")).toBe("consent_used");

      gate.userSaid("Yes, try again", HEARD);
      expect(reasonFor(gate, "Yes, try again")).toBe("allowed");
    });

    it("refuses after an interruption, until the user speaks again", () => {
      const gate = afterReading(["Yes"]);

      gate.userStopped();
      expect(reasonFor(gate, "Yes")).toBe("consent_used");

      gate.userSaid("Go on, save it", HEARD);
      expect(reasonFor(gate, "Go on, save it")).toBe("allowed");
    });

    it("refuses words said before the page had all that the agent sent", () => {
      const gate = afterReading([]);

      gate.userSaid("Yes", { notEcho: true, behind: true });

      expect(reasonFor(gate, "Yes")).toBe("consent_used");
    });
  });

  describe("questionIsOpen", () => {
    it("is false before the user was asked", () => {
      expect(beforeReading().questionIsOpen).toBe(false);
    });

    it("is true from the question until the user says something", () => {
      const gate = afterReading([]);
      expect(gate.questionIsOpen).toBe(true);

      gate.userSaid("What is the email?", HEARD);
      expect(gate.questionIsOpen).toBe(false);

      gate.asked();
      expect(gate.questionIsOpen).toBe(true);
    });
  });

  // The tool's name is a contract with the model. Words of consent in a refusal would be spoken by
  // the agent, and the microphone could return them as the user's.
  it.each([
    ["the form is not known", beforeReading()],
    ["the form changed", afterChange()],
    ["the words are older than the form", afterReading([])],
    ["the words may be the agent's own", afterReading(["Yes"], ["Description: Yes."])],
    ["the consent was used", afterTry()],
  ])("when %s, tells the model to ask, and not for certain words", (_case, gate) => {
    const decision = gate.check({ quote: "Yes", agrees: true });

    const message = decision.allowed ? "" : decision.message;
    expect(message).toContain("read_back");
    // One refusal names the rule: one "yes" allows one try.
    expect(message.replace('one "yes"', "")).not.toMatch(/\b(?:save it|yes|okay|go ahead)\b/i);
  });
});
