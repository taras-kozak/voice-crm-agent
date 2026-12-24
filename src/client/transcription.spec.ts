import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { MAX_FRAME_BYTES } from "../shared/protocol.ts";
import { MAX_SAMPLES_PER_MESSAGE, TRANSCRIPTION_TIMEOUT_MS } from "../shared/speech-audio.ts";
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

it("sends the whole recording in order, in messages that fit into a frame", () => {
  const recording = Int16Array.from({ length: MAX_SAMPLES_PER_MESSAGE * 2 + 500 }, (_, at) => at);
  const messages: Int16Array[] = [];
  const transcription = new Transcription({
    recorder: { since: () => recording } as unknown as Recorder,
    send: () => undefined,
    sendAudio: (samples) => {
      messages.push(samples);
    },
  });

  void transcription.textSince(0, () => undefined);

  expect(messages.flatMap((samples) => [...samples])).toEqual([...recording]);
  expect(Math.max(...messages.map((samples) => samples.byteLength))).toBeLessThanOrEqual(
    MAX_FRAME_BYTES,
  );
});

it("gives each of two waiting utterances its own text, whichever is answered first", async () => {
  const ids: string[] = [];
  const transcription = new Transcription({
    recorder: { since: () => new Int16Array(10) } as unknown as Recorder,
    send: (message) => {
      if (message.type === "transcribe") {
        ids.push(message.id);
      }
    },
    sendAudio: () => undefined,
  });
  const first = transcription.textSince(0, () => undefined);
  const second = transcription.textSince(1, () => undefined);

  transcription.answered(ids[1] ?? "", "The last name is Testenko.");
  transcription.answered(ids[0] ?? "", "Create a contact.");

  expect(await second).toBe("The last name is Testenko.");
  expect(await first).toBe("Create a contact.");
});

it.each([
  [{ mobile: false, platform: "macOS" }, true],
  [{ mobile: false, platform: "Android" }, false],
  [{ mobile: true, platform: "Android" }, false],
  [undefined, false],
])("on %j records: %j", (userAgentData, records) => {
  expect(canRecord({ userAgentData, mediaDevices: {} } as unknown as Navigator)).toBe(records);
});
