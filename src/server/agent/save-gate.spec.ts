import { describe, expect, it } from "vitest";

import { SAVE_QUESTION } from "./read-back.ts";
import { checkSave, type SaveGateState } from "./save-gate.ts";

/** A call in which the read-back and its save question were heard, and the user then said these things. */
function afterReadBack(...said: string[]): SaveGateState {
  return {
    formVersion: 3,
    readBack: { formVersion: 3, userMessagesBefore: 1, agentSentencesBefore: 1 },
    begun: undefined,
    userMessages: ["Create a contact called Anna Kovalenko", ...said],
    answersSaveQuestion: true,
    knowsSimilar: false,
    agentSentences: ["Hi!", "Here is what the form holds. Last name: Testenko.", SAVE_QUESTION],
  };
}

/** A call in which the user said these things over the values, before any question. */
function overValues(...said: string[]): SaveGateState {
  const state = afterReadBack(...said);
  return {
    ...state,
    begun: state.readBack,
    readBack: undefined,
    answersSaveQuestion: false,
    agentSentences: state.agentSentences.slice(0, 2),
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

  it.each([
    ["O.K., save it", "OK, save it"],
    ["Okay, save it", "OK, save it"],
  ])('finds in %j the quote %j, which spells "okay" in another way', (said, quote) => {
    expect(reasonFor(afterReadBack(said), quote)).toBe("allowed");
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

  it.each(["It is correct. ", "Yes, it is correct. ", "You can go ahead and save it. "])(
    "decides quickly about a message that repeats %j",
    (sentence) => {
      const words = sentence.split(" ").length - 1;
      const short = `${sentence.repeat(39 / words)}Not.`;
      const said = `${sentence.repeat(1000 / sentence.length)}Not.`;
      const startedAt = performance.now();

      expect(reasonFor(afterReadBack(short), short)).toBe("not_a_confirmation");
      expect(reasonFor(afterReadBack(said), said)).toBe("not_a_confirmation");
      expect(performance.now() - startedAt).toBeLessThan(500);
    },
  );

  it("refuses a quote from a message that is no longer the latest", () => {
    const state = afterReadBack("Yes, save it", "Actually, what is the email?");

    expect(reasonFor(state, "Yes, save it")).toBe("not_latest");
  });

  it("refuses a quote from a message said before the read-back ended", () => {
    const state: SaveGateState = {
      formVersion: 3,
      readBack: { formVersion: 3, userMessagesBefore: 2, agentSentencesBefore: 1 },
      begun: undefined,
      userMessages: ["Create a contact", "Save it"],
      answersSaveQuestion: false,
      knowsSimilar: false,
      agentSentences: [],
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
    "Fine, thanks",
    "You can create it later",
    "You can create a new one",
    "Yes, you can create another contact",
    "You can save it later",
    "Yes, you can save it after I add the phone",
    "You can not save it",
    "You can't save it",
    "Yes, you should not create it",
    "Yes, open the record",
    "You can create this contact without the email",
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
    "Let's create a new contact",
    "Okay, create a new contact",
    "Yes, make it",
    "Yes, add her",
    "Okay, add this",
    "Okay, make her",
    "Uh-uh. Okay",
    "I want you to add",
    "I would like you to add",
    "I want you to add her",
    "You should add",
    "Let's add",
    "Yes, add",
    "You can add it",
    "You can correct",
    "Yes, you can correct",
    "You may correct",
    "Let's continue",
    "You can go on",
    "You should continue",
    "You can continue",
    "Let's proceed",
  ])("refuses %j, which goes on with the contact and does not ask to save it", (said) => {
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
    "Right, so",
    "Oh, right",
    "It is all right, thanks",
    "It is okay, thanks",
    "Oh well, okay",
    "Right, now",
    "Okay, now",
    "Yes 👎",
    "Create this contact",
    "Create the contact",
    "Create",
    "Add it",
    "Continue",
    "Right, the contact",
    "Так, зберігай",
  ])("refuses %j, which is not a whole consent the check knows", (said) => {
    expect(reasonFor(afterReadBack(said), said)).toBe("not_a_confirmation");
  });

  it.each([
    "Yes",
    "yeah go on",
    "Um, yes",
    "Hmm, yes",
    "Oh yes",
    "Yes, it is",
    "Yes, it is correct",
    "Yes, I do",
    "Yep, that's it",
    "You can",
    "You can, yes",
    "Yes, you can do that",
    "Yes, that is fine",
    "Yes, that's perfect",
    "Yes, this is correct",
    "Yes, everything's correct",
    "Yes, create this contact for me",
    "All right, save it",
    "Yes, you can save her",
    "Yes, create a contact",
    "Yes, you can create a contact",
    "Yes, that's fine",
    "Yes, do that",
    "Yes, all good",
    "Yes, save her",
    "Yes, it's all correct",
    "I'd like you to save it",
    "Yep.",
    "Yup",
    "Sure",
    "Okay",
    "OK, save",
    "O.K.",
    "O.K., save it",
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
    "Go ahead and create it",
    "Yes, go ahead and create the contact",
    "Go ahead and create this contact",
    "Yes, create it",
    "Yes, create it now",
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
    // Said in calls on a real model, or close to it.
    "You can create.",
    "Yes, you can create.",
    "You can go ahead and create it",
    "Yes, create",
    "Yes, proceed",
    "Yes, you can create this contact.",
    "Yes, you shall.",
    "Nice, you can save it.",
    "Yes, you can.",
    "You can create this contact",
    "Yes, yes, you can save it now, thank you",
    "Great, so save it",
    "Okay, let's save it",
    "Yes, I want you to create it",
    "Yes, create it and then open the record",
    "Save it and show me the contact, please",
    "Approved",
    "Yes, I approve it",
  ])("allows %j", (said) => {
    expect(reasonFor(afterReadBack(said), said)).toBe("allowed");
  });

  describe("when the user asks for the save in their own words", () => {
    it.each([
      "Okay, you can create you please create the contact.",
      "I already checked it. This is correct. Please create a contact.",
      "Yes, and you can please create please create the contact.",
      "Please create the contact. Please create the contact.",
      "Please create it",
      "Create it now",
      "Can you save it",
      "Yes, this is correct. Please create the contacts.",
      "the contract, please. I approve you create the contract.",
      "Create it anyway",
      "Can you please create the contact?",
      "I want you to create a contact",
      "Save it",
    ])("allows %j over the values as well as after the question", (said) => {
      expect(reasonFor(overValues(said), said)).toBe("allowed");
      expect(reasonFor(afterReadBack(said), said)).toBe("allowed");
      expect(reasonFor({ ...afterReadBack(said), answersSaveQuestion: false }, said)).toBe(
        "allowed",
      );
    });

    it.each([
      "Please create the contact for Hanna",
      "Please create the contact but change the email",
      "Create a new contact",
      "Please create the contact later",
      "Do not create the contact",
      "Should I save it",
      "Can I save it",
      "Is it all ready to save",
      "So is this all right to save",
      "Let me save it",
      "Please correct it and save it",
      "Please confirm it then save it",
      "Correct the contact then save it",
      "Do I create it?",
      "Create it?",
      "Please create it 👎",
      "Can you create the contact 👎",
      "Okay, correct everything and save it",
      "So correct and save it",
      "Correct, please, and save it",
      "So this is ready to save",
      "The contact is ready to save",
      "Everything is ready to save",
      "It looks ready to create",
      "Would it save",
    ])("refuses %j, which is not only a request to save", (said) => {
      expect(reasonFor(overValues(said), said)).toBe("not_a_confirmation");
      expect(reasonFor(afterReadBack(said), said)).toBe("not_a_confirmation");
    });

    it.each([
      "Well, is it ready to save",
      "Correct everything and save it",
      "Save the right contact",
      "I can save it",
      "I already create it",
      "Do it right then save it",
      "Please create a contact for her",
      "Create",
    ])("refuses %j, which asks for something else or for nothing", (said) => {
      expect(reasonFor(overValues(said), said)).toBe("not_a_confirmation");
    });

    it.each([
      "Everything is correct, create the contact",
      "Yes, that is all, save it",
      "This is the contact, please create it",
      "I want to create the contact",
      "Correct, everything looks good, save it",
      "Everything is correct and you can save it",
      "Yes, it is ready to save. Please save it.",
      "Yes, ready to save it, please",
      "Yes, correct. Everything good, create it.",
    ])("allows %j", (said) => {
      expect(reasonFor(overValues(said), said)).toBe("allowed");
    });

    it.each(["So create this contact", "Just create this contact", "I'd create this contact"])(
      "refuses %j after the question, which can be the question itself",
      (said) => {
        expect(reasonFor(afterReadBack(said), said)).not.toBe("allowed");
      },
    );

    it("allows a yes after a request that was not acted on", () => {
      const state = afterReadBack("I already checked it, please create the contact", "Yes");

      expect(reasonFor(state, "Yes")).toBe("allowed");
    });

    it("refuses a request longer than anyone says", () => {
      const said = "please create the contact ".repeat(11);

      expect(reasonFor(overValues(said), said)).toBe("not_a_confirmation");
    });

    it.each(["Yes", "Yes, please", "That's correct"])(
      "refuses %j over the values, which can be about one of them",
      (said) => {
        expect(reasonFor(overValues(said), said)).toBe("no_read_back");
      },
    );

    it("refuses a request from before the form held its current values", () => {
      const said = "Please create the contact";
      const state = overValues(said);

      expect(reasonFor({ ...state, formVersion: 4 }, said)).not.toBe("allowed");
      expect(
        reasonFor(
          {
            ...state,
            begun: { formVersion: 3, userMessagesBefore: 2, agentSentencesBefore: 1 },
          },
          said,
        ),
      ).toBe("no_read_back");
    });

    it("refuses the end of a question that was asked again, as the recognizer may write it", () => {
      const said = "create the contact";
      const state = afterReadBack(said);
      const readBack = { formVersion: 3, userMessagesBefore: 1, agentSentencesBefore: 2 };

      expect(reasonFor({ ...state, readBack }, said)).not.toBe("allowed");
    });

    it("allows a request that shares only a word with what the agent asked", () => {
      const said = "Yeah, now you can create the contact.";
      const state = overValues(said);
      const agentSentences = [
        ...state.agentSentences,
        "Would you like me to open that record or create a new one?",
      ];

      expect(reasonFor({ ...state, agentSentences }, said)).toBe("allowed");
    });

    it.each([
      "Yes, create a new one",
      "Create a new contact anyway",
      "Please create another one",
      "Yes, create a second one",
      "Create a separate contact",
    ])("allows %j only when the user knows of a similar contact", (said) => {
      expect(reasonFor(overValues(said), said)).toBe("not_a_confirmation");
      expect(reasonFor({ ...overValues(said), knowsSimilar: true }, said)).toBe("allowed");
    });

    it.each(["create a new one", "Create a new contact", "Create another contact"])(
      "refuses %j when the agent has just offered it",
      (said) => {
        const state = { ...afterReadBack(said), knowsSimilar: true };
        const agentSentences = [...state.agentSentences, `I can ${said}, or open the other one.`];

        expect(reasonFor({ ...state, agentSentences }, said)).not.toBe("allowed");
      },
    );

    it.each([
      "create this contract",
      "I'd create this contract",
      "create this contracts",
      "create this contacts",
    ])("refuses %j, the end of the save question as the microphone may return it", (said) => {
      expect(reasonFor(afterReadBack(said), said)).not.toBe("allowed");
    });

    it("refuses to save when the user first wants to approve the contact", () => {
      const said = "I would like to approve the contact, then create it";

      expect(reasonFor(overValues(said), said)).not.toBe("allowed");
    });

    it("refuses a request the agent itself has just said", () => {
      const said = "Please create the contact";
      const state = overValues(said);
      const agentSentences = [...state.agentSentences, "Description: Please create the contact."];

      expect(reasonFor({ ...state, agentSentences }, said)).not.toBe("allowed");
    });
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
    ["Don't create this contact", "Okay"],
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

  describe("when the user's words may be the agent's own voice", () => {
    /** The agent greeted the user, read these values back, asked the save question and said the rest. */
    function afterAgentSaid(values: string, rest: string[], said: string): SaveGateState {
      return {
        ...afterReadBack(said),
        answersSaveQuestion: rest.length === 0,
        agentSentences: ["Okay, who is the contact?", values, SAVE_QUESTION, ...rest],
      };
    }
    const VALUES = "Here is what the form holds. Last name: Kovalenko.";

    // The recognizer can split an echo anywhere, so its last words may arrive alone.
    const questionWords = SAVE_QUESTION.split(" ");
    it.each(questionWords.map((_, start) => questionWords.slice(start).join(" ").replace("?", "")))(
      "refuses %j, the end of the save question",
      (echo) => {
        expect(reasonFor(afterAgentSaid(VALUES, [], echo), echo)).toBe("not_a_confirmation");
      },
    );

    it.each([
      ["save it", "Say save it when you are ready."],
      ["save", "Tell me to save the contact."],
    ])("refuses %j after the agent said %j", (said, sentence) => {
      expect(reasonFor(afterAgentSaid(VALUES, [sentence], said), said)).toBe("own_words");
    });

    it("does not let the agent's own 'save it' turn a yes to another question into a save", () => {
      const said = "Yes, save it";

      expect(
        reasonFor(afterAgentSaid(VALUES, ["Say save it, or is there a phone?"], said), said),
      ).toBe("other_question");
    });

    it.each([
      ["save it", "Description: Save it for May."],
      ["That's right", "Street: 5 Right Lane."],
      ["ok", "Description: Okay."],
      ["Okay", "Description: OK."],
      ["Okay", "Description: O.K."],
      ["O.K.", "Description: Okay."],
      // Names and words the recognizer writes as the word of consent they sound like.
      ["Right", "Last name: Wright."],
      ["That's right", "Last name: Cartwright."],
      ["Right", "Description: Write to her in May."],
      ["Sure", "Street: 5 Shore Road."],
      ["Do it", "Last name: DeWitt."],
      ["Do it", "Last name: De Witt."],
      ["Alright", "Description: All right."],
      ["Right", "Description: All right."],
      ["Right", "Description: Alright."],
      ["Alright", "Account: Al Wright."],
      ["Right", "Description: Rite of spring."],
      ["Sure", "Account: Shure."],
      ["Sure", "Last name: Schur."],
      ["Do it", "Last name: De Wit."],
      ["OK", "Account: O K Motors."],
    ])("refuses %j when the read-back holds %j", (said, value) => {
      expect(reasonFor(afterAgentSaid(`${VALUES} ${value}`, [], said), said)).toBe("own_words");
    });

    it.each([
      ["Yes, save it", "Description: Save the date for May."],
      ["Yes, that's right", "Street: 5 Right Lane."],
      ["Yes, that's right", "Last name: Wright."],
      ["Yes", "Last name: Wright."],
    ])("allows %j when only a part of it is in the read-back's %j", (said, value) => {
      expect(reasonFor(afterAgentSaid(`${VALUES} ${value}`, [], said), said)).toBe("allowed");
    });

    it.each(["shall I", "this contact", "contact", "create this contact"])(
      "allows a yes after %j, a piece of the question that came back first",
      (echo) => {
        const state = { ...afterAgentSaid(VALUES, [], "Yes") };
        state.userMessages = ["Create a contact called Anna Kovalenko", echo, "Yes"];

        expect(reasonFor(state, "Yes")).toBe("allowed");
      },
    );

    it.each(["I shall create this contact", "contact this"])(
      "refuses a yes after %j, the question's words in another order",
      (first) => {
        const state = { ...afterAgentSaid(VALUES, [], "Yes") };
        state.userMessages = ["Create a contact called Anna Kovalenko", first, "Yes"];

        expect(reasonFor(state, "Yes")).toBe("mixed_answers");
      },
    );

    it("allows a word the agent said only before the read-back", () => {
      expect(reasonFor(afterAgentSaid(VALUES, [], "Okay"), "Okay")).toBe("allowed");
    });

    it("allows other words of consent than the agent's own", () => {
      const state = afterAgentSaid(`${VALUES} Description: Save it for May.`, [], "Yes");

      expect(reasonFor(state, "Yes")).toBe("allowed");
    });

    it("allows an answer that repeats the question after a yes", () => {
      const said = "Yes, create this contact";

      expect(reasonFor(afterAgentSaid(VALUES, [], said), said)).toBe("allowed");
    });
  });

  // The tool's name is a contract with the model. Words of consent in a refusal would be spoken by
  // the agent, and then the check could not accept them from the user.
  it.each([
    ["no read-back was heard", { ...afterReadBack("Yes"), readBack: undefined }, "Yes"],
    ["the form changed since", { ...afterReadBack("Yes"), formVersion: 4 }, "Yes"],
    ["the answer was unclear", afterReadBack("Hmm, maybe"), "Hmm, maybe"],
    ["the quote was never said", afterReadBack("Hmm"), "Yes"],
    ["the quote is not the latest message", afterReadBack("Yes", "Hmm"), "Yes"],
    ["the user said no before the yes", afterReadBack("No", "Yes"), "Yes"],
    [
      "the yes may answer another question",
      { ...afterReadBack("Yes"), answersSaveQuestion: false },
      "Yes",
    ],
    [
      "the words may be the agent's own",
      { ...afterReadBack("Yes"), agentSentences: ["Hi!", "Description: Yes."] },
      "Yes",
    ],
  ])(
    "when %s, tells the model to ask through a new read-back and not for certain words",
    (_case, state: SaveGateState, quote) => {
      const decision = checkSave(state, quote);

      expect(decision.allowed).toBe(false);
      const message = decision.allowed ? "" : decision.message;
      expect(message).toContain("read_back");
      expect(message).not.toMatch(/\b(?:save it|yes|okay|go ahead)\b/i);
    },
  );
});
