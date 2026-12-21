import { describe, expect, it } from "vitest";

import { ECHO_TAIL_MS, isEcho, type AgentSpeech } from "./echo-guard.ts";

function speaking(sentence: string): AgentSpeech {
  return { speaking: sentence, ended: undefined };
}

function ended(sentence: string, agoMs: number): AgentSpeech {
  return { speaking: undefined, ended: { text: sentence, agoMs } };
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
      ended: { text: "I'm opening the Contacts list.", agoMs: 200 },
    };

    expect(isEcho("the contacts list now I'm opening", agent)).toBe(true);
  });

  it("does not count a sentence that ended long ago", () => {
    const agent: AgentSpeech = {
      speaking: "Now I'm opening a new contact form.",
      ended: { text: "Shall I save it?", agoMs: ECHO_TAIL_MS + 1 },
    };

    expect(isEcho("save it", agent)).toBe(false);
  });
});

describe("right after a sentence ended", () => {
  it("takes the whole sentence for a late echo", () => {
    expect(isEcho("shall I save it", ended("Shall I save it?", 500))).toBe(true);
  });

  it("lets a short answer pass that is made of the sentence's last words", () => {
    expect(isEcho("save it", ended("Shall I save it?", 500))).toBe(false);
  });

  it("lets an answer with other words pass", () => {
    expect(isEcho("yes save it", ended("Shall I save it?", 500))).toBe(false);
  });

  it("takes the spoken part of a cut-off sentence for an echo", () => {
    expect(isEcho("the contact is", ended("The contact is", 300))).toBe(true);
  });
});

describe("once the tail has passed", () => {
  it("lets the same words pass: the user may repeat the agent", () => {
    expect(isEcho("shall I save it", ended("Shall I save it?", ECHO_TAIL_MS + 1))).toBe(false);
  });
});

describe("when the agent has said nothing", () => {
  it("lets every result pass", () => {
    expect(isEcho("create a contact", { speaking: undefined, ended: undefined })).toBe(false);
  });
});
