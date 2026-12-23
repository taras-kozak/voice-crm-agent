import { afterEach, expect, it, vi } from "vitest";

import { Recorder } from "./recorder.ts";

/** The message ports of the audio threads, in the order they were opened. */
const ports: EventTarget[] = [];

afterEach(() => {
  vi.unstubAllGlobals();
});

function hear(port: EventTarget | undefined, samples: number[]): void {
  port?.dispatchEvent(new MessageEvent("message", { data: new Int16Array(samples) }));
}

it("keeps nothing that arrives from a microphone which was turned off", async () => {
  vi.stubGlobal("navigator", {
    mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) },
  });
  vi.stubGlobal(
    "AudioContext",
    class {
      audioWorklet = { addModule: async () => undefined };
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
  const recorder = new Recorder();
  await recorder.start();
  recorder.stop();
  await recorder.start();

  hear(ports[0], [1, 1]);
  hear(ports[1], [2, 2]);

  expect([...(recorder.since(0) ?? [])]).toEqual([2, 2]);
});
