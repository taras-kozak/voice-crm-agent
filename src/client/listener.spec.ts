import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Listener } from "./listener.ts";

type Result = [text: string, isFinal: boolean];

let results: (at: number, ...list: Result[]) => void;
let heard: { text: string; isFinal: boolean; heardAt: number | undefined }[];

beforeEach(() => {
  vi.useFakeTimers();
  heard = [];
  const start = performance.now();
  class Recognition {
    continuous = false;
    interimResults = false;
    lang = "";
    onresult: ((event: SpeechRecognitionEvent) => void) | null = null;
    onerror = null;
    onend = null;
    start(): void {
      results = (at, ...list) => {
        vi.advanceTimersByTime(start + at - performance.now());
        const event = {
          resultIndex: 0,
          results: list.map(([transcript, isFinal]) =>
            Object.assign([{ transcript }], { isFinal }),
          ),
        };
        this.onresult?.(event as unknown as SpeechRecognitionEvent);
      };
    }
    abort(): void {
      this.onresult = null;
    }
  }
  const note = (isFinal: boolean) => (text: string, heardAt: number | undefined) => {
    if (text !== "") {
      heard.push({ text, isFinal, heardAt: heardAt === undefined ? undefined : heardAt - start });
    }
  };
  new Listener(Recognition, {
    interim: note(false),
    final: note(true),
    runEnded: () => undefined,
    failed: () => undefined,
    listening: () => undefined,
  }).start();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Given results that the browser ends long after their words were heard", () => {
  it("dates several interim results from the first of them", () => {
    results(0, ["create a", false]);
    results(500, ["create a", false], ["contact", false]);

    expect(heard.at(-1)).toEqual({ text: "create a contact", isFinal: false, heardAt: 0 });
  });

  it("gives no date to a result that ends without interim words", () => {
    results(500, ["yes", true]);

    expect(heard).toEqual([{ text: "yes", isFinal: true, heardAt: undefined }]);
  });

  it("dates the rest of a result that is split late from the first words", () => {
    results(0, ["the last", false]);
    results(900, ["the last name is Testenko Shall I create", false]);

    results(3000, ["the last name is Testenko", true], ["shall I create this contact", true]);

    expect(heard.slice(2)).toEqual([
      { text: "the last name is Testenko", isFinal: true, heardAt: 0 },
      { text: "shall I create this contact", isFinal: true, heardAt: 0 },
    ]);
  });

  it("dates new words as new when the result before them only lost a word", () => {
    results(0, ["add a phone numbers please", false]);

    results(3000, ["add a phone number", true], ["the last name", false]);

    expect(heard.at(-1)).toEqual({ text: "the last name", isFinal: false, heardAt: 3000 });
  });

  it.each<[string, Result[]]>([
    ["merges two results into one", [["the first name is Anna", true]]],
    [
      "empties a result",
      [
        ["the first name is Anna", true],
        ["", false],
      ],
    ],
  ])("dates what comes next as new when it %s", (_, after) => {
    results(0, ["the first name", false], ["is Anna", false]);
    results(1000, ...after);

    results(6000, ["the first name is Anna", true], ["the last name", false]);

    expect(heard.at(-1)).toEqual({ text: "the last name", isFinal: false, heardAt: 6000 });
  });
});
