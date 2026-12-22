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
