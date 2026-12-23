import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ClientMessage } from "../server/protocol.ts";
import type { Speaker } from "./speaker.ts";
import type { Transcript, TranscriptLine } from "./transcript.ts";
import { VoiceInput } from "./voice-input.ts";

const QUESTION = "The last name is Testenko.";
const LATER_QUESTION = "Shall I create this contact?";
/** Longer than the page takes to send what the user said. */
const DONE_MS = 2000;

let sent: ClientMessage[];
let lines: { text: string; removed: boolean }[];
let voice: VoiceInput;
let speaker: { speaking: boolean; current: string | undefined };

beforeEach(() => {
  vi.useFakeTimers();
  sent = [];
  lines = [];
  const transcript = {
    add: (_kind: string, text: string) => {
      const line = { text, removed: false };
      lines.push(line);
      return {
        setText: (next: string) => {
          line.text = next;
        },
        setPending: () => undefined,
        remove: () => {
          line.removed = true;
        },
      } as unknown as TranscriptLine;
    },
  } as unknown as Transcript;
  speaker = { speaking: false, current: undefined };
  voice = new VoiceInput({
    speaker: speaker as unknown as Speaker,
    transcript,
    listening: () => true,
    interrupt: () => undefined,
    send: (message) => {
      sent.push(message);
    },
  });
});

afterEach(() => {
  vi.useRealTimers();
});

function userTexts(): string[] {
  vi.advanceTimersByTime(DONE_MS);
  return sent.flatMap((message) => (message.type === "user_text" ? [message.text] : []));
}

function agentSaid(text: string): void {
  voice.sentenceEnded(text, text);
}

describe("Given the recognizer ends its results long after the words were heard", () => {
  it("drops two late echoes that become final together", () => {
    const heardAt = performance.now();
    agentSaid(QUESTION);
    agentSaid(LATER_QUESTION);
    vi.advanceTimersByTime(3000);

    voice.final("the last name is Testenko", heardAt);
    voice.final("shall I create this contact", heardAt);

    expect(userTexts()).toEqual([]);
  });

  it("removes a line when its next version is one word that can be the agent's", () => {
    speaker.speaking = true;
    speaker.current = LATER_QUESTION;
    voice.interim("add a phone", performance.now());

    voice.interim("add", performance.now());

    expect(lines).toEqual([{ text: "add a phone", removed: true }]);
  });

  it("sends what the user began after a silence, though earlier words were never final", () => {
    voice.interim("so", performance.now());
    agentSaid(QUESTION);
    vi.advanceTimersByTime(5000);

    voice.interim("the last name is", performance.now());
    voice.final("the last name is Testenko", performance.now());

    expect(userTexts()).toEqual(["the last name is Testenko"]);
  });

  it("measures from the first version of the words, not from the last", () => {
    const heardAt = performance.now();
    agentSaid(LATER_QUESTION);
    voice.interim("shall I", heardAt);
    vi.advanceTimersByTime(3000);

    voice.interim("shall I create", heardAt);
    voice.final("shall I create this contact", heardAt);

    expect(userTexts()).toEqual([]);
  });
});

describe("Given a sentence of the agent that was cut off", () => {
  it("counts the words the voice got further than the part that was reported", () => {
    voice.sentenceEnded("I am updating the", "I am updating the last name.");

    voice.final("I am updating the last", performance.now());

    expect(userTexts()).toEqual([]);
  });

  it("sends an answer that follows them", () => {
    voice.sentenceEnded("Here is what", "Here is what the form holds.");

    voice.final("here is what the form no stop", performance.now());

    expect(userTexts()).toEqual(["no stop"]);
  });
});

describe("Given the user began to speak before the agent did", () => {
  const SENTENCE = "I can create a contact for you.";

  function agentBegins(text: string): void {
    speaker.speaking = true;
    speaker.current = text;
  }

  it("sends words the agent then repeats, and keeps their line meanwhile", () => {
    const heardAt = performance.now();
    voice.interim("create a contact", heardAt);
    agentBegins(SENTENCE);

    voice.interim("create a contact", heardAt);

    expect(lines).toEqual([{ text: "create a contact", removed: false }]);

    voice.final("Create a contact.", heardAt);

    expect(userTexts()).toEqual(["Create a contact."]);
  });

  it("sends them when the agent's sentence has ended before they are final", () => {
    const heardAt = performance.now();
    voice.interim("the last name is Testenko", heardAt);
    agentSaid(QUESTION);

    voice.final("the last name is Testenko", heardAt);

    expect(userTexts()).toEqual(["the last name is Testenko"]);
  });

  it("sends each part when the recognizer ends them one by one", () => {
    const heardAt = performance.now();
    voice.interim("create a contact for you", heardAt);
    agentBegins(SENTENCE);

    voice.final("create a contact", heardAt);
    voice.final("for you", heardAt);

    expect(userTexts()).toEqual(["create a contact", "for you"]);
  });

  it("drops the echo that follows them in the same result", () => {
    const heardAt = performance.now();
    voice.interim("create a contact", heardAt);
    agentBegins(SENTENCE);

    voice.final("create a contact I can create a contact for you", heardAt);

    expect(userTexts()).toEqual(["create a contact"]);
  });

  it.each([
    ["save it", "You can change the last name or the phone.", "save it but change the last name"],
    ["save it", "No problem, I'm saving the contact.", "save it no"],
    ["save it", QUESTION, "save it the last name is Testenkova"],
    ["I want to create a", SENTENCE, "I want to create a contact"],
    ["the last name is test", QUESTION, "the last name is Testenko"],
  ])("sends all they go on to say: %j over %j", (begun, sentence, result) => {
    const heardAt = performance.now();
    voice.interim(begun, heardAt);
    agentBegins(sentence);

    voice.final(result, heardAt);

    expect(userTexts()).toEqual([result]);
  });

  it("drops an echo that begins like words of theirs the recognizer has replaced", () => {
    const heardAt = performance.now();
    voice.interim("the last name", heardAt);
    agentBegins(QUESTION);
    voice.interim("is Testenko", heardAt);

    voice.final("the last name is Testenko", heardAt);

    expect(userTexts()).toEqual([]);
  });

  it.each([
    [
      "the recognizer ended its run",
      () => {
        voice.runEnded();
      },
    ],
    [
      "a new call began",
      () => {
        voice.reset();
      },
    ],
    [
      "other words became final",
      () => {
        voice.final("for you", performance.now());
      },
    ],
  ])("drops an echo of the same words after %s", (_, forget) => {
    voice.interim("create a contact", performance.now());
    agentBegins(SENTENCE);
    forget();

    voice.final("create a contact", performance.now());

    expect(userTexts()).toEqual([]);
  });

  it("drops an echo that begins after one stray word", () => {
    const heardAt = performance.now();
    voice.interim("so", heardAt);
    agentBegins(LATER_QUESTION);

    voice.final("so shall I create this contact", heardAt);

    expect(userTexts()).toEqual([]);
  });

  it("drops an echo of the same words once theirs were taken back", () => {
    voice.interim("create a contact", performance.now());
    voice.interim("", performance.now());
    agentBegins(SENTENCE);

    voice.final("create a contact", performance.now());

    expect(userTexts()).toEqual([]);
  });
});
