import { describe, expect, it } from "vitest";

import { FrameGate } from "./screencast.ts";

describe("FrameGate", () => {
  it("sends one frame, holds the newest of the rest, and sends it on confirmation", () => {
    const sent: string[] = [];
    const gate = new FrameGate((frame) => {
      sent.push(frame.toString());
      return true;
    });

    gate.offer(Buffer.from("frame-1"));
    gate.offer(Buffer.from("frame-2"));
    gate.offer(Buffer.from("frame-3"));
    gate.ack();

    expect(sent).toEqual(["frame-1", "frame-3"]);
  });

  it("does not wait for a confirmation of a frame the connection refused", () => {
    const sent: string[] = [];
    let connectionBusy = true;
    const gate = new FrameGate((frame) => {
      if (connectionBusy) {
        return false;
      }
      sent.push(frame.toString());
      return true;
    });

    gate.offer(Buffer.from("frame-1"));
    connectionBusy = false;
    gate.offer(Buffer.from("frame-2"));

    expect(sent).toEqual(["frame-2"]);
  });
});
