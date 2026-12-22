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
/** The recordings asked for: from when, and what answers them. None are made while undefined. */
let recordings: { from: number; answer: (text: string) => void }[] | undefined;
let speaker: { speaking: boolean; current: string | undefined };

beforeEach(() => {
  vi.useFakeTimers();
  sent = [];
  lines = [];
  recordings = undefined;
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
    recordedText: (from) =>
      recordings === undefined
        ? undefined
        : new Promise((resolve) => {
            recordings?.push({ from, answer: resolve });
          }),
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

/** The words the server got, and "stop" for each time the agent was told to wait. */
function wordsAndStops(): string[] {
  return sent.flatMap((message) => {
    if (message.type === "user_text") {
      return [message.text];
    }
    return message.type === "interrupt" ? ["stop"] : [];
  });
}

/** The user says it and is done. */
function userSays(text: string): void {
  voice.final(text, performance.now());
  vi.advanceTimersByTime(DONE_MS);
}

describe("Given what the user says is written down from a recording", () => {
  beforeEach(() => {
    recordings = [];
  });

  it("stops the agent again when a permission arrives and its correction still waits", async () => {
    userSays("yes save it");
    userSays("no wait the last name is wrong");
    expect(wordsAndStops()).toEqual([]);

    recordings?.[0]?.answer("Yes, save it.");
    await vi.advanceTimersByTimeAsync(0);

    expect(wordsAndStops()).toEqual(["Yes, save it.", "stop"]);
  });

  it("stops the agent for a correction after a typed permission", () => {
    voice.sendTyped("Yes, save it.");
    vi.advanceTimersByTime(60_000);

    userSays("no wait the last name is wrong");

    expect(wordsAndStops()).toEqual(["Yes, save it.", "stop"]);
  });

  it("lets the agent go on when there is no permission to take back", () => {
    voice.sendTyped("Yes");
    voice.sendTyped("Create a contact for Anna Testenko");

    userSays("her email is anna@example.com");

    expect(wordsAndStops()).toEqual(["Yes", "Create a contact for Anna Testenko"]);
  });

  it("sends what still waits before a typed line, and not once more after it", async () => {
    userSays("yes save it");

    voice.sendTyped("No, do not save it");
    recordings?.[0]?.answer("Yes, save it.");
    await vi.advanceTimersByTimeAsync(0);

    expect(wordsAndStops()).toEqual(["yes save it", "No, do not save it"]);
  });

  it("records from before the first word, also right after a short answer", () => {
    vi.advanceTimersByTime(5000);
    voice.final("okay", performance.now());
    vi.advanceTimersByTime(300);
    const heardAt = performance.now();

    voice.interim("don't", heardAt);
    voice.final("don't save it", heardAt);
    vi.advanceTimersByTime(DONE_MS);

    expect(heardAt - (recordings?.[0]?.from ?? heardAt)).toBeGreaterThan(1000);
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
