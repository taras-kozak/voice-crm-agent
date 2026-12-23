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
    .textSince(0, () => undefined)
    ?.then((text) => {
      answer = text;
    })
    .catch(() => undefined);

  await vi.advanceTimersByTimeAsync(TRANSCRIPTION_TIMEOUT_MS);
  expect(answer).toBe("not yet");
  await vi.advanceTimersByTimeAsync(5000);

  expect(answer).toBeUndefined();
});

it("lets what stops a save go ahead of the recording", () => {
  const order: string[] = [];
  const transcription = new Transcription({
    recorder: { since: () => new Int16Array(10) } as unknown as Recorder,
    send: (message) => {
      order.push(message.type);
    },
    sendAudio: () => {
      order.push("audio");
    },
  });

  void transcription.textSince(0, () => {
    order.push("stop");
  });

  expect(order).toEqual(["stop", "audio", "transcribe"]);
});

it.each([
  [{ mobile: false, platform: "macOS" }, true],
  [{ mobile: false, platform: "Android" }, false],
  [{ mobile: true, platform: "Android" }, false],
  [undefined, false],
])("on %j records: %j", (userAgentData, records) => {
  expect(canRecord({ userAgentData, mediaDevices: {} } as unknown as Navigator)).toBe(records);
});
