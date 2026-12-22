import { describe, expect, it } from "vitest";

import { readBackSentence, SAVE_QUESTION } from "../server/agent/read-back.ts";
import { ECHO_SPAN_MS, ECHO_TAIL_MS, isEcho, type AgentSpeech } from "./echo-guard.ts";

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
