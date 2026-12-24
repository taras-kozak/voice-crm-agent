import { afterEach, describe, expect, it, vi } from "vitest";

import { MAX_UTTERANCE_MS, SAMPLE_RATE } from "../shared/speech-audio.ts";
import { DailyBudget } from "./limits.ts";
import { ModelApiError } from "./model-api.ts";
import { Transcriber, type Transcribe } from "./transcriber.ts";

const TEXT = "Create a contact.";
const PIECE = Buffer.alloc(3200, 1);

function given(transcribe: Transcribe, budget?: DailyBudget) {
  const answers: [id: string, text: string | undefined][] = [];
  const transcriber = new Transcriber({
    transcribe,
    key: "a-key",
    budget,
    log: () => undefined,
    sessionId: "s",
    answer: (id, text) => {
      answers.push([id, text]);
    },
  });
  return { transcriber, answers };
}

function say(transcriber: Transcriber, id: string, ...pieces: Buffer[]): void {
  for (const piece of pieces) {
    transcriber.audio(piece);
  }
  transcriber.finish(id);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Given a page that asks for the text of utterances", () => {
  it.each([
    ["nothing was sent", []],
    ["only an empty message was sent", [Buffer.alloc(0)]],
    ["a sample is cut in half", [PIECE, Buffer.alloc(1)]],
  ])("answers without a text when %s, and does not ask the model", (_, pieces) => {
    const transcribe = vi.fn<Transcribe>();
    const { transcriber, answers } = given(transcribe);

    say(transcriber, "u1", ...pieces);

    expect(answers).toEqual([["u1", undefined]]);
    expect(transcribe).not.toHaveBeenCalled();
  });

  it("answers without a text when the model heard no words", async () => {
    const { transcriber, answers } = given(async () => " ");

    say(transcriber, "u1", PIECE);

    await vi.waitFor(() => {
      expect(answers).toEqual([["u1", undefined]]);
    });
  });

  it("does not write down the end of an utterance that was too long", async () => {
    const asked: number[] = [];
    const { transcriber, answers } = given(async (_key, pcm) => {
      asked.push(pcm.length);
      return TEXT;
    });
    const tooLong = Buffer.alloc((MAX_UTTERANCE_MS / 1000 + 2) * SAMPLE_RATE * 2);

    say(transcriber, "long", tooLong, PIECE);
    say(transcriber, "next", PIECE);

    await vi.waitFor(() => {
      expect(answers).toEqual([
        ["long", undefined],
        ["next", TEXT],
      ]);
    });
    expect(asked).toEqual([PIECE.length]);
  });

  it("writes down three at a time, and more once one of them is done", async () => {
    const done: (() => void)[] = [];
    const { transcriber, answers } = given(
      () =>
        new Promise((resolve) => {
          done.push(() => {
            resolve(TEXT);
          });
        }),
    );
    for (const id of ["u1", "u2", "u3", "u4"]) {
      say(transcriber, id, PIECE);
    }
    expect(answers).toEqual([["u4", undefined]]);

    done[0]?.();
    await vi.waitFor(() => {
      expect(answers).toContainEqual(["u1", TEXT]);
    });
    say(transcriber, "u5", PIECE);

    expect(done).toHaveLength(4);
  });

  it("answers without a text when the model takes too long", async () => {
    const limit = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(limit.signal);
    const { transcriber, answers } = given(
      (_key, _pcm, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            reject(new Error("too long"));
          });
        }),
    );
    say(transcriber, "u1", PIECE);

    limit.abort();

    await vi.waitFor(() => {
      expect(answers).toEqual([["u1", undefined]]);
    });
  });
});

describe("Given a call that the server pays for", () => {
  const SECOND = Buffer.alloc(SAMPLE_RATE * 2, 1);

  /** What the day's budget counted, found by the limit it reaches. */
  function counted(budget: DailyBudget): number {
    let left = 0;
    while (!budget.spent()) {
      budget.add(1);
      left += 1;
    }
    return LIMIT - left;
  }
  const LIMIT = 1000;

  it.each<[string, Transcribe, number]>([
    [
      "the tokens the API reports",
      async (_key, _pcm, _signal, onTokens) => {
        onTokens(41);
        return TEXT;
      },
      41,
    ],
    ["the length of the audio when it reports none", async () => TEXT, 32],
    [
      "the length of the audio when the request broke off",
      () => Promise.reject(new Error("gone")),
      32,
    ],
    [
      "nothing when the API refused the request",
      () => Promise.reject(new ModelApiError("quota", 429, "RESOURCE_EXHAUSTED")),
      0,
    ],
  ])("counts %s", async (_, transcribe, tokens) => {
    const budget = new DailyBudget(LIMIT);
    const { transcriber, answers } = given(transcribe, budget);

    say(transcriber, "u1", SECOND);

    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    expect(counted(budget)).toBe(tokens);
  });

  it("counts the length of the audio when the call ends before the answer", async () => {
    const budget = new DailyBudget(LIMIT);
    const { transcriber, answers } = given(
      (_key, _pcm, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            reject(signal.reason);
          });
        }),
      budget,
    );
    say(transcriber, "u1", SECOND);

    transcriber.close();

    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    expect(counted(budget)).toBe(32);
  });
});
