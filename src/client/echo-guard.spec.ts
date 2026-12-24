import { describe, expect, it } from "vitest";

import { readBackSentence, savedRecordSentence } from "../server/agent/read-back.ts";
import { SAVE_QUESTION } from "../shared/agent-wording.ts";
import {
  ECHO_SPAN_MS,
  ECHO_TAIL_MS,
  interruptsAgent,
  isEcho,
  isShortAnswer,
  userWords,
  userWordsRecorded,
  withoutNextSentences,
  type AgentSpeech,
} from "./echo-guard.ts";

function speaking(sentence: string): AgentSpeech {
  return { speaking: sentence, ended: [] };
}

function ended(sentence: string, agoMs: number): AgentSpeech {
  return { speaking: undefined, ended: [{ text: sentence, agoMs }] };
}

describe("while the agent speaks", () => {
  it("takes the sentence itself for an echo, whatever its punctuation and apostrophes", () => {
    expect(isEcho("i’m entering Anna's name", speaking("I'm entering Anna's name."))).toBe(true);
  });

  it("takes the first words of the sentence for an echo, as an interim result brings them", () => {
    expect(isEcho("the contact", speaking("The contact is Anna Kovalenko"))).toBe(true);
  });

  it("lets a correction pass that repeats one of the agent's words", () => {
    expect(isEcho("no, Hanna Kovalenko", speaking("The contact is Anna Kovalenko"))).toBe(false);
  });

  it("lets a word pass that the sentence does not hold", () => {
    expect(isEcho("wait", speaking("I'm saving the contact now."))).toBe(false);
  });

  it("takes a result that spans the previous sentence and this one for an echo", () => {
    const agent: AgentSpeech = {
      speaking: "Now I'm opening a new contact form.",
      ended: [{ text: "I'm opening the Contacts list.", agoMs: 200 }],
    };

    expect(isEcho("the contacts list now I'm opening", agent)).toBe(true);
  });

  it.each([
    "yes create this contact",
    "okay create this contact",
    "sure create this contact",
    "no create this contact",
    "don't create this contact",
    "shall I create this contact yes",
  ])("lets the answer %j pass over the question it repeats", (answer) => {
    expect(isEcho(answer, speaking(SAVE_QUESTION))).toBe(false);
  });

  it("takes the agent's own 'okay' for an echo", () => {
    expect(isEcho("okay the contact", speaking("Okay, the contact is Anna Kovalenko"))).toBe(true);
  });

  it("does not count a sentence that ended long ago", () => {
    const agent: AgentSpeech = {
      speaking: "Now I'm opening a new contact form.",
      ended: [{ text: SAVE_QUESTION, agoMs: ECHO_TAIL_MS + 1 }],
    };

    expect(isEcho("create this contact", agent)).toBe(false);
  });
});

describe("right after a sentence ended", () => {
  it("takes the whole sentence for a late echo", () => {
    expect(isEcho("shall I create this contact", ended(SAVE_QUESTION, 500))).toBe(true);
  });

  it("lets a short answer pass that is made of the sentence's last words", () => {
    expect(isEcho("create this contact", ended(SAVE_QUESTION, 500))).toBe(false);
  });

  it.each(["create a new one", "open the existing one"])(
    "lets %j pass as the answer to a question that offers it",
    (answer) => {
      const question = "Should I open the existing one or create a new one?";

      expect(isEcho(answer, ended(question, 500))).toBe(false);
    },
  );

  it.each(["yes create this contact", "shall I create this contact with the phone number too"])(
    "lets %j pass: it holds the user's own words",
    (answer) => {
      expect(isEcho(answer, ended(SAVE_QUESTION, 500))).toBe(false);
    },
  );

  it("takes the spoken part of a cut-off sentence for an echo", () => {
    expect(isEcho("the contact is", ended("The contact is", 300))).toBe(true);
  });
});

describe("when one result spans several sentences", () => {
  const READ_BACK = readBackSentence({
    fields: {
      firstName: "Anna",
      lastName: "Kovalenko",
      emailAddress: "",
      phoneNumber: "",
      addressStreet: "",
      addressCity: "",
      addressState: "",
      addressPostalCode: "",
      addressCountry: "",
      description: "",
    },
    accounts: [],
  });
  /** Holds five words in a row of the read-back; the other half are the user's own. */
  const CORRECTION = "first name Anna last name Shevchenko with a V";
  const agent: AgentSpeech = {
    speaking: undefined,
    ended: [
      { text: "Okay.", agoMs: 6000 },
      { text: READ_BACK, agoMs: 2000 },
      { text: SAVE_QUESTION, agoMs: 500 },
    ],
  };

  it.each([
    "here is what the form holds first name Anna last name Kovalenko shall I create this contact",
    "first name Anna last name Kovalenko shall I create this contact",
    "first name Anna last name Kovalenko",
    "fist name Anna last name Kovalenko",
    "okay here is what the form holds first name Anna last name Kovalenko",
  ])("takes a read-back, however the recognizer split it, for a late echo: %j", (result) => {
    expect(isEcho(result, agent)).toBe(true);
  });

  it("takes the read-back with the start of the question for an echo while the question is spoken", () => {
    const asking: AgentSpeech = {
      speaking: SAVE_QUESTION,
      ended: [{ text: READ_BACK, agoMs: ECHO_TAIL_MS + 1 }],
    };

    expect(isEcho("name Anna last name Kovalenko shall I create this contact", asking)).toBe(true);
  });

  it.each([
    "create this contact",
    "save it",
    "okay",
    "okay save it",
    "first name Hanna last name Kovalenko",
    CORRECTION,
  ])("lets the answer %j pass", (answer) => {
    expect(isEcho(answer, agent)).toBe(false);
  });

  it("lets a correction pass that repeats a piece of the read-back while the question is spoken", () => {
    const asking: AgentSpeech = {
      speaking: SAVE_QUESTION,
      ended: [{ text: READ_BACK, agoMs: 2000 }],
    };

    expect(isEcho(CORRECTION, asking)).toBe(false);
  });

  it("lets the read-back's words pass once the tail of the question has passed", () => {
    const later: AgentSpeech = {
      speaking: undefined,
      ended: [
        { text: READ_BACK, agoMs: 3000 },
        { text: SAVE_QUESTION, agoMs: ECHO_TAIL_MS + 1 },
      ],
    };

    expect(isEcho("first name Anna last name Kovalenko", later)).toBe(false);
  });

  it("takes a piece of the read-back for an echo when the question after it was only shown", () => {
    const shown: AgentSpeech = {
      speaking: undefined,
      ended: [{ text: READ_BACK, agoMs: 500 }],
      shownAfter: true,
    };

    expect(isEcho("first name Anna last name Kovalenko", shown)).toBe(true);
    expect(isEcho("create this contact", shown)).toBe(false);
    expect(isEcho(CORRECTION, shown)).toBe(false);
  });

  it("does not count a sentence that ended too long ago for one result", () => {
    const later: AgentSpeech = {
      speaking: undefined,
      ended: [
        { text: READ_BACK, agoMs: ECHO_SPAN_MS + 1 },
        { text: SAVE_QUESTION, agoMs: 500 },
      ],
    };

    expect(isEcho("first name Anna last name Kovalenko", later)).toBe(false);
  });
});

describe("once the tail has passed", () => {
  it("lets the same words pass: the user may repeat the agent", () => {
    expect(isEcho("shall I create this contact", ended(SAVE_QUESTION, ECHO_TAIL_MS + 1))).toBe(
      false,
    );
  });
});

describe("when the agent has said nothing", () => {
  it("lets every result pass", () => {
    expect(isEcho("create a contact", { speaking: undefined, ended: [] })).toBe(false);
  });
});

// Results from a call on loudspeakers. The agent heard itself, stopped, and took its own words
// for the user's.
describe("when one result holds the agent's voice and the user's", () => {
  /** The voice was cut off, and the recognizer heard a little more than was reported. */
  function cutOff(text: string, whole: string): AgentSpeech {
    return { speaking: undefined, ended: [{ text, whole, agoMs: 0 }] };
  }
  const GREETING =
    "Hi! I can create a contact in the CRM for you while you watch. Who is the contact?";
  const READ_BACK = "Here is what the form holds. First name: Anna. Last name: Testenko.";

  it.each([
    {
      result:
        "High I can create a contact in the CRM for you while you watch who is the contact create a contact Anna",
      agent: ended(GREETING, 0),
      words: "create a contact Anna",
    },
    {
      result:
        "It sounds like something needs to change what would you like to update on the form no remove please Tesla",
      agent: ended(
        "It sounds like something needs to change. What would you like to update on the form?",
        0,
      ),
      words: "no remove please Tesla",
    },
    {
      result: "Here is what the form holds no no",
      agent: cutOff("Here is what the form holds. First", READ_BACK),
      words: "no no",
    },
    {
      result: "Here is what the Forum holds first name Anna last name chistenko no stop",
      agent: speaking(READ_BACK),
      words: "no stop",
    },
    {
      result:
        "Here's what the form holds first name Anna last name Testenko shall I create this contact no the email",
      agent: {
        speaking: SAVE_QUESTION,
        ended: [{ text: READ_BACK, agoMs: ECHO_TAIL_MS + 1 }],
      },
      words: "no the email",
    },
  ])("keeps only the user's part of $result", ({ result, agent, words }) => {
    expect(userWords(result, agent)).toBe(words);
  });

  // Sentences of the agent, not of a real call.
  it.each([
    ["shall I create this contact no", "no", SAVE_QUESTION],
    ["what is the last name Kovalenko", "Kovalenko", "What is the last name?"],
  ])("keeps a one-word answer after the whole question in %j", (result, answer, question) => {
    expect(userWords(result, ended(question, 300))).toBe(answer);
  });

  it.each([
    ["the phone is 1-555-0199 please change it", "1-555-0199 please change it"],
    ["the phone is +1 555 0199 please change it", "+1 555 0199 please change it"],
    ["the phone is +1 555 0199, please change it", "+1 555 0199, please change it"],
    ["The phone is +1 555 0199. Please change it.", "+1 555 0199. Please change it."],
  ])("does not split the number in %j", (result, words) => {
    expect(userWords(result, speaking("The phone is +1 555 0100, right?"))).toBe(words);
  });

  it.each([
    ["The extension is 555.", "The phone is 555 0100.", "555 0199 please change it"],
    ["The phone is 555.", "The phone is 555 0100.", "555 0199 please change it"],
    ["The home phone is 555 0100.", "The phone is 555.", "0199 please change it"],
    ["The phone is 555 0100.", "The work phone is 555.", "555 0199 please change it"],
  ])("compares a number with the sentence it repeats: %j, %j", (first, second, words) => {
    const agent: AgentSpeech = {
      speaking: undefined,
      ended: [
        { text: first, agoMs: 900 },
        { text: second, agoMs: 300 },
      ],
    };

    expect(userWords("the phone is 555 0199 please change it", agent)).toBe(words);
  });

  it("cuts off a number the agent said to its end, and keeps the one after it", () => {
    const agent = ended("The phone is 1 555 0100.", 300);

    expect(userWords("the phone is 1 555 0100 555 0199", agent)).toBe("555 0199");
  });

  it("lets a correction pass that goes on where an early interruption cut the agent off", () => {
    const correction = "first name Hanna last name Testenko";
    const agent = cutOff("First name", "First name: Anna. Last name: Testenko.");

    expect(userWords(correction, agent)).toBe(correction);
  });

  it.each([
    "no shall I create this contact okay",
    "don't shall I create this contact yes",
    "cancel shall I create this contact okay",
    "never shall I create this contact yes save it",
    "shall I please not create this contact okay",
    "never mind shall I create this contact okay",
    // "Email" is in the read-back, but not before the question.
    "email shall I create this contact yes",
  ])("sends all the words of %j to the model", (result) => {
    const sent = userWords(result, {
      speaking: undefined,
      ended: [
        { text: `${READ_BACK} Email: anna@example.com. Phone: 555 0100.`, agoMs: 2000 },
        { text: SAVE_QUESTION, agoMs: 300 },
      ],
    });

    expect(sent).toBe(result);
  });

  it("keeps a 'no' said before the question together with what follows it", () => {
    const result = "no shall I create this contact the email is wrong";

    expect(userWords(result, ended(SAVE_QUESTION, 300))).toBe(result);
  });

  it.each(["no shall I create this contact okay", "no shall I create this contact"])(
    "keeps the user's 'no' in %j though the read-back holds one too",
    (result) => {
      const agent: AgentSpeech = {
        speaking: undefined,
        ended: [
          { text: "Here is what the form holds. There is no phone number.", agoMs: 2000 },
          { text: SAVE_QUESTION, agoMs: 300 },
        ],
      };

      expect(userWords(result, agent)).toBe(result);
    },
  );

  it.each([
    ["There is no phone number. Shall I create this contact?", "there is no phone number shall I"],
    ["Okay. Shall I create this contact?", "okay shall I create this contact"],
  ])("still drops the agent's own answer word in the echo of %j", (sentence, echo) => {
    expect(userWords(echo, speaking(sentence))).toBe("");
  });

  it.each([
    ["Okay, Testenko it is. What is the email?", "okay chistenko it is what is the email"],
    ["No account matches Acme, so I left it empty.", "no a count matches Acme so I left it empty"],
  ])("drops the echo of %j though the word after its first is misheard", (sentence, echo) => {
    expect(userWords(echo, speaking(sentence))).toBe("");
    expect(interruptsAgent(echo.split(" ").slice(0, 2).join(" "), speaking(sentence))).toBe(false);
  });

  it.each(["there is no", "a no phone number"])(
    "takes the answer word in %j, from the middle of a sentence, for the agent's by one neighbour",
    (echo) => {
      expect(isEcho(echo, speaking("There is no phone number."))).toBe(true);
    },
  );

  it("drops the echo of a sentence that has just ended though the word after its first is misheard", () => {
    const agent: AgentSpeech = {
      speaking: "What is the email?",
      ended: [{ text: "Okay, Testenko it is.", agoMs: 300 }],
    };

    expect(userWords("okay chistenko it is what is the email", agent)).toBe("");
  });

  it("leaves an answer whole that shares only its first words with the question", () => {
    const question = "Should I open the existing one or create a new one?";
    const answer = "should I open the second one please";

    expect(userWords(answer, ended(question, 300))).toBe(answer);
  });

  it("still leaves the 'okay' after a question heard as the agent said it", () => {
    expect(userWords("shall I create this contact okay", ended(SAVE_QUESTION, 300))).toBe("okay");
  });

  it.each([
    ["I am opening the contact", "I am opening the", "I am opening the Contacts list."],
    ["I am updating the last", "I am updating the", "I am updating the last name."],
  ])("takes %j for an echo of a sentence cut off a word earlier", (result, text, whole) => {
    expect(userWords(result, cutOff(text, whole))).toBe("");
  });

  it("leaves a result whole that starts inside the read-back: it corrects it", () => {
    const correction = "last name Shevchenko with a V";

    expect(userWords(correction, speaking(READ_BACK))).toBe(correction);
  });

  it.each([
    ["Create a new one or open the existing one?", "create a new one"],
    ["The email is anna@example.com. Is that right?", "the email is hanna@example.com"],
  ])("leaves the answer to %j whole: a late echo would hold most of it", (question, answer) => {
    expect(userWords(answer, ended(question, 300))).toBe(answer);
  });

  it("leaves a result whole that the user began after a silence", () => {
    const repeated = "I am updating the form myself";

    expect(userWords(repeated, ended("I am updating the form.", ECHO_TAIL_MS + 1))).toBe(repeated);
  });
});

describe("when the first words of a result arrive while the agent speaks", () => {
  const agent = speaking("I am opening the Contacts list.");

  it.each(["I'm", "I'm opening", "hear", "a"])("does not stop the agent for %j", (words) => {
    expect(interruptsAgent(words, agent)).toBe(false);
  });

  it.each(["no", "nah", "incorrect", "stop", "wait", "cancel", "add a phone"])(
    "stops the agent for %j",
    (words) => {
      expect(interruptsAgent(words, agent)).toBe(true);
    },
  );

  it.each([
    "I'm changing the last name to chistenko okay",
    "changing the last name to testenko okay chistenko",
    "testenko okay chistenko",
  ])("does not stop the agent for %j, where its next sentence begins", (words) => {
    const changed: AgentSpeech = {
      speaking: "Okay, Testenko it is.",
      ended: [{ text: "I'm changing the last name to Testenko.", agoMs: 300 }],
    };

    expect(interruptsAgent(words, changed)).toBe(false);
  });

  it("does not stop the agent when a word is missing near the start of its sentence", () => {
    expect(interruptsAgent("okay it", speaking("Okay, Testenko it is."))).toBe(false);
  });

  it("stops the save for a 'no' with words of the sentence after the one that begins with it", () => {
    const saving: AgentSpeech = {
      speaking: "I'm saving the contact now.",
      ended: [{ text: "No problem.", agoMs: 400 }],
    };

    expect(interruptsAgent("no the contact", saving)).toBe(true);
  });

  it("hears a 'no' said over a sentence that begins with one, after the same word as there", () => {
    const saving: AgentSpeech = {
      ...speaking("No problem, I'm saving the contact now."),
      ended: [{ text: "I'm entering the email.", agoMs: 0 }],
    };
    const words = "I'm entering the email no problem I'm saving the contact no leave it empty";

    expect(interruptsAgent(words, saving)).toBe(true);
    expect(userWords(words, saving)).not.toBe("");
  });

  it.each(["no no", "no the contact", "saving the contact no"])(
    "stops the save for %j though the sentence itself begins with 'No'",
    (words) => {
      const saving = speaking("No problem, I'm saving the contact now.");

      expect(interruptsAgent(words, saving)).toBe(true);
      expect(userWords(words, saving)).not.toBe("");
    },
  );

  it("stops the agent for a lone 'okay' though an earlier sentence was that word", () => {
    const asking: AgentSpeech = {
      speaking: SAVE_QUESTION,
      ended: [{ text: "Okay.", agoMs: 4000 }],
    };

    expect(interruptsAgent("okay", asking)).toBe(true);
  });

  it("stops the save for a 'no' though an earlier sentence began with the word", () => {
    const saving: AgentSpeech = {
      speaking: "I'm saving the contact now.",
      ended: [{ text: "No problem.", agoMs: 4000 }],
    };

    expect(interruptsAgent("no", saving)).toBe(true);
  });

  it("hears a lone 'cannot' over a sentence with 'can'", () => {
    expect(interruptsAgent("cannot", speaking("I can save the contact now."))).toBe(true);
  });

  it("stops the save for a 'stop' though an earlier sentence held the word", () => {
    const saving: AgentSpeech = {
      speaking: "I'm saving the contact now.",
      ended: [{ text: "The company is Quick Stop Foods.", agoMs: 4000 }],
    };

    expect(interruptsAgent("stop", saving)).toBe(true);
    expect(userWords("stop", saving)).toBe("stop");
  });
});

// A recording begins a moment before the browser heard the first word.
describe("when the text comes from a recording", () => {
  const agent = ended("Here is what the form holds. First name: Anna. Last name: Testenko.", 0);

  it("drops the end of the agent's sentence, which the browser did not hear", () => {
    const recorded = "Name: Anna. Last name: Testenko. The email is anna.testenko@example.com.";

    expect(userWordsRecorded(recorded, "a male is on dot testenko@example.com", agent)).toBe(
      "The email is anna.testenko@example.com.",
    );
  });

  it("keeps a correction in the agent's words, which the browser heard too", () => {
    const recorded = "Last name Shevchenko.";

    expect(userWordsRecorded(recorded, "last name chef chenko", agent)).toBe(recorded);
  });

  it("drops the end of the agent's sentence when a name in it was misheard", () => {
    const agent = ended(
      "Here is what the form holds. First name: Tetiana. Last name: Testenko.",
      0,
    );
    const recorded = "form holds. First name Tishiana. Add a phone number";

    expect(userWordsRecorded(recorded, "add a phone number", agent)).toBe("Add a phone number");
  });

  it.each([
    ["heard most of it too", "great a new one"],
    ["misheard most of it", "great an you one"],
  ])("keeps an answer made of the agent's words only when the browser %s", (_title, heard) => {
    const question = ended("Should I open the existing one or create a new one?", 300);

    expect(userWordsRecorded("Create a new one.", heard, question)).toBe("Create a new one.");
  });

  it("keeps a first word that the agent said too and the browser misheard", () => {
    expect(userWordsRecorded("Testenko is wrong.", "destiny is wrong", agent)).toBe(
      "Testenko is wrong.",
    );
  });

  it.each([
    ["don't save it", "Save it."],
    ["no shall I create this contact okay", "Shall I create this contact? Okay."],
    ["hold on save it", "Save it."],
    ["change the email save it", "Save it."],
    ["no change the last name", "Change the last name."],
    ["don't use that email address", "Use that email address."],
    ["nah save it", "Yeah, save it."],
    ["you cannot save it", "You can save it."],
    ["incorrect save it", "Correct, save it."],
    ["Yes, save it?", "Yes, save it."],
    ["create the contact?", "Create the contact."],
    ["create the contact but change the phone", "Create the contact."],
  ])(
    "keeps the browser's %j when the recording lost a refusal, a question or what stood before the permission",
    (heard, recorded) => {
      expect(userWordsRecorded(recorded, heard, ended(SAVE_QUESTION, 300))).toBe(heard);
    },
  );

  it.each([
    ["yes create a new one but change the email", "Yes, create a new one."],
    ["create a new one?", "Create a new one."],
  ])("keeps the browser's %j after a warning of a similar contact", (heard, recorded) => {
    const agent = { ...ended(SAVE_QUESTION, 300), knowsSimilar: true };

    expect(userWordsRecorded(recorded, heard, agent)).toBe(heard);
  });

  it.each([
    { heard: "please create the contact Anna", known: 4, recorded: "Please create the contact." },
    { heard: "here is", known: 0, recorded: "Yes." },
  ])("keeps $heard when the recording holds only a permission", ({ heard, known, recorded }) => {
    const agent = speaking("Here is what the form holds. First name: Anna.");

    expect(userWordsRecorded(recorded, heard, agent, known)).toBe(heard);
  });

  it("keeps words after a permission that open a sentence the agent had ended before it", () => {
    const heard = "yes save it without email";
    const agent: AgentSpeech = {
      speaking: "I'm saving the contact.",
      ended: [{ text: "Without email I can save it.", agoMs: 4000 }],
    };

    expect(userWordsRecorded("Yes, save it.", heard, agent, 3)).toBe(heard);
  });

  it("takes the recording's words when both hold a request", () => {
    const heard = "please create the contact";

    expect(userWordsRecorded("Save it.", heard, ended(SAVE_QUESTION, 300))).toBe("Save it.");
  });

  it("takes the recording's permission when the browser misheard a word of it", () => {
    const agent = ended(SAVE_QUESTION, 300);

    expect(userWordsRecorded("Yes, save it.", "yes safe it", agent)).toBe("Yes, save it.");
  });

  it("cuts nothing for a sentence that ended before the recording", () => {
    const agent = ended("First name: Anna. Last name: Testenko.", 8000);

    expect(userWordsRecorded("First name Hanna.", "fist aim Hanna", agent)).toBe(
      "First name Hanna.",
    );
  });

  it("finds nothing of the user's when it holds only the agent's voice", () => {
    expect(
      userWordsRecorded("Shall I create this contact?", "Charlotte", ended(SAVE_QUESTION, 300)),
    ).toBe("");
  });
});

describe("when the user answers", () => {
  it.each(["yes", "No.", "okay yes", "yes please", "stop"])(
    "takes %j for a short answer",
    (words) => {
      expect(isShortAnswer(words)).toBe(true);
    },
  );

  it.each(["Anna", "no the email", "no Testenko", "Kovalenko Hanna"])(
    "does not take %j for one",
    (words) => {
      expect(isShortAnswer(words)).toBe(false);
    },
  );
});

describe("when a phone number is corrected over the agent's voice", () => {
  it("keeps the whole number when the agent's went on with a 1", () => {
    const correction = "555 2 please change it";

    expect(userWords(`the phone is ${correction}`, speaking("The phone is 555 1 0199."))).toBe(
      correction,
    );
  });

  it.each([
    "+1 555 - 0199 please change it",
    "+1 555.0199 please change it",
    "+1 555/0199 please change it",
  ])("keeps the whole number of %j", (correction) => {
    const readBack = speaking("The phone is +1 555 0100, right?");

    expect(userWords(`the phone is ${correction}`, readBack)).toBe(correction);
  });
});

// What the recognizer made of the agent's voice in a call on speakers; the names are changed.
describe("when the recognizer misheard names in the agent's voice", () => {
  const VALUES =
    "Here is what the form holds. First name: Tetiana. Last name: Testenko. Email: tetiana.testenko@example.com.";
  const afterQuestion: AgentSpeech = {
    speaking: undefined,
    ended: [
      { text: VALUES, agoMs: 2000 },
      { text: SAVE_QUESTION, agoMs: 0 },
    ],
  };
  const cutOffAtEmail: AgentSpeech = {
    speaking: undefined,
    ended: [
      {
        text: "Here is what the form holds. First name: Tetiana. Last name: Testenko. Email:",
        whole: VALUES,
        agoMs: 0,
      },
    ],
  };

  it("keeps only the answer after a read-back heard from its middle on", () => {
    const result =
      "First name: Tishiana, Last name: Testenko, Email: tatiana.testenko@example.com. Shall I create this contact? Yes, please.";

    expect(userWords(result, afterQuestion)).toBe("Yes, please.");
  });

  it("drops two sentences of the agent that hold the name", () => {
    const agent: AgentSpeech = {
      speaking: "I have opened Tetiana Testenko's record.",
      ended: [{ text: "I'm opening Tetiana's record.", agoMs: 200 }],
    };

    expect(
      userWords("I am opening Tishiana's record. I have opened Tishiana Testenka's record.", agent),
    ).toBe("");
  });

  it("keeps only the yes after a value that was misheard", () => {
    expect(userWords("tatyana.testenko at example yes please", cutOffAtEmail)).toBe("yes please");
  });

  it("keeps a correction to a short name one letter away from the agent's", () => {
    expect(userWords("and the last name is Kim", speaking("So the last name is Tim."))).toBe("Kim");
  });

  it("keeps only the answer after a read-back that came back with a wrong word", () => {
    const agent: AgentSpeech = {
      speaking: undefined,
      ended: [
        {
          text: "Here is what the form holds. First name: Anna. Last name: Savitsky. Phone: 555 0100.",
          agoMs: 2000,
        },
        { text: SAVE_QUESTION, agoMs: 0 },
      ],
    };
    const result =
      "here is what the form told a first name Anna last name Savitsky phone 555 0100 yes and add a phone";

    expect(userWords(result, agent)).toBe("yes and add a phone");
  });

  it("does not stop the agent for a name in the part of a sentence it did not get to", () => {
    const agent: AgentSpeech = {
      speaking: undefined,
      ended: [{ text: "I've saved", whole: "I've saved Yaroslav Kozlenko.", agoMs: 0 }],
    };

    expect(interruptsAgent("I've saved cherry cossack", agent)).toBe(false);
  });

  it("does not stop the agent for its own number in words", () => {
    expect(
      interruptsAgent("the number is five five five", speaking("The number is 555 0100.")),
    ).toBe(false);
  });

  it("does not stop the agent for its own name, misheard", () => {
    expect(interruptsAgent("Tishiana Testenka", speaking(VALUES))).toBe(false);
  });

  it.each([
    "first name Tatiana last name Testenko",
    "the email is tatiana.testenko@example.com",
    "Tatiana Testenko",
    "Tatiana",
    "no first name Tatiana",
    "last name Testenka",
  ])("keeps %j, which can correct a name", (correction) => {
    expect(userWords(correction, cutOffAtEmail)).toBe(correction);
  });

  it.each([
    "first name Tatiana last name Testenko yes create it",
    "first name Tatiana last name Testenko yes",
    "last name Testenko email tatiana.testenko@example.com yes create it",
    "tatiana.testenko@example.com yes and add a phone",
  ])("does not leave only the permission of %j after the question", (said) => {
    expect(userWords(said, afterQuestion)).toBe(said);
  });

  it("keeps a corrected phone number", () => {
    const said = "last name Testenko phone is 555 0199 yes";
    const agent = speaking("Here is what the form holds. Last name: Testenko. Phone: 555 0100.");

    expect(userWords(said, agent)).toContain("555 0199");
  });
});

describe("when the user asks for the save over the agent's question", () => {
  const agent: AgentSpeech = {
    speaking: SAVE_QUESTION,
    ended: [{ text: "Here is what the form holds. Last name: Testenko.", agoMs: 200 }],
  };

  it.each([
    "please create this contact",
    "please create the contact",
    "you can create this contact",
    "can you create the contact",
  ])("stops the agent for %j and keeps it whole", (request) => {
    expect(interruptsAgent(request, agent)).toBe(true);
    expect(userWords(request, agent)).toBe(request);
  });

  it("keeps a request made of the agent's words when they are in another order", () => {
    const request = "can you create the contact";

    expect(userWords(request, speaking("I will create the contact for you."))).toBe(request);
  });

  it("drops the agent's offer when its end came back twice", () => {
    const heard = "I can create a contact for you create a contact";

    expect(userWords(heard, speaking("I can create a contact for you."))).toBe("");
  });

  it.each(["shall I create this contact", "create this contact", "create the contact"])(
    "still takes %j for the question's echo",
    (echo) => {
      expect(interruptsAgent(echo, agent)).toBe(false);
      expect(userWords(echo, agent)).toBe("");
    },
  );
});

// The agent stopped itself three times in a real call: its own sentence came back with the name
// written as other words.
describe("when the agent hears its own sentence with a name in it", () => {
  const SAVED = "I've saved Yaroslav Kozlenko with the email you gave me.";

  it.each([
    "I've saved your slave",
    "I have saved Jerry's love cause lenko",
    "I've saved Yara slav Cossack",
  ])("does not stop for %j", (heard) => {
    expect(interruptsAgent(heard, speaking(SAVED))).toBe(false);
  });

  it.each([
    { firstName: "Yaroslav", lastName: "Kozlenko", heard: "I've saved Jerry's love cause lenko" },
    { firstName: "", lastName: "Kozlenko", heard: "I've saved cherry cossack" },
    { firstName: "Anna", lastName: "Testenko", heard: "I've saved Anna test and" },
  ])("does not stop the news of a save for $heard", ({ firstName, lastName, heard }) => {
    const news = savedRecordSentence({
      fields: {
        firstName,
        lastName,
        emailAddress: "",
        phoneNumber: "",
        addressStreet: "",
        addressCity: "",
        addressState: "",
        addressPostalCode: "",
        addressCountry: "",
        description: "",
      },
      accounts: [],
    });

    expect(interruptsAgent(heard, speaking(news))).toBe(false);
    expect(userWords(heard, speaking(news))).toBe("");
  });

  it("does not stop for a sentence that begins with the name", () => {
    expect(interruptsAgent("cherry cossack", speaking("Yaroslav Kozlenko is saved."))).toBe(false);
  });

  it("takes the beginning alone for its echo, whatever the name became", () => {
    expect(userWords("I've saved cherry cossack", speaking(SAVED))).toBe("");
  });

  it("takes the whole sentence for its echo", () => {
    expect(userWords("I've saved cherry cossack with the email", speaking(SAVED))).toBe("");
  });

  it.each([
    ["I've saved cherry cossack no wait", SAVED],
    ["change the phone", SAVED],
    ["add a phone number", "Yaroslav Kozlenko is saved."],
    ["I've saved cherry cossack with change the phone", SAVED],
  ])("still stops for the user in %j", (heard, sentence) => {
    expect(interruptsAgent(heard, speaking(sentence))).toBe(true);
  });
});

describe("when the user begins where a name of the agent's would come", () => {
  const VALUES = "Here is what the form holds. First name: Tetiana. Last name: Testenko.";

  it.each([
    [
      "here is what the form holds first name please create the contact",
      "please create the contact",
    ],
    ["here is what the form holds first name create the contact", "create the contact"],
    ["here is what the form holds first name Tetiana change the last name", "change the last name"],
    ["here is what the form holds first name Tetiana create the contact", "create the contact"],
    ["here is what the form holds first name Tetiana hold on", "hold on"],
    ["here is what the form holds first name Tetiana add a phone number", "add a phone number"],
  ])("keeps the user's part of %j", (heard, own) => {
    expect(userWords(heard, speaking(VALUES))).toBe(own);
  });

  it.each([
    ["Savitsky", "save it"],
    ["Savchenko", "save"],
    ["Kolisnyk", "call is Nick"],
    ["Adamenko", "add a menko"],
    ["Holovaty", "hold of"],
  ])("takes the name %s for the agent's when it was heard as %j", (name, heard) => {
    const agent = speaking(`Here is what the form holds. First name: Anna. Last name: ${name}.`);
    const result = `here is what the form holds first name Anna last name ${heard}`;

    expect(userWords(result, agent)).toBe("");
  });

  it("takes the second word of a name for the agent's though the first was misheard too", () => {
    const agent = speaking("Here is what the form holds. Account: Testenko Savitsky.");

    expect(userWords("here is what the form holds account Testenka save it", agent)).toBe("");
  });

  it("takes a name for the agent's though the word before its label was misheard", () => {
    const agent = speaking("Here is what the form holds. First name: Anna. Last name: Savitsky.");
    const heard = "here is what the form holds first name Anna las name save it";

    expect(userWords(heard, agent)).toBe("");
  });

  it.each([
    ["first name Tetiana save it", "save it"],
    ["first name Tetiana last name Testenko hold on", "hold on"],
  ])("keeps the user's part of %j though the email holds the name too", (heard, own) => {
    const agent = speaking(`${VALUES} Email: tetiana.testenko@example.com.`);

    expect(userWords(`here is what the form holds ${heard}`, agent)).toBe(own);
  });

  it("takes a name without a capital for the agent's", () => {
    const agent = speaking("Here is what the form holds. First name: Anna. Last name: de Savitt.");
    const heard = "here is what the form holds first name Anna last name the save it";

    expect(userWords(heard, agent)).toBe("");
  });

  it("does not take one new word after an 'add' for a request", () => {
    const heard = "here is what the form holds first name Tetiana add the last name";

    expect(userWords(heard, speaking(VALUES))).toBe("");
  });

  it("still takes a misheard name at the end for the agent's", () => {
    const heard = "here is what the form holds first name Tetiana last name test tank oh";

    expect(userWords(heard, speaking(VALUES))).toBe("");
  });

  it("stops the agent for a request there", () => {
    const heard = "here is what the form holds first name please create the contact";

    expect(interruptsAgent(userWords(heard, speaking(VALUES)), speaking(VALUES))).toBe(true);
  });
});

describe("when a recording ends with the agent's next sentence", () => {
  it.each([
    ["Tatiana. Shall I create this contact?", "Tatiana.", SAVE_QUESTION],
    ["Tatiana. Shall I", "Tatiana.", SAVE_QUESTION],
    ["Shall I create this contact?", "", SAVE_QUESTION],
    ["Please create this contact", "Please create this contact", SAVE_QUESTION],
    ["Tatiana. I am saving Tishiana", "Tatiana.", "I'm saving Tetiana now."],
    ["Add a phone.", "Add a phone.", "Phone is empty."],
  ])("takes %j for %j before %j", (recorded, own, next) => {
    expect(withoutNextSentences(recorded, [next])).toBe(own);
  });
});

describe("when the user corrects a value and agrees at once", () => {
  const VALUES = "Here is what the form holds. First name: Anna. Last name: Testenko. City: Odesa.";

  it.each([
    { said: "create a new contact", agent: speaking(SAVE_QUESTION) },
    {
      said: "create a new one",
      agent: speaking("The CRM already has one more contact named Anna."),
    },
  ])("lets $said stop the agent after a warning of a similar contact", ({ said, agent }) => {
    const told = { ...agent, knowsSimilar: true };

    expect(isEcho(said, told)).toBe(false);
    expect(interruptsAgent(said, told)).toBe(true);
  });

  it.each([
    { sentence: SAVE_QUESTION, echo: "shall I create this contact" },
    {
      sentence: "Here is what the form holds. First name: Anna. Last name: Testenko.",
      echo: "here is what the form holds first name Anna last name",
    },
  ])("keeps 'create a new contact' that follows $echo in one result", ({ sentence, echo }) => {
    const agent = { ...speaking(sentence), knowsSimilar: true };

    expect(userWords(`${echo} create a new contact`, agent)).toBe("create a new contact");
  });

  it.each(["and one more", "and 1 more"])("takes %j over the warning for its count", (echo) => {
    const agent = speaking("The CRM already has a contact named Anna Testenko, and 1 more.");

    expect(isEcho(echo, agent)).toBe(true);
  });

  it("keeps a request that follows the end of the warning about several", () => {
    const warning = speaking("The CRM already has a contact named Anna Testenko, and 1 more.");
    const agent = { ...warning, knowsSimilar: true };

    expect(isEcho("and 1 more create a new one", agent)).toBe(false);
  });

  it("cuts the warning about several off the answer when its count is a word", () => {
    const agent = ended("The CRM already has a contact named Anna Testenko, and 1 more.", 300);

    expect(
      userWords("the CRM already has a contact named Anna Testenko and one more yes", agent),
    ).toBe("yes");
  });

  it("lets 'one second' stop the agent while it reads a number with a 1", () => {
    expect(interruptsAgent("hold on one second", speaking("Phone: +1 555 0199."))).toBe(true);
  });

  it("cuts a warning whose name the browser misheard off the answer", () => {
    const warning = "The CRM already has a contact named Anna Testenko.";
    const agent = { ...ended(warning, 300), knowsSimilar: true };

    expect(
      userWords("the CRM already has a contact named Anna Testanko yes create a new one", agent),
    ).toBe("yes create a new one");
  });

  it("keeps the correction before 'create a new one' after a warning of a similar contact", () => {
    const said = "so the last name is Testenka create a new one";
    const agent = { ...ended("So the last name is Testenko.", 300), knowsSimilar: true };

    expect(userWords(said, agent)).toBe(said);
  });

  it.each(["last name Testenka yes", "city Odense yes"])("keeps the correction in %j", (said) => {
    expect(userWords(said, speaking(VALUES))).toBe(said);
  });

  it.each([
    ["so the last name is Testenka yes", "So the last name is Testenko, right?"],
    ["so the last name is Testenka please create the contact", "So the last name is Testenko."],
    ["adding Olga Testenka yes", "Adding Olha Testenko now."],
    ["Testenko yes", "Is the last name Testenko?"],
  ])("keeps all of %j over %j", (said, sentence) => {
    expect(userWords(said, speaking(sentence))).toBe(said);
  });

  it("keeps a correction before a yes when it cut the agent's question off", () => {
    const said = "the last name is Testenka yes";
    const agent: AgentSpeech = {
      speaking: undefined,
      ended: [
        {
          text: "The last name is Testenko,",
          whole: "The last name is Testenko, right?",
          agoMs: 0,
        },
      ],
    };

    expect(userWords(said, agent)).toBe(said);
  });

  it("keeps a correction before a request to create the contact", () => {
    const said = "last name Testenka please create the contact";

    expect(userWords(said, speaking(VALUES))).toBe(said);
  });

  it("keeps a name in front of a yes that was corrected to another one the agent said", () => {
    const said = "last name Anna yes and add a phone";

    expect(userWords(said, speaking(VALUES))).toBe(said);
  });

  it("keeps a correction in the agent's own sentence before that request", () => {
    const said = "the last name is Testenka I already checked it please create the contact";

    expect(userWords(said, speaking("The last name is Testenko, right?"))).toBe(said);
  });

  it("keeps a request with a 'please' made of the agent's words", () => {
    expect(userWords("the last name please", speaking(VALUES))).toBe("the last name please");
  });

  it("does not take an 'incorrect' for the agent's 'correct'", () => {
    const said = "the last name is incorrect";

    expect(userWords(said, speaking("I think the last name is correct."))).toBe(said);
  });

  it("does not take one number for another", () => {
    const said = "and the phone number is 5550199";

    expect(userWords(said, speaking("So the phone number is 5550100."))).toBe("5550199");
  });

  it("does not expect words of a cut-off sentence that come after an address", () => {
    const agent: AgentSpeech = {
      speaking: "One moment.",
      ended: [
        {
          text: "Email: anna.testenko@example.com.",
          whole: "Email: anna.testenko@example.com. City: Odesa. Phone: 555 0100.",
          agoMs: 500,
        },
      ],
    };

    expect(isEcho("phone 555 0100", agent)).toBe(false);
  });

  it("still cuts the agent's voice off before a yes when it holds several values", () => {
    const heard = "first name Anna last name Testenka city yes";

    expect(userWords(heard, speaking(VALUES))).toBe("yes");
  });
});

describe("when the agent's question comes back with other first words", () => {
  const QUESTION = "Shall I create this contact?";

  it.each(["so create this contact", "well I create this contact", "just create this contact"])(
    "takes %j for its echo",
    (heard) => {
      expect(userWords(heard, speaking(QUESTION))).toBe("");
      expect(interruptsAgent(heard, speaking(QUESTION))).toBe(false);
    },
  );

  it.each(["please create this contact", "yes create this contact", "great create this contact"])(
    "takes %j for the user's",
    (said) => {
      expect(userWords(said, speaking(QUESTION))).toBe(said);
    },
  );
});
