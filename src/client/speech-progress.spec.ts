import { describe, expect, it } from "vitest";

import { estimateSpoken, pickVoice, spokenBefore } from "./speech-progress.ts";

const SENTENCE = "The contact is Anna Kovalenko";

describe("spokenBefore", () => {
  it("gives the words before the word the voice has just started", () => {
    const startOfAnna = SENTENCE.indexOf("Anna");

    expect(spokenBefore(SENTENCE, startOfAnna)).toBe("The contact is");
  });

  it("gives nothing for a boundary at the start", () => {
    expect(spokenBefore(SENTENCE, 0)).toBe("");
  });

  it("gives the whole sentence for a position past its end", () => {
    expect(spokenBefore(SENTENCE, 500)).toBe(SENTENCE);
  });
});

describe("estimateSpoken", () => {
  it("gives nothing when no time has passed", () => {
    expect(estimateSpoken(SENTENCE, 0)).toBe("");
  });

  it("never ends in the middle of a word", () => {
    const words = SENTENCE.split(" ");
    const prefixes = words.map((_, count) => words.slice(0, count).join(" "));

    for (let elapsedMs = 0; elapsedMs <= 3000; elapsedMs += 37) {
      expect([...prefixes, SENTENCE]).toContain(estimateSpoken(SENTENCE, elapsedMs));
    }
  });

  it("grows with the time spoken", () => {
    const early = estimateSpoken(SENTENCE, 500);
    const later = estimateSpoken(SENTENCE, 1500);

    expect(later.length).toBeGreaterThan(early.length);
    expect(later.startsWith(early)).toBe(true);
  });

  it("gives the whole sentence after a long time", () => {
    expect(estimateSpoken(SENTENCE, 60_000)).toBe(SENTENCE);
  });
});

describe("pickVoice", () => {
  const network = { name: "Network English", lang: "en-US", localService: false };
  const british = { name: "Local British", lang: "en-GB", localService: true };
  const american = { name: "Local American", lang: "en_US", localService: true };
  const german = { name: "Local German", lang: "de-DE", localService: true };

  it("prefers a US English voice that runs on the device", () => {
    expect(pickVoice([network, german, british, american])).toBe(american);
  });

  it("takes another English voice on the device when there is no US one", () => {
    expect(pickVoice([network, german, british])).toBe(british);
  });

  it("leaves the choice to the browser when no English voice runs on the device", () => {
    expect(pickVoice([network, german])).toBeUndefined();
  });
});
