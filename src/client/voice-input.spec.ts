import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ClientMessage } from "../shared/protocol.ts";
import type { Speaker } from "./speaker.ts";
import type { Transcript, TranscriptLine } from "./transcript.ts";
import { VoiceInput } from "./voice-input.ts";

const QUESTION = "The last name is Testenko.";
const LATER_QUESTION = "Shall I create this contact?";
/** Longer than the page takes to send what the user said. */
const DONE_MS = 3000;

let sent: ClientMessage[];
let lines: { text: string; removed: boolean }[];
let voice: VoiceInput;
/** The recordings asked for: from when, and what answers them. None are made while undefined. */
let recordings:
  | { from: number; at: number; answer: (text: string | undefined) => void }[]
  | undefined;
/** When the microphone last heard a sound; undefined when it tells nothing. */
let soundAt: number | undefined;
/** How often the page stopped the agent's voice. */
let stopped: number;
/** Whether the agent's voice is taken out of the microphone. */
let hearsOnlyUser = false;
let speaker: { speaking: boolean; current: string | undefined };

beforeEach(() => {
  vi.useFakeTimers();
  sent = [];
  lines = [];
  recordings = undefined;
  soundAt = undefined;
  hearsOnlyUser = false;
  stopped = 0;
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
    interrupt: () => {
      stopped += 1;
    },
    recordedText: (from, beforeSending) => {
      if (recordings === undefined) {
        return undefined;
      }
      beforeSending();
      return new Promise((resolve) => {
        recordings?.push({ from, at: performance.now(), answer: resolve });
      });
    },
    recording: () => recordings !== undefined,
    lastSound: () => soundAt,
    hearsOnlyUser: () => hearsOnlyUser,
    received: () => 0,
    send: (message) => {
      sent.push(message);
    },
  });
  voice.formIs("open");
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

describe("Given a browser that gives no recording", () => {
  it("does not send a 'yes' that the user takes back more than a second later", () => {
    voice.final("yes", performance.now());
    vi.advanceTimersByTime(1400);
    expect(wordsAndStops()).toEqual([]);

    userSays("no wait the last name is wrong");

    expect(wordsAndStops()).toEqual(["yes no wait the last name is wrong"]);
  });
});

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

  it("tells the server which words were typed, and not said", () => {
    agentSaid(LATER_QUESTION);
    userSays("create this contact");
    voice.sendTyped("Create this contact");

    const marked = sent.flatMap((message) =>
      message.type === "user_text" ? [message.notEcho === true] : [],
    );
    expect(marked).toEqual([false, true]);
  });

  describe("when the user repeats the agent's question some time after it", () => {
    const WORDS = "create this contact";
    const marks = () =>
      sent.flatMap((message) =>
        message.type === "user_text" ? [[message.text, message.notEcho === true]] : [],
      );
    /** The agent asks, and the browser first shows the words this long after the question. */
    function repeatedAfter(ms: number): void {
      agentSaid(LATER_QUESTION);
      vi.advanceTimersByTime(ms);
      voice.interim(WORDS, performance.now());
    }
    function ended(heardAt = performance.now()): void {
      voice.final(WORDS, heardAt);
      voice.interim("", performance.now());
    }

    it("tells the server that words first heard in silence are no echo", async () => {
      repeatedAfter(2000);
      soundAt = performance.now();
      ended();
      await vi.advanceTimersByTimeAsync(DONE_MS);
      recordings?.[0]?.answer("Create this contact.");
      await vi.advanceTimersByTimeAsync(0);

      expect(marks()).toEqual([["Create this contact.", true]]);
    });

    it("does not when they were heard right after the question and ended late", async () => {
      recordings = undefined;
      repeatedAfter(500);
      const heardAt = performance.now();
      vi.advanceTimersByTime(1000);
      ended(heardAt);
      await vi.advanceTimersByTimeAsync(DONE_MS);

      expect(marks()).toEqual([[WORDS, false]]);
    });

    it("tells it by the time alone when the page does not record", async () => {
      recordings = undefined;
      repeatedAfter(2000);
      ended();
      await vi.advanceTimersByTimeAsync(DONE_MS);

      expect(marks()).toEqual([[WORDS, true]]);
    });

    it.each([
      { heard: "nothing in the whole call", soundAfter: undefined },
      { heard: "only the end of the question", soundAfter: 500 },
    ])("does not when the microphone heard $heard", async ({ soundAfter }) => {
      soundAt = soundAfter === undefined ? undefined : performance.now() + soundAfter;
      repeatedAfter(2000);
      ended();
      await vi.advanceTimersByTimeAsync(DONE_MS);
      recordings?.[0]?.answer(undefined);
      await vi.advanceTimersByTimeAsync(0);

      expect(marks()).toEqual([[WORDS, false]]);
    });

    it("does not when an echo is sent before it is final, after a noise", async () => {
      repeatedAfter(400);
      vi.advanceTimersByTime(900);
      soundAt = performance.now();
      await vi.advanceTimersByTimeAsync(DONE_MS);
      recordings?.[0]?.answer(WORDS);
      await vi.advanceTimersByTimeAsync(0);

      expect(marks()).toEqual([[WORDS, false]]);
    });

    it("does not for the rest of an echo whose start was sent", async () => {
      agentSaid(LATER_QUESTION);
      vi.advanceTimersByTime(400);
      const heardAt = performance.now();
      voice.interim("shall I", heardAt);
      vi.advanceTimersByTime(750);
      soundAt = performance.now();
      await vi.advanceTimersByTimeAsync(DONE_MS);
      recordings?.[0]?.answer("Shall I");
      await vi.advanceTimersByTimeAsync(0);
      soundAt = performance.now();
      voice.interim("shall I create this contact", heardAt);
      await vi.advanceTimersByTimeAsync(DONE_MS);
      recordings?.[1]?.answer(undefined);
      await vi.advanceTimersByTimeAsync(DONE_MS);

      expect(marks().map(([, notEcho]) => notEcho)).toEqual([false, false]);
    });

    it("does not for the end of an echo that was final before the text of its start came", async () => {
      agentSaid(LATER_QUESTION);
      vi.advanceTimersByTime(400);
      const heardAt = performance.now();
      voice.interim("shall I", heardAt);
      vi.advanceTimersByTime(750);
      soundAt = performance.now();
      vi.advanceTimersByTime(1600);
      voice.interim("shall I create this contact", heardAt);
      voice.final("shall I create this contact", heardAt);
      voice.interim("", performance.now());
      recordings?.[0]?.answer("Shall I");
      await vi.advanceTimersByTimeAsync(0);
      soundAt = performance.now();
      await vi.advanceTimersByTimeAsync(DONE_MS);
      recordings?.[1]?.answer(undefined);
      await vi.advanceTimersByTimeAsync(DONE_MS);

      expect(marks()).toEqual([
        ["Shall I", false],
        [WORDS, false],
      ]);
    });

    it("does not when nothing tells when the words were heard", async () => {
      recordings = undefined;
      agentSaid(LATER_QUESTION);
      vi.advanceTimersByTime(2000);
      voice.final(WORDS, undefined);
      await vi.advanceTimersByTimeAsync(DONE_MS);

      expect(marks()).toEqual([[WORDS, false]]);
    });

    it("does not when the recording holds more words than the browser heard", async () => {
      repeatedAfter(2000);
      soundAt = performance.now();
      ended();
      await vi.advanceTimersByTimeAsync(DONE_MS);
      recordings?.[0]?.answer("Shall I create this contact?");
      await vi.advanceTimersByTimeAsync(0);

      expect(marks()).toEqual([["Shall I create this contact?", false]]);
    });

    it("does not when the agent began to speak before the words ended", async () => {
      recordings = undefined;
      repeatedAfter(2000);
      speaker.speaking = true;
      speaker.current = LATER_QUESTION;
      ended();
      await vi.advanceTimersByTimeAsync(DONE_MS);

      expect(marks()).toEqual([[WORDS, false]]);
    });
  });

  it("stops the agent for a correction after a typed permission", () => {
    voice.sendTyped("Yes, save it.");
    vi.advanceTimersByTime(600_000);

    userSays("no wait the last name is wrong");

    expect(wordsAndStops()).toEqual(["Yes, save it.", "stop"]);
  });

  it("stops the agent for a correction after 'a new one', said about a warning of a similar contact", () => {
    voice.warnedOfSimilar();
    voice.sendTyped("Yes, create a new one");

    userSays("no wait the last name is wrong");

    expect(wordsAndStops()).toEqual(["Yes, create a new one", "stop"]);
  });

  it.each([
    { state: "without such a warning", forget: () => undefined },
    {
      state: "once that form is closed",
      forget: () => {
        voice.warnedOfSimilar();
        voice.formIs("closed");
        voice.formIs("open");
      },
    },
    {
      state: "once another form is opened",
      forget: () => {
        voice.warnedOfSimilar();
        voice.formIs("new");
      },
    },
  ])("takes 'a new one' for no permission $state", ({ forget }) => {
    forget();
    voice.sendTyped("Create a new contact");

    userSays("her name is Anna Testenko");

    expect(wordsAndStops()).toEqual(["Create a new contact"]);
  });

  it("lets the agent go on when there is no permission to take back", () => {
    voice.sendTyped("Yes");
    voice.sendTyped("Create a contact for Anna Testenko");

    userSays("her email is anna@example.com");

    expect(wordsAndStops()).toEqual(["Yes", "Create a contact for Anna Testenko"]);
  });

  it("does not hold a new call for a permission of the last one", () => {
    voice.sendTyped("Yes, save it.");
    voice.reset();

    voice.interim("no wait", performance.now());

    expect(wordsAndStops()).toEqual(["Yes, save it."]);
  });

  it.each(["interim", "final"] as const)(
    "stops a save at a lone 'no' shown once, as an %s result",
    (kind) => {
      voice.sendTyped("Come on, just create it");

      voice[kind]("no", performance.now());

      expect(wordsAndStops()).toEqual(["Come on, just create it", "stop"]);
    },
  );

  it("lets the agent go on after a 'no' when there was no form at the last message", () => {
    voice.formIs("closed");
    voice.sendTyped("Anna Testenko");
    voice.formIs("open");

    voice.interim("no wait", performance.now());

    expect(wordsAndStops()).toEqual(["Anna Testenko"]);
  });

  it("stops a save when the refusal still waits for its text too", async () => {
    userSays("come on just create it");
    userSays("no wait the last name is wrong");
    expect(wordsAndStops()).toEqual([]);

    recordings?.[0]?.answer("Come on, just create it.");
    await vi.advanceTimersByTimeAsync(0);

    expect(wordsAndStops()).toEqual(["Come on, just create it.", "stop"]);
  });

  it("stops the agent again when a message leaves between the first words and the 'no'", async () => {
    voice.sendTyped("Yes, save it.");
    userSays("come on just create it");
    voice.interim("the last name", performance.now());

    recordings?.[0]?.answer("Come on, just create it.");
    await vi.advanceTimersByTimeAsync(0);
    voice.interim("the last name no wait", performance.now());

    expect(wordsAndStops().slice(-2)).toEqual(["Come on, just create it.", "stop"]);
  });

  it("does not stop a save for a 'no' that can be the agent's own", async () => {
    soundAt = performance.now();
    userSays("come on just create it");
    speaker.speaking = true;
    speaker.current = "There is no phone number yet.";
    voice.final("is no cherry", performance.now());

    recordings?.[0]?.answer("Come on, just create it.");
    await vi.advanceTimersByTimeAsync(0);

    expect(wordsAndStops()).toEqual(["Come on, just create it."]);
    expect(lines.at(-1)?.removed).toBe(false);
  });

  it("does not stop a save for such a 'no' shown before the agent's next sentence began", async () => {
    userSays("come on just create it");
    agentSaid("There is no phone number yet.");
    vi.advanceTimersByTime(300);
    voice.interim("is no cherry", performance.now());
    vi.advanceTimersByTime(100);
    speaker.speaking = true;
    speaker.current = "There is no email yet.";
    soundAt = performance.now();

    recordings?.[0]?.answer("Come on, just create it.");
    await vi.advanceTimersByTimeAsync(0);

    expect(wordsAndStops()).toEqual(["Come on, just create it."]);
  });

  it("does not stop a save for such a 'no' in a message that still waits for its text", async () => {
    soundAt = performance.now();
    userSays("come on just create it");
    speaker.speaking = true;
    speaker.current = "There is no phone number yet.";
    userSays("is no cherry");
    expect(recordings?.length).toBeGreaterThan(1);

    recordings?.[0]?.answer("Come on, just create it.");
    await vi.advanceTimersByTimeAsync(0);

    expect(wordsAndStops()).toEqual(["Come on, just create it."]);
  });

  it("stops a save at the first refusal when only the model took the words before for a yes", () => {
    voice.sendTyped("Come on, just create it");

    voice.interim("the last name", performance.now());
    expect(wordsAndStops()).toEqual(["Come on, just create it"]);
    voice.interim("the last name no wait", performance.now());
    voice.interim("the last name no wait it is wrong", performance.now());

    expect(wordsAndStops()).toEqual(["Come on, just create it", "stop"]);
  });

  it("stops that save too when the words before the refusal were still being written down", async () => {
    userSays("come on just create it");
    voice.interim("no", performance.now());
    expect(wordsAndStops()).toEqual([]);

    recordings?.[0]?.answer("Come on, just create it.");
    await vi.advanceTimersByTimeAsync(0);
    voice.interim("no wait", performance.now());

    expect(wordsAndStops()).toEqual(["Come on, just create it.", "stop"]);
  });

  it("does not take a permission into the next call", () => {
    voice.sendTyped("Yes, save it.");
    voice.reset();
    voice.formIs("open");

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

    await vi.advanceTimersByTimeAsync(DONE_MS);
    recordings?.at(-1)?.answer("Create a contact. The last name is Testenko.");
    await vi.advanceTimersByTimeAsync(0);

    expect(recordings?.at(-1)?.from).toBeLessThan(heardAt);
    expect(wordsAndStops()).toEqual(["Create a contact. The last name is Testenko."]);
  });

  it.each([
    ["the recording lacks the second", "Save it."],
    ["the recording gets no text", undefined],
  ])("keeps both utterances of one result when %s", async (_title, text) => {
    voice.final("save it", performance.now());
    voice.final("no wait", performance.now());
    voice.interim("", performance.now());
    await vi.advanceTimersByTimeAsync(DONE_MS);

    recordings?.at(-1)?.answer(text);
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
    vi.advanceTimersByTime(1600);
    expect(wordsAndStops()).toEqual(["okay"]);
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
      // After a shorter silence the two are one utterance, with one recording.
      silenceMs: 1600,
      pauseMs: 300,
    },
    {
      before: "the agent's last sentence",
      saidBefore: () => {
        agentSaid(LATER_QUESTION);
      },
      silenceMs: 500,
      pauseMs: 0,
    },
  ])("does not record $before again", ({ saidBefore, silenceMs, pauseMs }) => {
    vi.advanceTimersByTime(5000);
    saidBefore();
    const endedAt = performance.now();
    vi.advanceTimersByTime(silenceMs);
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

describe("Given the microphone tells when the user is silent", () => {
  const CONTACT = "create a contact for Anna Testenko";
  let startedAt: number;

  beforeEach(() => {
    vi.advanceTimersByTime(20_000);
    startedAt = performance.now();
    recordings = [];
  });

  /** Time passes; `aloud`: the microphone hears the user meanwhile. */
  async function pass(ms: number, aloud = false): Promise<void> {
    for (let passed = 0; passed < ms; passed += 50) {
      await vi.advanceTimersByTimeAsync(50);
      if (aloud) {
        soundAt = performance.now();
      }
    }
  }

  async function answer(index: number, text: string | undefined): Promise<void> {
    recordings?.[index]?.answer(text);
    await vi.advanceTimersByTimeAsync(0);
  }

  /** The user says this aloud and stops; the recognizer has not ended its result yet. */
  async function saidAndSent(words: string): Promise<void> {
    voice.interim(words, startedAt);
    await pass(800, true);
    await pass(1800);
  }

  it("sends a word said aloud after a message whose last word the browser missed", async () => {
    await saidAndSent("yes save it");
    await answer(0, "Yes, save it, please.");
    await pass(1800);
    await pass(300, true);

    voice.interim("yes save it Hanna", startedAt);
    await pass(DONE_MS);
    await answer(1, "Hanna.");

    expect(wordsAndStops()).toEqual(["Yes, save it, please.", "stop", "Hanna."]);
  });

  it("sends a new answer after a result that lacked its last word", async () => {
    await saidAndSent("create a contact for Anna");
    voice.final("create a contact for Anna", startedAt);
    await answer(0, "Create a contact for Anna Testenko.");
    await pass(5000);
    await pass(300, true);

    voice.final("Hanna", performance.now());
    await pass(DONE_MS);
    await answer(1, undefined);

    expect(wordsAndStops()).toEqual(["Create a contact for Anna Testenko.", "Hanna"]);
  });

  it("sends a last word said aloud that only the final result holds", async () => {
    await saidAndSent("make it Anna");
    await answer(0, "Make it Anna.");
    await pass(300, true);

    voice.final("make it Anna Testenko", startedAt);
    await pass(DONE_MS);
    await answer(1, undefined);

    expect(wordsAndStops()).toEqual(["Make it Anna.", "Testenko"]);
  });

  it.each([
    ["last", [1, 0]],
    ["first", [0, 1]],
  ])("sends words once and in order when the slow text before them comes %s", async (_, order) => {
    await saidAndSent("her phone is 555");
    await pass(50, true);
    voice.interim("her phone is 555 Hanna", startedAt);
    await pass(600, true);
    voice.interim("her phone is 555 Hanna Kovalenko please", startedAt);
    await pass(DONE_MS);

    for (const index of order) {
      await answer(index, ["Her phone is 555.", "Hanna Kovalenko, please."][index]);
    }
    await pass(DONE_MS);

    expect(wordsAndStops()).toEqual(["Her phone is 555.", "Hanna Kovalenko, please."]);
  });

  it("keeps the first word of a message that waits, when its recording gives no text", async () => {
    await saidAndSent("her phone is 555");
    await pass(50, true);
    voice.interim("her phone is 555 Hanna", startedAt);
    await pass(600, true);
    voice.interim("her phone is 555 Hanna Kovalenko please", startedAt);
    await pass(DONE_MS);

    await answer(1, undefined);
    await answer(0, "Her phone is 555.");
    await pass(DONE_MS);

    expect(wordsAndStops()).toEqual(["Her phone is 555.", "Hanna Kovalenko please"]);
  });

  it("sends a quiet word that the text of the message before does not hold", async () => {
    await saidAndSent("make it Anna");
    voice.interim("make it Anna Testenko", startedAt);
    await answer(0, "Make it Anna.");

    voice.final("make it Anna Testenko", startedAt);
    await pass(DONE_MS);
    await answer(1, undefined);

    expect(wordsAndStops()).toEqual(["Make it Anna.", "Testenko"]);
  });

  it("keeps a word shown late when only the first of two recordings gives no text", async () => {
    await saidAndSent("create Anna");
    await answer(0, undefined);
    voice.interim("create Anna Testenko", startedAt);
    await pass(300, true);

    voice.interim("create Anna Testenko add a title", startedAt);
    await pass(DONE_MS);
    await answer(1, "Add a title.");

    expect(wordsAndStops()).toEqual(["create Anna", "Testenko add a title"]);
  });

  it("uses the next recording again once the browser cannot be behind any more", async () => {
    await saidAndSent("create Anna");
    await answer(0, undefined);
    await pass(1800);
    await pass(300, true);

    voice.interim("create Anna and a tie tell", startedAt);
    await pass(DONE_MS);
    await answer(1, "Add a title.");

    expect(wordsAndStops()).toEqual(["create Anna", "Add a title."]);
  });

  /** "Anna Testenko" is taken for the end of the message before, whose text comes last. */
  async function saidInThree(): Promise<void> {
    await saidAndSent("create a new contact");
    await pass(50, true);
    voice.interim("create a new contact Anna Testenko", startedAt);
    await pass(300, true);
    await pass(2000);
    voice.interim("create a new contact Anna Testenko her phone is 555 0100", startedAt);
    await pass(300, true);
  }

  it.each([
    ["later", undefined],
    ["earlier", 1],
  ])(
    "keeps words that neither recording holds when the next one's text comes %s",
    async (_, early) => {
      await saidInThree();
      await pass(DONE_MS);
      if (early !== undefined) {
        await answer(early, "Her phone is 555 0100.");
      }

      await answer(0, "Create a new contact.");
      await answer(1, "Her phone is 555 0100.");

      expect(wordsAndStops()).toEqual([
        "Create a new contact.",
        "Anna Testenko Her phone is 555 0100.",
      ]);
    },
  );

  it.each([
    ["the same result", ""],
    ["a result of their own", "create a new contact Anna Testenko"],
  ])("records from the words on that the last recording lacks, in %s", async (_, ended) => {
    await saidInThree();
    const later = "her phone is 555 0100";
    if (ended !== "") {
      voice.final(ended, startedAt);
      voice.interim(later, performance.now());
    }
    const endedAt = recordings?.[0]?.at ?? 0;

    // Its text is asked for in the pause, before the first one comes.
    await pass(450);
    await answer(0, "Create a new contact.");
    if (ended === "") {
      voice.interim(`create a new contact Anna Testenko ${later}`, startedAt);
    }
    await pass(DONE_MS);
    await answer((recordings?.length ?? 0) - 1, "Anna Testenko, her phone is 555 0100.");

    expect(recordings?.at(-1)?.from).toBeLessThanOrEqual(endedAt);
    expect(wordsAndStops()).toEqual([
      "Create a new contact.",
      "Anna Testenko, her phone is 555 0100.",
    ]);
  });

  it("keeps words that the last text lacks when the text of the next message fails", async () => {
    await saidInThree();
    await pass(DONE_MS);
    await answer(0, "Create a new contact.");
    await answer(1, undefined);

    expect(wordsAndStops()).toEqual([
      "Create a new contact.",
      "Anna Testenko her phone is 555 0100",
    ]);
  });

  it("keeps a word shown late after a failed text when the user goes on in the same result", async () => {
    await saidAndSent("create Anna");
    await answer(0, undefined);
    voice.interim("create Anna Testenko", startedAt);
    await pass(500);
    await pass(300, true);
    voice.interim("create Anna Testenko add a title", startedAt);
    await pass(DONE_MS);
    await answer(1, "Add a title.");

    expect(wordsAndStops()).toEqual(["create Anna", "Testenko add a title"]);
  });

  it("does not repeat a message that waits in the recording of the one after it", async () => {
    await saidInThree();
    await pass(DONE_MS);
    const endedAt = recordings?.at(-1)?.at ?? 0;
    await pass(300, true);
    voice.interim(
      "create a new contact Anna Testenko her phone is 555 0100 and save it",
      startedAt,
    );
    await answer(0, "Create a new contact.");
    await pass(300, true);
    await pass(DONE_MS);

    expect(recordings?.at(-1)?.from).toBeGreaterThan(endedAt - 500);
  });

  it("does not repeat a last word that only the final result holds, before the text comes", async () => {
    await saidAndSent("yes save");
    await pass(500);

    voice.final("yes save it", startedAt);
    await answer(0, "Yes, save it.");
    await pass(DONE_MS);

    expect(wordsAndStops()).toEqual(["Yes, save it."]);
  });

  it("uses the recording of a message after words the browser took back", async () => {
    await saidAndSent("create Anna");
    await answer(0, undefined);
    voice.interim("create Anna Testenko", startedAt);
    voice.interim("", performance.now());
    await pass(5000);
    await pass(300, true);

    voice.interim("add a tie tell", performance.now());
    await pass(DONE_MS);
    await answer(1, "Add a title.");

    expect(wordsAndStops()).toEqual(["create Anna", "Add a title."]);
  });

  it("uses the next recording when the text before was what the browser heard", async () => {
    await saidAndSent("create Anna");
    await answer(0, "create Anna");
    await pass(300, true);

    voice.interim("create Anna and add a tie tell", startedAt);
    await pass(DONE_MS);
    await answer(1, "And add a title.");

    expect(wordsAndStops()).toEqual(["create Anna", "And add a title."]);
  });

  it("does not repeat two words shown late after a click", async () => {
    await saidAndSent("create Anna");
    await pass(50, true);

    voice.interim("create Anna Testenko please", startedAt);
    await answer(0, "Create Anna Testenko, please.");
    await pass(1800);
    voice.final("create Anna Testenko please", startedAt);
    await pass(DONE_MS);
    await answer(1, "Create Anna Testenko, please.");

    expect(wordsAndStops()).toEqual(["Create Anna Testenko, please."]);
  });

  it("does not ask twice for a text because the browser shows the last word late", async () => {
    voice.interim("create a contact for Anna", startedAt);
    await pass(800, true);
    await pass(450);
    voice.interim(CONTACT, startedAt);
    await pass(1800);

    expect(recordings).toHaveLength(1);
  });

  it.each(["interim", "final"] as const)(
    "takes the agent's words, said by the user after a silence, for new ones (%s)",
    async (kind) => {
      voice.final(CONTACT, startedAt);
      await pass(DONE_MS);
      await answer(0, "Create a contact for Anna Testenko.");
      agentSaid(QUESTION);
      await pass(3000);
      const words = QUESTION.toLowerCase().replaceAll(/[^a-z ]/g, "");

      voice[kind](words, performance.now());

      expect(lines.at(-1)).toEqual({ text: words, removed: false });
    },
  );

  it("records a new call after one that ended with a word shown late", async () => {
    await saidAndSent("create Anna");
    await answer(0, undefined);
    voice.interim("create Anna Testenko", startedAt);
    voice.reset();

    voice.final(CONTACT, performance.now());
    await pass(DONE_MS);
    await answer(1, "Create a contact, Anna Testenko.");

    expect(wordsAndStops()).toEqual(["create Anna", "Create a contact, Anna Testenko."]);
  });

  it("keeps the agent's words before the user's out of the message", async () => {
    agentSaid(QUESTION);
    const words = `${QUESTION.toLowerCase().replaceAll(/[^a-z ]/g, "")} and add a phone number`;
    await saidAndSent(words);
    voice.final(words, startedAt);

    await answer(0, undefined);

    expect(wordsAndStops()).toEqual(["and add a phone number"]);
  });

  it("keeps words said after a sent message when the agent then repeats them", async () => {
    await saidAndSent(CONTACT);
    await answer(0, "Create a contact for Anna Testenko.");
    await pass(300, true);
    const result = `${CONTACT} the last name is wrong`;
    voice.interim(result, startedAt);
    speaker.speaking = true;
    speaker.current = "The last name is Testenko.";

    voice.final(`${result} the last name is Testenko`, startedAt);
    await pass(DONE_MS);
    await answer(1, undefined);

    expect(wordsAndStops()).toEqual([
      "Create a contact for Anna Testenko.",
      "stop",
      "the last name is wrong",
    ]);
  });

  it("records words after a sent message that only the final result holds", async () => {
    await saidAndSent("make it Anna");
    await answer(0, "Make it Anna.");
    await pass(300, true);

    voice.final("make it Anna under Teslanco", startedAt);
    await pass(DONE_MS);
    await answer((recordings?.length ?? 0) - 1, "Anna Testenko.");

    expect(wordsAndStops()).toEqual(["Make it Anna.", "Anna Testenko."]);
  });

  it("does not record again what went out before a typed line", async () => {
    voice.interim("the last name", startedAt);
    await pass(800, true);
    voice.sendTyped("Testenko");
    const typedAt = performance.now();
    voice.interim("", performance.now());
    await pass(300);

    voice.interim("her phone is 555 0100", performance.now());
    await pass(DONE_MS, true);
    await pass(DONE_MS);

    expect(recordings?.at(-1)?.from).toBeGreaterThan(typedAt - 500);
  });

  it("stops the agent when words it began to speak over are sent", async () => {
    voice.interim("create a contact", startedAt);
    await pass(300, true);
    speaker.speaking = true;
    speaker.current = "I can create a contact for you.";
    voice.interim("create a contact", startedAt);
    expect(stopped).toBe(0);

    await pass(1800);
    await answer(0, "Create a contact.");

    expect(stopped).toBe(1);
    expect(wordsAndStops()).toEqual(["Create a contact."]);
  });

  describe("when the agent's voice follows the user's words in the same result", () => {
    const OFFER = "I can create a contact for you.";

    /** The user says it, the agent begins, and the page sends the words before they are final. */
    async function saidBeforeAgent(own: string, sentence: string, echo: string): Promise<void> {
      voice.interim(own, startedAt);
      await pass(200, true);
      speaker.speaking = true;
      speaker.current = sentence;
      voice.interim(`${own} ${echo}`, startedAt);
      // Some of the words stop the agent as soon as they are shown, the others when they are sent.
      endStoppedSentence(echo);
      await pass(1600);
      endStoppedSentence(echo);
      expect(stopped).toBe(1);
    }

    function endStoppedSentence(echo: string): void {
      const sentence = speaker.current;
      if (stopped > 0 && sentence !== undefined) {
        speaker.speaking = false;
        speaker.current = undefined;
        const spoken = sentence.split(" ").slice(0, echo.split(" ").length);
        voice.sentenceEnded(spoken.join(" "), sentence);
      }
    }

    it.each([
      {
        own: "add a phone for Anna",
        sentence: "Shall I add a phone for Anna?",
        echo: "shall I add a phone",
        more: "for Anna",
        recorded: undefined,
        words: "add a phone for Anna",
      },
      {
        own: "don't save it yet",
        sentence: OFFER,
        echo: "I can create a contact",
        more: "for",
        recorded: "Save it.",
        words: "don't save it yet",
      },
      {
        own: "the phone is 555 0199",
        sentence: OFFER,
        echo: "I can create a contact",
        more: "for",
        recorded: "The phone is 555 0199. I can create a contact for",
        words: "The phone is 555 0199.",
      },
      {
        own: "create a contact",
        sentence: OFFER,
        echo: "I can create a contact for you add a phone",
        more: "number",
        recorded: undefined,
        words: "create a contact add a phone number",
      },
    ])(
      "sends only $words for $own when the result grows and the text is $recorded",
      async ({ own, sentence, echo, more, recorded, words }) => {
        await saidBeforeAgent(own, sentence, echo);
        const result = `${own} ${echo} ${more}`;

        voice.interim(result, startedAt);
        await answer(0, recorded);
        voice.final(result, startedAt);
        await pass(3000);
        for (const [index] of (recordings ?? []).entries()) {
          await answer(index, undefined);
        }

        expect(wordsAndStops()).toEqual([words]);
      },
    );

    it.each([
      { when: "before the text comes", growsFirst: true, isAloud: false, waitMs: 1500 },
      { when: "before the text and a noise", growsFirst: true, isAloud: true, waitMs: 1500 },
      { when: "after the text came", growsFirst: false, isAloud: false, waitMs: 0 },
      { when: "and the microphone hears", growsFirst: false, isAloud: true, waitMs: 100 },
    ])("sends nothing of an echo that goes on $when", async ({ growsFirst, isAloud, waitMs }) => {
      await saidBeforeAgent("add a phone", "Shall I add a phone for Anna?", "shall I add");
      const result = "add a phone shall I add a phone for Anna";

      if (growsFirst) {
        voice.interim(result, startedAt);
        await answer(0, "Add a phone.");
        await pass(waitMs, isAloud);
      } else {
        await answer(0, "Add a phone.");
        await pass(waitMs, isAloud);
        voice.interim(result, startedAt);
      }
      voice.final(result, startedAt);
      await pass(3000);
      await answer(1, undefined);

      expect(wordsAndStops()).toEqual(["Add a phone."]);
    });

    it.each([
      {
        holder: "second",
        own: "create a contact for Anna",
        sentence: OFFER,
        echo: "I can create a contact",
        parts: ["create a contact", "for Anna I can create a contact"],
      },
      {
        holder: "first",
        own: "add a phone for Anna",
        sentence: "Shall I add a phone for Anna?",
        echo: "shall I add a phone",
        parts: ["add a phone for Anna shall I add", "a phone"],
      },
    ])(
      "cuts the echo off when the $holder of two parts holds it",
      async ({ own, sentence, echo, parts }) => {
        await saidBeforeAgent(own, sentence, echo);

        for (const part of parts) {
          voice.final(part, startedAt);
        }
        await answer(0, undefined);

        expect(wordsAndStops()).toEqual([own]);
      },
    );

    it("sends nothing of a hidden echo that the browser ends much later", async () => {
      await saidBeforeAgent("add a phone", "Shall I add a phone for Anna?", "shall I add");
      await answer(0, "Add a phone.");
      voice.interim("add a phone shall I add a phone", startedAt);
      await pass(3000);

      voice.final("add a phone shall I add a phone", startedAt);
      await pass(3000);
      await answer(1, undefined);

      expect(wordsAndStops()).toEqual(["Add a phone."]);
    });

    it("sends what the user says right after a hidden echo", async () => {
      const result = "add a phone shall I add a phone change the title";
      await saidBeforeAgent("add a phone", "Shall I add a phone for Anna?", "shall I add");
      await answer(0, "Add a phone.");
      voice.interim(result, startedAt);
      await pass(1200, true);

      voice.final(result, startedAt);
      await pass(3000);
      await answer(1, undefined);

      expect(wordsAndStops()).toEqual(["Add a phone.", "change the title"]);
    });

    it("sends words the browser shows in place of a hidden echo", async () => {
      await saidBeforeAgent("add a phone", "Shall I add a phone for Anna?", "shall I add");
      await answer(0, "Add a phone.");
      voice.interim("add a phone shall I add a phone", startedAt);
      await pass(3000);

      voice.final("add a phone number is 555 0100", startedAt);
      await pass(3000);
      await answer(1, undefined);

      expect(wordsAndStops()).toEqual(["Add a phone.", "number is 555 0100"]);
    });

    it.each([
      { heard: "aloud", isAloud: true },
      { heard: "too quietly for the microphone", isAloud: false },
    ])(
      "keeps the words of the stopped sentence that the user says later $heard",
      async ({ isAloud }) => {
        const sentence = "The last name is Testenko.";
        voice.interim("add a phone", startedAt);
        await pass(200, true);
        speaker.speaking = true;
        speaker.current = sentence;
        await pass(1600);
        endStoppedSentence(sentence);
        await answer(0, "Add a phone.");
        await pass(5000);
        await pass(300, isAloud);

        voice.final("add a phone the last name is Testenko", startedAt);
        await pass(DONE_MS);
        await answer(1, "The last name is Testenko.");

        expect(wordsAndStops()).toEqual(["Add a phone.", "The last name is Testenko."]);
      },
    );

    it("drops an echo that begins like the words sent before it", async () => {
      await saidAndSent("create a contact");
      await answer(0, "Create a contact.");
      speaker.speaking = true;
      speaker.current = "Create a contact for Anna?";

      voice.final("create a contact create a contact for Anna", startedAt);
      await pass(DONE_MS);
      await answer(1, undefined);

      expect(wordsAndStops()).toEqual(["Create a contact."]);
    });

    it.each([
      { split: "at the new words", parts: [CONTACT, "the last name is Teslanka"] },
      { split: "after them", parts: [`${CONTACT} the last`, "name is Teslanka"] },
    ])("keeps new words the agent repeats when a result ends $split", async ({ parts }) => {
      await saidAndSent(CONTACT);
      await answer(0, "Create a contact for Anna Testenko.");
      await pass(300, true);
      voice.interim(`${CONTACT} the last name is Teslanka`, startedAt);
      speaker.speaking = true;
      speaker.current = "The last name is Teslanka.";

      for (const part of parts) {
        voice.final(part, performance.now());
      }
      await pass(DONE_MS);
      await answer(1, undefined);

      expect(wordsAndStops()).toEqual([
        "Create a contact for Anna Testenko.",
        "the last name is Teslanka",
      ]);
    });

    it("sends what the user adds after the echo when the recording lacks it", async () => {
      const echo = "I can create a contact for you";
      await saidBeforeAgent("save the title", OFFER, echo);
      voice.interim(`save the title ${echo} add a phone`, startedAt);

      await answer(0, "Save the title.");
      voice.final(`save the title ${echo} add a phone`, startedAt);
      await pass(3000);
      await answer(1, undefined);

      expect(wordsAndStops()).toEqual(["Save the title.", "add a phone"]);
    });

    it("keeps the words after a sent message whose last word the browser corrects", async () => {
      await saidAndSent("create a contact for testing co");
      await answer(0, "Create a contact for Testenko.");
      await pass(300, true);
      voice.interim("create a contact for testing co the last name is Teslanka", startedAt);
      await pass(100, true);
      speaker.speaking = true;
      speaker.current = "The last name is Testenko.";

      voice.final("create a contact for Testenko the last name is Teslanka", startedAt);
      await pass(DONE_MS);
      await answer(1, "The last name is Teslanka.");

      expect(wordsAndStops()).toEqual([
        "Create a contact for Testenko.",
        "The last name is Teslanka.",
      ]);
    });

    it("does not take its first word for the user's when the last sent word is gone", async () => {
      await saidAndSent("create a contact for Anna uh");
      await answer(0, "Create a contact for Anna.");
      speaker.speaking = true;
      speaker.current = OFFER;

      voice.interim("create a contact for Anna I can create a", startedAt);
      await pass(1500);
      voice.final("create a contact for Anna I can create a contact for you", startedAt);
      await pass(3000);
      await answer(1, undefined);

      expect(stopped).toBe(0);
      expect(wordsAndStops()).toEqual(["Create a contact for Anna."]);
    });
  });

  it("tells the server that the user is still busy while a message waits to be sent", async () => {
    voice.interim("her email is", startedAt);
    sent = [];

    await pass(2000);

    expect(sent.filter(({ type }) => type === "activity").length).toBeGreaterThanOrEqual(3);
  });

  it("waits while the user stops to think for more than a second", async () => {
    voice.interim(CONTACT, startedAt);
    await pass(800, true);
    voice.final(CONTACT, startedAt);
    await pass(1250);
    // With its text here, only the wait for the user still holds the message.
    await answer(0, "Create a contact for Anna Testenko.");
    await pass(150);
    expect(wordsAndStops()).toEqual([]);

    await pass(300);

    expect(wordsAndStops()).toEqual(["Create a contact for Anna Testenko."]);
  });

  it("does not take a 'no' for all the user has to say", async () => {
    voice.interim("no", startedAt);
    await pass(200, true);
    voice.final("no", startedAt);
    await pass(1200);
    voice.interim("the last name is Testenko", performance.now());
    await pass(800, true);
    await pass(DONE_MS);
    await answer(0, "No, the last name is Testenko.");

    expect(wordsAndStops()).toEqual(["No, the last name is Testenko."]);
  });

  it("does not send a 'yes' that the user takes back a second later", async () => {
    voice.interim("yes", startedAt);
    await pass(200, true);
    voice.final("yes", startedAt);
    await pass(1200);
    voice.interim("no wait", performance.now());
    await pass(400, true);
    await pass(DONE_MS);
    await answer(0, "Yes. No, wait.");

    expect(wordsAndStops()).toEqual(["Yes. No, wait."]);
  });

  it("waits two seconds for the rest of a sentence that is not finished", async () => {
    voice.interim("her email is", startedAt);
    await pass(800, true);
    voice.final("her email is", startedAt);
    await pass(2200);
    voice.interim("anna@example.com", performance.now());
    await pass(800, true);
    await pass(DONE_MS);
    await answer((recordings?.length ?? 0) - 1, "Her email is anna@example.com.");

    expect(wordsAndStops()).toEqual(["Her email is anna@example.com."]);
  });

  it("asks again for the whole text when the user goes on after a pause", async () => {
    voice.interim(CONTACT, startedAt);
    await pass(800, true);
    await pass(1300);
    voice.interim(`${CONTACT} and save it`, startedAt);
    await pass(500, true);
    await pass(1800);

    await answer(0, "Create a contact for Anna Testenko.");
    await answer(1, "Create a contact for Anna Testenko and save it.");

    expect(wordsAndStops()).toEqual(["Create a contact for Anna Testenko and save it."]);
  });

  it("sends all of it when the microphone cannot hear a quiet voice", async () => {
    voice.interim(CONTACT, startedAt);
    await pass(900);
    voice.final(CONTACT, startedAt);
    await pass(300);
    const later = performance.now();
    voice.interim("her email", later);
    await pass(1200);
    voice.final("her email is anna@example.com and save it", later);
    await pass(DONE_MS);

    for (const [index] of (recordings ?? []).entries()) {
      const isLast = index === (recordings?.length ?? 0) - 1;
      await answer(index, isLast ? "All that was said." : "Only the beginning.");
    }

    expect(wordsAndStops()).toEqual(["All that was said."]);
  });

  it("records words that the microphone hears no more to their end", async () => {
    voice.interim(CONTACT, startedAt);
    await pass(900, true);
    voice.final(CONTACT, startedAt);
    await pass(1250);
    const later = performance.now();
    voice.interim("her email", later);
    await pass(1100);
    voice.interim("her email is anna@example.com", later);
    const endedAt = performance.now();
    await pass(800);
    voice.final("her email is anna@example.com", later);
    await pass(DONE_MS);

    expect(recordings?.at(-1)?.at).toBeGreaterThan(endedAt);
  });

  it("lets a quiet voice go on after words a sentence does not end with", async () => {
    voice.interim("her email is", startedAt);
    await pass(800, true);
    await pass(1200);
    voice.interim("her email is anna@example.com", startedAt);
    await pass(500);
    voice.interim("her email is anna@example.com and save it", startedAt);
    await pass(1800);

    expect(lines).toHaveLength(1);
    expect(recordings?.at(-1)?.at).toBeGreaterThan(startedAt + 2500);
  });

  it("does not use a text that ends before words said too quietly", async () => {
    voice.interim(CONTACT, startedAt);
    await pass(900, true);
    voice.final(CONTACT, startedAt);
    await pass(1250);
    const later = performance.now();
    voice.final("and save it", later);
    await pass(DONE_MS);
    await answer(0, "Create a contact for Anna Testenko.");
    await answer(1, "Create a contact for Anna Testenko and save it.");

    expect(wordsAndStops()).toEqual(["Create a contact for Anna Testenko and save it."]);
  });

  it("stops a save on a permission that arrives while its correction is being said", async () => {
    await saidAndSent("yes you can save it");
    voice.final("yes you can save it", startedAt);
    voice.interim("the last name", performance.now());
    await pass(200, true);

    await answer(0, "Yes, you can save it.");

    expect(wordsAndStops()).toEqual(["Yes, you can save it.", "stop"]);
  });

  it("sends a yes as soon as the browser is sure of it", async () => {
    await saidAndSent("yes");
    expect(wordsAndStops()).toEqual([]);

    voice.final("yes", startedAt);

    expect(wordsAndStops()).toEqual(["yes"]);
  });

  it("does not send a yes on its own while the browser can still add to it", async () => {
    await saidAndSent("yes");
    await answer(0, "Yes, but change the last name.");
    await pass(DONE_MS);

    voice.final("yes but change the last name", startedAt);
    await pass(DONE_MS);
    await answer(1, undefined);

    expect(wordsAndStops()).toEqual(["Yes, but change the last name."]);
  });

  it("does not repeat a permission that ends late, after a typed refusal", async () => {
    voice.interim("yes save it", startedAt);
    await pass(300, true);

    voice.sendTyped("No, do not save it");
    await pass(300);
    voice.final("yes save it", startedAt);
    await pass(DONE_MS);
    await answer(0, "Yes, save it.");

    expect(wordsAndStops()).toEqual(["yes save it", "No, do not save it"]);
  });

  it("does not repeat words that end late, one by one, after a click", async () => {
    await saidAndSent(CONTACT);
    await answer(0, "Create a contact for Anna Testenko.");
    await pass(50, true);

    voice.final("create a contact", startedAt);
    voice.final("for Anna Testenko", startedAt);
    await pass(DONE_MS);
    await answer(1, undefined);

    expect(wordsAndStops()).toEqual(["Create a contact for Anna Testenko."]);
  });

  it("does not repeat them either when no words are being recognized in between", async () => {
    await saidAndSent(CONTACT);
    await answer(0, "Create a contact for Anna Testenko.");

    voice.final("create a contact", startedAt);
    voice.interim("", performance.now());
    await pass(200);
    voice.final("for Anna Testenko", undefined);
    voice.interim("", performance.now());
    await pass(DONE_MS);
    await answer(1, undefined);

    expect(wordsAndStops()).toEqual(["Create a contact for Anna Testenko."]);
  });

  it("sends the same words again when the user says them aloud again", async () => {
    await saidAndSent(CONTACT);
    await answer(0, "Create a contact for Anna Testenko.");
    voice.final("create a contact", startedAt);
    voice.interim("", performance.now());
    await pass(300, true);

    voice.final("for Anna Testenko", undefined);
    await pass(DONE_MS);

    expect(wordsAndStops()).toEqual(["Create a contact for Anna Testenko.", "for Anna Testenko"]);
  });

  it.each([
    ["for longer than a recording may be", "add a title", 26_000],
    ["more than fits into a message", "a title ".repeat(120), 200],
  ])("sends words still being recognized when the user talks %s", async (_, words, ms) => {
    voice.interim(words, startedAt);
    await pass(ms, true);
    await answer(0, "Add a title.");

    expect(wordsAndStops()).toEqual(["Add a title."]);
  });

  it.each(["yes save it", "I already checked it please create the contact"])(
    "does not send %j without a recording's text before the browser ends it",
    async (said) => {
      await saidAndSent(said);
      await answer(0, undefined);
      await pass(300);
      expect(wordsAndStops()).toEqual([]);

      voice.final(`${said} but change the name`, startedAt);
      await pass(DONE_MS);

      expect(wordsAndStops()).toEqual([`${said} but change the name`]);
    },
  );

  it("waits for the end of 'a new one' after a warning of a similar contact", async () => {
    voice.warnedOfSimilar();
    await saidAndSent("yes create a new one");
    await answer(0, undefined);
    expect(wordsAndStops()).toEqual([]);

    voice.final("yes create a new one but change the email", startedAt);
    await pass(DONE_MS);

    expect(wordsAndStops()).toEqual(["yes create a new one but change the email"]);
  });

  it("does not lose the correction after 'a new one' when its recording does", async () => {
    voice.warnedOfSimilar();
    await saidAndSent("yes create a new one but change the email");

    await answer(0, "Yes, create a new one.");
    voice.final("yes create a new one but change the email", startedAt);
    await pass(DONE_MS);

    expect(wordsAndStops()).toEqual(["yes create a new one but change the email"]);
  });

  it("sends that permission as soon as the browser ends it", async () => {
    await saidAndSent("yes save it");
    await answer(0, undefined);

    voice.final("yes save it", startedAt);

    expect(wordsAndStops()).toEqual(["yes save it"]);
  });

  it("sends what follows that permission as the browser heard it", async () => {
    await saidAndSent("yes save it");
    await answer(0, undefined);
    await pass(100, true);

    voice.interim("yes save it but change the name", startedAt);
    await pass(DONE_MS);
    // The next recording can begin after the first of these words.
    await answer(1, "The name.");

    expect(wordsAndStops()).toEqual(["yes save it", "stop", "but change the name"]);
  });

  it("sends a permission at once when the browser ended it before its recording failed", async () => {
    await saidAndSent("yes save it");
    voice.final("yes save it", startedAt);
    await answer(0, undefined);

    expect(wordsAndStops()).toEqual(["yes save it"]);
  });

  it('stops a permission that leaves after the browser showed a "but"', async () => {
    await saidAndSent("yes save it");
    await answer(0, undefined);
    await pass(1200);
    await pass(200, true);
    voice.interim("yes save it but", startedAt);
    await pass(650);

    expect(wordsAndStops()).toEqual(["yes save it", "stop"]);
  });

  it("sends that permission when the browser never ends it", async () => {
    await saidAndSent("yes save it");
    await answer(0, undefined);
    await pass(2100);

    expect(wordsAndStops()).toEqual(["yes save it"]);
  });

  it("does not repeat words that the browser shows only after they were sent", async () => {
    await saidAndSent("create a contact");
    voice.interim(CONTACT, startedAt);
    await answer(0, "Create a contact for Anna Testenko.");
    await pass(1800);

    voice.final(CONTACT, startedAt);
    await pass(DONE_MS);
    await answer(1, undefined);

    expect(wordsAndStops()).toEqual(["Create a contact for Anna Testenko."]);
  });

  it("does not repeat words of the next result that the last recording holds", async () => {
    voice.interim("create", startedAt);
    await pass(800, true);
    voice.final("create", startedAt);
    await pass(1800);
    await answer(0, "Create a contact.");

    voice.interim("a contact", performance.now());
    voice.final("a contact", performance.now());
    await pass(DONE_MS);
    await answer(1, undefined);

    expect(wordsAndStops()).toEqual(["Create a contact."]);
  });

  it("sends words shown after a message that its recording does not hold", async () => {
    await saidAndSent(CONTACT);
    voice.interim(`${CONTACT} her phone is 555 0100`, startedAt);
    voice.final(`${CONTACT} her phone is 555 0100`, startedAt);

    await answer(0, "Create a contact, Anna Testenko.");
    await pass(DONE_MS);
    await answer(1, undefined);

    expect(wordsAndStops()).toEqual(["Create a contact, Anna Testenko.", "her phone is 555 0100"]);
  });

  it("records from those words on when what follows them had no known start", async () => {
    await saidAndSent(CONTACT);
    voice.final(`${CONTACT} her phone is 555 0100`, startedAt);
    await pass(300, true);
    voice.final("add a tie tell", undefined);

    await answer(0, "Create a contact, Anna Testenko.");
    await pass(DONE_MS);
    await answer(1, "Her phone is 555 0100. Add a title.");

    expect(wordsAndStops()).toEqual([
      "Create a contact, Anna Testenko.",
      "Her phone is 555 0100. Add a title.",
    ]);
  });

  it("sends a quiet answer of one word that the browser ends at once", async () => {
    voice.interim("the last name is", startedAt);
    await pass(800, true);
    voice.final("the last name is", startedAt);
    await pass(DONE_MS);
    await answer(0, "The last name is");
    await pass(1800);

    voice.final("Testenko", undefined);
    await pass(DONE_MS);
    await answer(1, undefined);

    expect(wordsAndStops()).toEqual(["The last name is", "Testenko"]);
  });

  it("records the words that the last recording does not hold from its end on", async () => {
    await saidAndSent(CONTACT);
    const endedAt = recordings?.at(-1)?.at ?? 0;
    voice.interim(`${CONTACT} her phone is 555 0100`, startedAt);
    await pass(3000);
    await answer(0, "Create a contact, Anna Testenko.");

    voice.final(`${CONTACT} her phone is 555 0100`, startedAt);
    await pass(DONE_MS);

    const last = recordings?.at(-1);
    expect(last?.at).toBeGreaterThan(endedAt);
    expect(last?.from).toBeLessThanOrEqual(endedAt);
  });

  it("puts words that the last recording lost before those said since", async () => {
    await saidAndSent(CONTACT);
    voice.final(`${CONTACT} her phone is 555 0100`, startedAt);
    await pass(1800);
    voice.final("and save it", performance.now());

    await answer(0, "Create a contact, Anna Testenko.");
    await pass(DONE_MS);
    await answer(1, undefined);
    await answer(2, undefined);

    expect(wordsAndStops()).toEqual([
      "Create a contact, Anna Testenko.",
      "her phone is 555 0100 and save it",
    ]);
  });

  it("sends words shown after a message that left without a recording's text", async () => {
    await saidAndSent("a contact");
    await answer(0, undefined);

    voice.interim("a contact for Anna Testenko", startedAt);
    voice.final("a contact for Anna Testenko", startedAt);
    await pass(DONE_MS);
    await answer(1, undefined);

    expect(wordsAndStops()).toEqual(["a contact", "for Anna Testenko"]);
  });

  it("sends one word shown after a message that left without a recording's text", async () => {
    await saidAndSent("the last name is");
    await pass(500);
    await answer(0, undefined);
    await pass(1800);

    voice.final("the last name is Testenko", startedAt);
    await pass(DONE_MS);
    await answer(1, undefined);

    expect(wordsAndStops()).toEqual(["the last name is", "Testenko"]);
  });

  it("does not send a last word that the browser only corrected", async () => {
    await saidAndSent(CONTACT);
    await answer(0, "Create a contact for Anna Testenko.");
    await pass(1800);

    voice.final(`${CONTACT} anchor`, startedAt);
    await pass(DONE_MS);
    await answer(1, undefined);

    expect(wordsAndStops()).toEqual(["Create a contact for Anna Testenko."]);
  });

  it("sends a 'no' after words that the recording spells otherwise", async () => {
    await saidAndSent("the name is Anna test");

    voice.final("the name is Anna test no", startedAt);
    await answer(0, "The name is Anna Testenko.");
    await pass(DONE_MS);

    expect(wordsAndStops()).toEqual(["The name is Anna Testenko.", "stop", "no"]);
  });

  it("sends the answer after a result that lost its last word", async () => {
    await saidAndSent(`${CONTACT} please`);
    await answer(0, "Create a contact for Anna Testenko, please.");
    voice.final(CONTACT, startedAt);

    voice.final("yes", performance.now());
    await pass(DONE_MS);

    expect(wordsAndStops()).toEqual(["Create a contact for Anna Testenko, please.", "yes"]);
  });

  it("stops a save for a correction of one word", async () => {
    voice.sendTyped("Yes, save it.");

    await saidAndSent("Hanna");

    expect(wordsAndStops()).toEqual(["Yes, save it.", "stop"]);
  });

  it("asks again for the text when one quiet word ends the sentence", async () => {
    voice.interim("her email is", startedAt);
    await pass(800, true);
    await pass(1200);
    voice.interim("her email is anna@example.com", startedAt);
    const shownAt = performance.now();
    await pass(DONE_MS);

    expect(recordings?.at(-1)?.at).toBeGreaterThan(shownAt);
  });

  it("does not record the last message again", async () => {
    voice.interim(CONTACT, startedAt);
    await pass(800, true);
    voice.final(CONTACT, startedAt);
    await pass(800);
    const endedAt = recordings?.[0]?.at ?? 0;
    await pass(50, true);
    voice.interim("her phone is 555 0100", performance.now());
    await pass(800, true);
    await pass(1800);

    expect(recordings?.at(-1)?.from).toBeGreaterThan(endedAt - 500);
  });

  it("sends one word said too quietly for the microphone", async () => {
    await saidAndSent("the address");
    await answer(0, "The address:");
    await pass(1800);

    voice.interim("the address anna@example.com", startedAt);
    await pass(300);
    voice.final("the address anna@example.com", startedAt);
    await pass(DONE_MS);
    await answer(1, undefined);

    expect(wordsAndStops()).toEqual(["The address:", "anna@example.com"]);
  });

  it.each(["add", "change", "her email is", "anna.testenko@"])(
    "waits longer after %j",
    async (words) => {
      voice.interim(words, startedAt);
      await pass(300, true);

      await pass(1800);
      await answer(0, "The text.");

      expect(wordsAndStops()).toEqual([]);
    },
  );

  it("sends only what is new when the recording of it gives no text", async () => {
    await saidAndSent(CONTACT);
    await answer(0, "Create a contact for Anna Testenko.");

    await pass(100, true);
    voice.interim(`${CONTACT} her phone is 555 0100`, startedAt);
    await pass(800, true);
    voice.final(`${CONTACT} her phone is 555 0100`, startedAt);
    await pass(DONE_MS);
    for (const [index] of (recordings ?? []).entries()) {
      await answer(index, undefined);
    }

    expect(wordsAndStops()).toEqual([
      "Create a contact for Anna Testenko.",
      "her phone is 555 0100",
    ]);
  });

  it("sends a refusal that only the last version of the words holds", async () => {
    await saidAndSent("save it");
    await answer(0, undefined);

    voice.final("don't save it", startedAt);
    await pass(DONE_MS);

    expect(wordsAndStops()).toEqual(["don't save it"]);
  });

  it("sends that refusal also after the words went out without it", async () => {
    await saidAndSent("save it");
    await answer(0, undefined);
    await pass(2100);

    voice.final("don't save it", startedAt);
    await pass(DONE_MS);
    await answer(1, undefined);

    expect(wordsAndStops().filter((entry) => entry !== "stop")).toEqual([
      "save it",
      "don't save it",
    ]);
  });

  it("sends a refusal shown late that the recording's text does not hold", async () => {
    await saidAndSent("save it");
    await answer(0, "Save it. Save it.");

    voice.final("save it don't save it", startedAt);
    await pass(DONE_MS);
    await answer(1, undefined);

    expect(wordsAndStops().filter((entry) => entry !== "stop")).toEqual([
      "Save it. Save it.",
      "don't save it",
    ]);
  });

  it("keeps the words before a pause when no recording gives a text", async () => {
    voice.final("the last name", startedAt);
    await pass(300, true);
    voice.interim("is Testenko", performance.now());
    await pass(500, true);
    await pass(1800);
    voice.final("is Testenko", performance.now());
    await pass(DONE_MS);
    for (const [index] of (recordings ?? []).entries()) {
      await answer(index, undefined);
    }

    expect(wordsAndStops()).toEqual(["the last name is Testenko"]);
  });

  it("takes the same words for new ones after the recognizer began anew", async () => {
    await saidAndSent("go on");
    await answer(0, undefined);
    voice.runEnded();

    voice.final("go on", performance.now());
    await pass(DONE_MS);
    await answer(1, undefined);

    expect(wordsAndStops()).toEqual(["go on", "go on"]);
  });

  it("does not ask for a text at every pause of a long story", async () => {
    for (let part = 0; part < 8; part += 1) {
      const heardAt = performance.now();
      voice.interim(`part ${part}`, heardAt);
      await pass(500, true);
      voice.final(`part ${part}`, heardAt);
      await pass(1300);
    }
    await pass(DONE_MS);

    expect(recordings).toHaveLength(3);
  });

  it("sends the words in a noisy room once the recognizer ended them", async () => {
    voice.interim(CONTACT, startedAt);
    await pass(800, true);
    voice.final(CONTACT, startedAt);
    await pass(1800, true);

    await answer(0, undefined);

    expect(wordsAndStops()).toEqual([CONTACT]);
  });

  it("sends a story without a pause before its recording gets too long", async () => {
    for (let part = 0; part < 60; part += 1) {
      voice.final("and then", performance.now());
      await pass(500, true);
    }

    expect(lines.length).toBeGreaterThan(1);
  });
});

describe("Given the agent's voice comes back through the microphone", () => {
  const VALUES =
    "Here is what the form holds. First name: Tetiana. Last name: Testenko. Phone: 555 0100.";

  it.each([
    {
      echo: "here is what the form holds first name Tishiana",
      whole: "here is what the form holds first name Tishiana last name Testenko no wait",
    },
    {
      echo: "name Tetiana last name Testenko",
      whole: "name Tetiana last name Testenko no wait",
    },
  ])("records from the user's words on when one result began with $echo", ({ echo, whole }) => {
    recordings = [];
    const heardAt = performance.now();
    speaker.speaking = true;
    speaker.current = VALUES;
    vi.advanceTimersByTime(4000);
    voice.interim(echo, heardAt);
    const echoAt = performance.now();
    vi.advanceTimersByTime(500);

    voice.interim(whole, heardAt);
    soundAt = performance.now();
    vi.advanceTimersByTime(DONE_MS);

    expect(recordings[0]?.from).toBe(echoAt - 1500);
  });

  it("stops the save for words that follow a request to create the contact", () => {
    voice.final("I already checked it please create the contact", performance.now());
    vi.advanceTimersByTime(DONE_MS);

    voice.interim("but the phone", performance.now());

    expect(wordsAndStops()).toEqual(["I already checked it please create the contact", "stop"]);
  });

  describe("when a final result can be the agent's own words", () => {
    beforeEach(() => {
      recordings = [];
      soundAt = performance.now();
      speaker.speaking = true;
      speaker.current = "The first name is Tetiana.";
      voice.final("Titanic", performance.now());
      vi.advanceTimersByTime(DONE_MS);
    });

    it("lets the agent speak on, and drops them when the recording holds only its voice", async () => {
      recordings?.at(-1)?.answer("The first name is Tetiana.");
      await vi.advanceTimersByTimeAsync(0);

      expect(stopped).toBe(0);
      expect(userTexts()).toEqual([]);
    });

    it("does not take the agent's next sentence in the recording for the user's", async () => {
      agentSaid("The first name is Tetiana.");
      speaker.current = LATER_QUESTION;

      recordings?.at(-1)?.answer("The first name is Tetiana. Shall I create this contact?");
      await vi.advanceTimersByTimeAsync(0);

      expect(stopped).toBe(0);
      expect(userTexts()).toEqual([]);
    });

    it("does not take a next sentence that has ended already for the user's either", async () => {
      agentSaid("The first name is Tetiana.");
      agentSaid(LATER_QUESTION);
      speaker.speaking = false;
      speaker.current = undefined;

      recordings?.at(-1)?.answer("Tatiana. Shall I create this contact?");
      await vi.advanceTimersByTimeAsync(0);

      expect(userTexts()).toEqual(["Tatiana."]);
    });

    it("keeps words that repeat the beginning of the sentence the agent was saying", async () => {
      recordings?.at(-1)?.answer("Olha Tatiana, the first name");
      await vi.advanceTimersByTimeAsync(0);

      expect(userTexts()).toEqual(["Olha Tatiana, the first name"]);
    });

    it.each([
      ["Tatiana.", "Tatiana."],
      [undefined, "Titanic"],
    ])("stops the agent when the recording holds %j", async (text, words) => {
      recordings?.at(-1)?.answer(text);
      await vi.advanceTimersByTimeAsync(0);

      expect(stopped).toBe(1);
      expect(userTexts()).toEqual([words]);
    });
  });

  it.each([
    { holds: "only the agent's voice", recorded: "The first name is Tetiana.", words: [] },
    { holds: "a name of the user's", recorded: "Tatiana.", words: ["Titanic"] },
  ])(
    "lets a recording without a known start tell only whose the words are: $holds",
    async ({ recorded, words }) => {
      recordings = [];
      soundAt = performance.now();
      speaker.speaking = true;
      speaker.current = "The first name is Tetiana.";

      voice.final("Titanic", undefined);
      vi.advanceTimersByTime(DONE_MS);
      expect(stopped).toBe(0);
      recordings.at(-1)?.answer(recorded);
      await vi.advanceTimersByTimeAsync(0);

      expect(stopped).toBe(words.length);
      expect(userTexts()).toEqual(words);
    },
  );

  it.each([
    { holds: "only its voice", recorded: "The first name is Tetiana.", words: [] },
    { holds: "a name of the user's", recorded: "Tatiana.", words: ["Tatiana."] },
  ])(
    "speaks on over words after its last sentence until the recording tells: $holds",
    async ({ recorded, words }) => {
      recordings = [];
      soundAt = performance.now();
      agentSaid("The first name is Tetiana.");
      voice.interim("Titanic", performance.now());
      speaker.speaking = true;
      speaker.current = QUESTION;

      vi.advanceTimersByTime(DONE_MS);
      expect(stopped).toBe(0);
      recordings.at(-1)?.answer(recorded);
      await vi.advanceTimersByTimeAsync(0);

      expect(stopped).toBe(words.length);
      expect(userTexts()).toEqual(words);
    },
  );

  it("keeps a correction that repeats the sentence the agent began after it", async () => {
    recordings = [];
    soundAt = performance.now();
    voice.final("no the last name is Testenka", performance.now());
    vi.advanceTimersByTime(DONE_MS);
    speaker.speaking = true;
    speaker.current = "The last name is Testenko now.";

    recordings.at(-1)?.answer("No, the last name is Testenka.");
    await vi.advanceTimersByTimeAsync(0);

    expect(userTexts()).toEqual(["No, the last name is Testenka."]);
  });

  it("does not interrupt the server after a yes for words that can be the agent's", async () => {
    voice.sendTyped("Yes, that's right.");
    recordings = [];
    soundAt = performance.now();
    speaker.speaking = true;
    speaker.current = "The first name is Tetiana.";

    voice.final("Titanic", performance.now());
    vi.advanceTimersByTime(DONE_MS);
    recordings.at(-1)?.answer("The first name is Tetiana.");
    await vi.advanceTimersByTimeAsync(0);

    expect(wordsAndStops()).toEqual(["Yes, that's right."]);
  });

  it("does not interrupt it for words shown between two sentences of the agent either", async () => {
    voice.sendTyped("Yes, that's right.");
    recordings = [];
    soundAt = performance.now();
    agentSaid("The first name is Tetiana.");
    voice.interim("Titanic", performance.now());
    speaker.speaking = true;
    speaker.current = QUESTION;

    vi.advanceTimersByTime(DONE_MS);
    recordings.at(-1)?.answer("The first name is Tetiana.");
    await vi.advanceTimersByTimeAsync(0);

    expect(wordsAndStops()).toEqual(["Yes, that's right."]);
  });

  it.each(["interim", "final"] as const)(
    "keeps a whole correction after a word that can be the agent's: %s",
    async (kind) => {
      const correction = "No, the last name is Testenko.";
      recordings = [];
      soundAt = performance.now();
      speaker.speaking = true;
      speaker.current = "The first name is Tetiana.";
      voice.final("Titanic", performance.now());
      agentSaid("The first name is Tetiana.");
      speaker.current = "The last name is Testenko.";

      voice[kind]("no the last name is Testenko", performance.now());
      speaker.speaking = false;
      speaker.current = undefined;
      voice.sentenceEnded("The last", "The last name is Testenko.");
      vi.advanceTimersByTime(DONE_MS);
      recordings.at(-1)?.answer(`Tatiana. ${correction}`);
      await vi.advanceTimersByTimeAsync(0);

      expect(userTexts()).toEqual([`Tatiana. ${correction}`]);
    },
  );

  it.each([
    { next: "the user's words", goOn: () => voice.interim("no wait", performance.now()) },
    {
      next: "more words that can be its own, in a pause of its voice",
      goOn: () => {
        speaker.speaking = false;
        voice.final("Tishiana", performance.now());
        speaker.speaking = true;
      },
    },
  ])("stops the agent once when words that can be its own go on with $next", async ({ goOn }) => {
    recordings = [];
    soundAt = performance.now();
    speaker.speaking = true;
    speaker.current = "The first name is Tetiana.";
    voice.final("Titanic", performance.now());

    goOn();
    // As the page's voice does once it is stopped.
    speaker.speaking = stopped === 0;
    vi.advanceTimersByTime(DONE_MS);
    recordings.at(-1)?.answer("Tatiana, no wait.");
    await vi.advanceTimersByTimeAsync(0);

    expect(stopped).toBe(1);
  });

  it.each([
    ["gave no text", undefined],
    ["repeats the browser", "Here is what the form holds. First name Anna. Last name save it."],
  ])(
    "asks for no save when a name was heard as 'save it' and the recording %s",
    async (_, text) => {
      recordings = [];
      soundAt = performance.now();
      speaker.speaking = true;
      speaker.current = "Here is what the form holds. First name: Anna. Last name: Savitsky.";

      voice.interim(
        "here is what the form holds first name Anna last name save",
        performance.now(),
      );
      voice.final(
        "here is what the form holds first name Anna last name save it",
        performance.now(),
      );
      vi.advanceTimersByTime(DONE_MS);
      recordings.at(-1)?.answer(text);
      await vi.advanceTimersByTimeAsync(0);

      expect(stopped).toBe(0);
      expect(userTexts()).toEqual([]);
    },
  );

  it.each([
    { what: "a change the user asks for", words: "change the name" },
    { what: "a refusal that came only as final", words: "no the last name is wrong" },
  ])("stops the agent at once for $what", ({ words }) => {
    recordings = [];
    soundAt = performance.now();
    speaker.speaking = true;
    speaker.current = "The first name is Tetiana.";

    voice.final(words, performance.now());

    expect(stopped).toBe(1);
  });

  it("stops the agent at once without a recording", () => {
    speaker.speaking = true;
    speaker.current = "The first name is Tetiana.";

    voice.final("Titanic", performance.now());

    expect(stopped).toBe(1);
  });

  it("lets the agent go on once the contact is saved", () => {
    voice.sendTyped("Yes, save it.");
    voice.formIs("closed");
    voice.formIs("open");

    voice.interim("no wait", performance.now());

    expect(wordsAndStops()).toEqual(["Yes, save it."]);
  });

  it("does not take the first request of a call for a permission to save", () => {
    voice.formIs("closed");
    voice.sendTyped("Please create a contact");

    voice.interim("for Anna Testenko", performance.now());

    expect(wordsAndStops()).toEqual(["Please create a contact"]);
  });

  it.each([
    { state: "it was close to the agent's words", begins: "the last name Testenka" },
    { state: "it began with a few of the agent's words", begins: "last name Testenko" },
  ])("records a correction from its first word on, though $state", ({ begins }) => {
    recordings = [];
    speaker.speaking = true;
    speaker.current = VALUES;
    vi.advanceTimersByTime(4000);
    const heardAt = performance.now();
    vi.advanceTimersByTime(800);
    voice.interim(begins, heardAt);
    vi.advanceTimersByTime(1000);

    voice.interim(`${begins} please change it`, heardAt);
    soundAt = performance.now();
    vi.advanceTimersByTime(DONE_MS);

    expect(recordings[0]?.from).toBe(heardAt - 1500);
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

  it("sends every part when the recognizer ends them one by one", () => {
    const heardAt = performance.now();
    voice.interim("create a contact for you", heardAt);
    agentBegins(SENTENCE);

    voice.final("create a contact", heardAt);
    voice.final("for you", heardAt);

    expect(userTexts()).toEqual(["create a contact for you"]);
  });

  it("stops the agent at once for them, though a recording is made", () => {
    recordings = [];
    soundAt = performance.now();
    const heardAt = performance.now();
    voice.interim("create a contact", heardAt);
    agentBegins(SENTENCE);

    voice.final("create a contact", heardAt);

    expect(stopped).toBe(1);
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
    [
      "create the contact",
      "The last name is Testenko.",
      "create the contact the last name is Testenka",
    ],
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
    await vi.advanceTimersByTimeAsync(DONE_MS);
    recordings[0]?.answer(recorded);
    await vi.advanceTimersByTimeAsync(0);

    expect(userTexts()).toEqual([words]);
  });

  it.each([
    ["please create the contact", "Here", "Please create the contact."],
    [
      "I already checked it please create the contact",
      "Here is",
      "I already checked it. Please create the contact.",
    ],
    ["yes save it", "Here", "Yes, save it."],
  ])("sends %j without the agent's %j after it", async (request, echo, recorded) => {
    recordings = [];
    const heardAt = performance.now();
    voice.interim(request, heardAt);
    agentBegins("Here is what the form holds. First name: Anna.");

    voice.final(`${request} ${echo}`, heardAt);
    await vi.advanceTimersByTimeAsync(DONE_MS);
    recordings[0]?.answer(recorded);
    await vi.advanceTimersByTimeAsync(0);

    expect(userTexts()).toEqual([recorded]);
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
    await vi.advanceTimersByTimeAsync(DONE_MS);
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
    await vi.advanceTimersByTimeAsync(DONE_MS);
    recordings
      .at(-1)
      ?.answer("Create a contact for Anna Testenko. I can create a contact for you.");
    await vi.advanceTimersByTimeAsync(0);

    expect(userTexts()).toEqual(["Create a contact for Anna Testenko."]);
  });

  it("does not make a permission of a recorded correction the agent's sentence repeats", async () => {
    recordings = [];
    const heardAt = performance.now();
    voice.interim("save it", heardAt);
    agentBegins(QUESTION);

    voice.final("save it the last name is Testenkova", heardAt);
    await vi.advanceTimersByTimeAsync(DONE_MS);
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

describe("one word over the agent's voice", () => {
  const ONE_WORD = "Testenko";

  beforeEach(() => {
    const sentence = "Here is what the form holds.";
    speaker = Object.assign(speaker, { speaking: true, current: sentence });
  });

  it("stops the agent at once when the microphone hears the user alone", () => {
    hearsOnlyUser = true;
    soundAt = performance.now();

    voice.interim(ONE_WORD, performance.now());

    expect(stopped).toBe(1);
  });

  it("stops it at once for a word the browser ended, without waiting for its recording", () => {
    hearsOnlyUser = true;
    recordings = [];
    soundAt = performance.now();

    voice.final(ONE_WORD, performance.now());

    expect(stopped).toBe(1);
  });

  it("keeps a permission to save when the agent is silent and the word is taken back", () => {
    hearsOnlyUser = true;
    speaker = Object.assign(speaker, { speaking: false, current: undefined });
    voice.formIs("open");
    voice.sendTyped("Yes, save it.");
    soundAt = performance.now();

    voice.interim(ONE_WORD, performance.now());
    voice.interim("", performance.now());

    expect(sent.filter((message) => message.type === "interrupt")).toEqual([]);
  });

  it("does not stop it when the microphone can hear the agent too", () => {
    soundAt = performance.now();

    voice.interim(ONE_WORD, performance.now());

    expect(stopped).toBe(0);
  });

  it("does not stop it when the microphone heard no voice", () => {
    hearsOnlyUser = true;
    soundAt = performance.now();
    vi.advanceTimersByTime(3000);

    voice.interim(ONE_WORD, performance.now());

    expect(stopped).toBe(0);
  });

  it("does not stop it when the page does not record the microphone", () => {
    hearsOnlyUser = true;

    voice.interim(ONE_WORD, performance.now());

    expect(stopped).toBe(0);
  });

  it("does not stop it for its own word, misheard", () => {
    hearsOnlyUser = true;
    soundAt = performance.now();

    voice.interim("farm", performance.now());

    expect(stopped).toBe(0);
  });
});
