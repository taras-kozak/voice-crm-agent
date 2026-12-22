import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { TRANSCRIPTION_TIMEOUT_MS } from "../server/speech-audio.ts";
import type { Recorder } from "./recorder.ts";
import { canRecord } from "./recorder.ts";
import { Transcription } from "./transcription.ts";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

it("gives up on a text the server never sends, but not before the server does", async () => {
  const transcription = new Transcription({
    recorder: { since: () => new Int16Array(10) } as unknown as Recorder,
    send: () => undefined,
    sendAudio: () => undefined,
  });
  let answer: string | undefined = "not yet";
  transcription
    .textSince(0)
    ?.then((text) => {
      answer = text;
    })
    .catch(() => undefined);

  await vi.advanceTimersByTimeAsync(TRANSCRIPTION_TIMEOUT_MS);
  expect(answer).toBe("not yet");
  await vi.advanceTimersByTimeAsync(5000);

  expect(answer).toBeUndefined();
});

it.each([
  [{ mobile: false, platform: "macOS" }, true],
  [{ mobile: false, platform: "Android" }, false],
  [{ mobile: true, platform: "Android" }, false],
  [undefined, false],
])("on %j records: %j", (userAgentData, records) => {
  expect(canRecord({ userAgentData, mediaDevices: {} } as unknown as Navigator)).toBe(records);
});
