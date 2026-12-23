import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { MAX_UTTERANCE_MS } from "../server/speech-audio.ts";
import { Recorder } from "./recorder.ts";

/** The message ports of the audio threads, in the order they were opened. */
let ports: EventTarget[];
/** The microphone tracks, in the same order. */
let tracks: EventTarget[];
/** What the browser was asked for, each time a microphone was opened. */
let asked: MediaStreamConstraints[];
let addModule: () => Promise<void>;

beforeEach(() => {
  vi.useFakeTimers();
  // The fake clock begins at 0: what is heard comes after that.
  vi.advanceTimersByTime(100);
  ports = [];
  tracks = [];
  asked = [];
  addModule = async () => undefined;
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia: async (options: MediaStreamConstraints) => {
        asked.push(options);
        const track = Object.assign(new EventTarget(), { stop: () => undefined });
        tracks.push(track);
        return { getTracks: () => [track], getAudioTracks: () => [track] };
      },
    },
  });
  vi.stubGlobal(
    "AudioContext",
    class {
      audioWorklet = { addModule: () => addModule() };
      createMediaStreamSource = () => ({ connect: () => undefined });
      close = async () => undefined;
    },
  );
  vi.stubGlobal(
    "AudioWorkletNode",
    class {
      port = Object.assign(new EventTarget(), { start: () => undefined });
      constructor() {
        ports.push(this.port);
      }
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function givenRecorder(): Recorder {
  return new Recorder({ trackLost: () => undefined, trackChanged: () => undefined });
}

/** Until it records: a start ends sooner, once the microphone is open. */
async function start(recorder: Recorder): Promise<void> {
  await recorder.start(true);
  await vi.advanceTimersByTimeAsync(0);
}

function hear(port: EventTarget | undefined, samples: number[]): void {
  port?.dispatchEvent(new MessageEvent("message", { data: new Int16Array(samples) }));
}

it("keeps nothing that arrives from a microphone which was turned off", async () => {
  const recorder = givenRecorder();
  await start(recorder);
  recorder.stop();
  await start(recorder);

  hear(ports[0], [1, 1]);
  hear(ports[1], [2, 2]);

  expect([...(recorder.since(0) ?? [])]).toEqual([2, 2]);
});

it("keeps nothing that arrives late from a track which another one replaced", async () => {
  const recorder = givenRecorder();
  await start(recorder);
  tracks[0]?.dispatchEvent(new Event("ended"));
  await vi.advanceTimersByTimeAsync(0);

  hear(ports[0], [1, 1]);
  hear(ports[1], [2, 2]);

  expect([...(recorder.since(0) ?? [])]).toEqual([2, 2]);
});

it("asks the browser to take the computer's own sound, the agent's voice in it, out of the microphone", async () => {
  await givenRecorder().start(true);

  expect(asked).toMatchObject([{ audio: { echoCancellation: "all" } }]);
});

it("keeps recording when an earlier start fails after the microphone was turned on again", async () => {
  let fail: () => void = () => undefined;
  addModule = () =>
    new Promise((_resolve, reject) => {
      fail = () => {
        reject(new Error("no"));
      };
    });
  const recorder = givenRecorder();
  await start(recorder);
  recorder.stop();
  addModule = async () => undefined;
  await start(recorder);
  hear(ports[0], [1, 2]);

  fail();
  await vi.advanceTimersByTimeAsync(0);

  expect([...(recorder.since(0) ?? [])]).toEqual([1, 2]);
});

it("gives only what was heard after the moment asked for, in order", async () => {
  const recorder = givenRecorder();
  await start(recorder);
  hear(ports[0], [1, 1]);
  vi.advanceTimersByTime(100);
  const from = performance.now();
  vi.advanceTimersByTime(100);
  hear(ports[0], [2, 3]);
  vi.advanceTimersByTime(100);
  hear(ports[0], [4]);

  expect([...(recorder.since(from) ?? [])]).toEqual([2, 3, 4]);
});

it("tells a silent microphone from one that is not recorded", async () => {
  const recorder = givenRecorder();
  await start(recorder);
  const states = [recorder.recording];
  hear(ports[0], [0, 0]);
  states.push(recorder.recording);
  recorder.stop();
  states.push(recorder.recording);

  expect(states).toEqual([false, true, false]);
  expect(recorder.lastSound).toBeUndefined();
});

it("gives no recording of an utterance longer than it keeps", async () => {
  const recorder = givenRecorder();
  await start(recorder);
  const began = performance.now();
  for (let heardMs = 0; heardMs <= MAX_UTTERANCE_MS; heardMs += 1000) {
    hear(ports[0], [1]);
    vi.advanceTimersByTime(1000);
  }

  expect(recorder.since(began)).toBeUndefined();
  // It still records: a later utterance is there.
  expect(recorder.since(performance.now() - 2500)).toHaveLength(2);
});
