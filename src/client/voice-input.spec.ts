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
let recordings: { from: number; answer: (text: string | undefined) => void }[] | undefined;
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
    recordedText: (from, beforeSending) => {
      if (recordings === undefined) {
        return undefined;
      }
      beforeSending();
      return new Promise((resolve) => {
        recordings?.push({ from, answer: resolve });
      });
    },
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

/** The user says it and is done. As the listener does, an interim result ends each event. */
function userSays(text: string): void {
  voice.final(text, performance.now());
  voice.interim("", performance.now());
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
    vi.advanceTimersByTime(600_000);

    userSays("no wait the last name is wrong");

    expect(wordsAndStops()).toEqual(["Yes, save it.", "stop"]);
  });

  it("lets the agent go on when there is no permission to take back", () => {
    voice.sendTyped("Yes");
    voice.sendTyped("Create a contact for Anna Testenko");

    userSays("her email is anna@example.com");

    expect(wordsAndStops()).toEqual(["Yes", "Create a contact for Anna Testenko"]);
  });

  it("does not take a permission into the next call", () => {
    voice.sendTyped("Yes, save it.");
    voice.reset();

    userSays("create a contact for Anna Testenko");

    expect(wordsAndStops()).toEqual(["Yes, save it."]);
  });

  it("takes back what still waits when the call ends, and sends nothing of it", async () => {
    userSays("create a contact for Anna Testenko");

    voice.reset();
    recordings?.[0]?.answer("Create a contact for Anna Testenko.");
    await vi.advanceTimersByTimeAsync(0);

    expect(lines).toEqual([{ text: "create a contact for Anna Testenko", removed: true }]);
    expect(wordsAndStops()).toEqual([]);
  });

  it("sends what still waits before a typed line, and not once more after it", async () => {
    userSays("yes save it");

    voice.sendTyped("No, do not save it");
    recordings?.[0]?.answer("Yes, save it.");
    await vi.advanceTimersByTimeAsync(0);

    expect(wordsAndStops()).toEqual(["yes save it", "No, do not save it"]);
  });

  it.each([
    {
      held: "the user's words",
      recorded: "The last name is Testenko.",
      sentOfIt: ["The last name is Testenko."],
    },
    { held: "only the agent", recorded: LATER_QUESTION, sentOfIt: [] },
  ])(
    "keeps to a recording that held $held when a typed line follows",
    async ({ recorded, sentOfIt }) => {
      userSays("create a contact for Anna");
      agentSaid(LATER_QUESTION);
      userSays("the last name is Teslanco");
      recordings?.[1]?.answer(recorded);
      await vi.advanceTimersByTimeAsync(0);
      expect(wordsAndStops()).toEqual([]);

      voice.sendTyped("Her email is anna@example.com");

      expect(wordsAndStops()).toEqual([
        "create a contact for Anna",
        ...sentOfIt,
        "Her email is anna@example.com",
      ]);
    },
  );

  it("sends two utterances of one result as one, written down from one recording", async () => {
    const heardAt = performance.now() + 5000;
    vi.advanceTimersByTime(8000);
    voice.final("create a contact", heardAt);
    voice.final("the last name is Teslanco", heardAt + 1000);
    voice.interim("", performance.now());
    expect(lines.map(({ text }) => text)).toEqual(["create a contact the last name is Teslanco"]);

    recordings?.[0]?.answer("Create a contact. The last name is Testenko.");
    await vi.advanceTimersByTimeAsync(0);

    expect(recordings?.map(({ from }) => from < heardAt)).toEqual([true]);
    expect(wordsAndStops()).toEqual(["Create a contact. The last name is Testenko."]);
  });

  it.each([
    ["the recording lacks the second", "Save it."],
    ["the recording gets no text", undefined],
  ])("keeps both utterances of one result when %s", async (_title, text) => {
    voice.final("save it", performance.now());
    voice.final("no wait", performance.now());
    voice.interim("", performance.now());

    recordings?.[0]?.answer(text);
    await vi.advanceTimersByTimeAsync(0);

    expect(wordsAndStops()).toEqual(["save it no wait"]);
  });

  it.each([
    ["were final from the start", () => undefined],
    ["were heard before the last utterance became final", () => performance.now() - 3000],
  ])("keeps the browser's words when they %s", async (_title, heardAt) => {
    vi.advanceTimersByTime(8000);
    const first = heardAt();
    userSays("create a contact");
    recordings?.[0]?.answer("Create a contact.");
    await vi.advanceTimersByTimeAsync(0);

    voice.final("the last name is Testenko", first);

    expect(recordings).toHaveLength(1);
    expect(userTexts()).toEqual(["Create a contact.", "the last name is Testenko"]);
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

  it.each([
    {
      before: "the user's last utterance",
      saidBefore: () => {
        voice.final("create a contact", performance.now());
        voice.interim("", performance.now());
      },
      pauseMs: 300,
    },
    {
      before: "the agent's last sentence",
      saidBefore: () => {
        agentSaid(LATER_QUESTION);
      },
      pauseMs: 0,
    },
  ])("does not record $before again", ({ saidBefore, pauseMs }) => {
    vi.advanceTimersByTime(5000);
    saidBefore();
    const endedAt = performance.now();
    vi.advanceTimersByTime(500);
    const heardAt = performance.now();

    voice.final("her email is anna@example.com", heardAt);

    const from = recordings?.at(-1)?.from;
    expect(from).toBeGreaterThanOrEqual(endedAt - pauseMs);
    expect(from).toBeLessThan(heardAt);
  });

  it("records the user's first words when the agent's sentence ended after them", () => {
    vi.advanceTimersByTime(5000);
    const heardAt = performance.now();
    vi.advanceTimersByTime(500);
    agentSaid(LATER_QUESTION);

    voice.final("her email is anna@example.com", heardAt);

    expect(recordings?.at(-1)?.from).toBeLessThan(heardAt);
  });

  it.each([
    {
      end: "their text arrives",
      endWait: () => {
        recordings?.[0]?.answer("Create a contact.");
      },
    },
    {
      end: "the server takes no more words",
      endWait: () => {
        voice.dropAll();
      },
    },
  ])("tells the server that words are on their way until $end", async ({ endWait }) => {
    const activities = () => sent.filter((message) => message.type === "activity").length;
    voice.final("create a contact", performance.now());
    vi.advanceTimersByTime(3000);
    const whileWaiting = activities();
    expect(whileWaiting).toBeGreaterThanOrEqual(3);

    endWait();
    await vi.advanceTimersByTimeAsync(3000);

    expect(activities()).toBe(whileWaiting);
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

  it.each([
    ["create a contact", "Create a contact.", "Create a contact."],
    ["great a contact", "Create a contact.", "Create a contact."],
    ["create a contact", "Create a contact. I can create a contact for you.", "Create a contact."],
    ["create a contact", undefined, "create a contact"],
    ["great a contract for Anna", "Create a contact for Anna.", "Create a contact for Anna."],
    [
      "create contact for under Teslanco",
      "Create a contact for Anna Testenko. I can create a",
      "Create a contact for Anna Testenko.",
    ],
    [
      "create contact Teslanco",
      "Create a contact for Anna Testenko. I can create a contact for you.",
      "Create a contact for Anna Testenko.",
    ],
  ])("sends %j as the recording has it: %j", async (heard, recorded, words) => {
    recordings = [];
    const heardAt = performance.now();
    voice.interim(heard, heardAt);
    agentBegins(SENTENCE);

    voice.final(heard, heardAt);
    recordings[0]?.answer(recorded);
    await vi.advanceTimersByTimeAsync(0);

    expect(userTexts()).toEqual([words]);
  });

  it.each([
    [
      "no wait",
      "no wait I think the last name is Testenkova",
      "No, wait. I think the last name is Testenkova.",
    ],
    [
      "change it",
      "change it the last claim his destiny cover",
      "Change it. The last name is Testenkova.",
    ],
  ])("sends the whole recording of what they go on to say: %j, %j", async (begun, heard, words) => {
    recordings = [];
    const heardAt = performance.now();
    voice.interim(begun, heardAt);
    agentBegins(QUESTION);

    voice.final(heard, heardAt);
    recordings[0]?.answer(words);
    await vi.advanceTimersByTimeAsync(0);

    expect(userTexts()).toEqual([words]);
  });

  it("keeps them in the one recording of two utterances", async () => {
    recordings = [];
    const heardAt = performance.now();
    voice.interim("create a contact for under Teslanco", heardAt);
    agentBegins(SENTENCE);

    voice.final("create a contact", heardAt);
    voice.final("for under Teslanco", heardAt);
    recordings[0]?.answer("Create a contact for Anna Testenko. I can create a contact for you.");
    await vi.advanceTimersByTimeAsync(0);

    expect(userTexts()).toEqual(["Create a contact for Anna Testenko."]);
  });

  it("does not make a permission of a recorded correction the agent's sentence repeats", async () => {
    recordings = [];
    const heardAt = performance.now();
    voice.interim("save it", heardAt);
    agentBegins(QUESTION);

    voice.final("save it the last name is Testenkova", heardAt);
    recordings[0]?.answer("Save it. The last name is Testenkova.");
    await vi.advanceTimersByTimeAsync(0);

    expect(userTexts()).toEqual(["Save it. The last name is Testenkova."]);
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
