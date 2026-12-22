import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FrameGate } from "./screencast.ts";

/** A gate over a connection that a test makes busy or free. */
function gateOver(connection: { busy: boolean }): { gate: FrameGate; sent: string[] } {
  const sent: string[] = [];
  const gate = new FrameGate((frame) => {
    if (connection.busy) {
      return false;
    }
    sent.push(frame.toString());
    return true;
  });
  return { gate, sent };
}

describe("FrameGate", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("sends one frame, holds the newest of the rest, and sends it on confirmation", () => {
    const { gate, sent } = gateOver({ busy: false });

    gate.offer(Buffer.from("frame-1"));
    gate.offer(Buffer.from("frame-2"));
    gate.offer(Buffer.from("frame-3"));
    gate.ack();

    expect(sent).toEqual(["frame-1", "frame-3"]);
  });

  it("does not wait for a confirmation of a frame the connection refused", () => {
    const connection = { busy: true };
    const { gate, sent } = gateOver(connection);

    gate.offer(Buffer.from("frame-1"));
    connection.busy = false;
    gate.offer(Buffer.from("frame-2"));

    expect(sent).toEqual(["frame-2"]);
  });

  it("never goes back to a refused frame once a newer one was sent", () => {
    const connection = { busy: true };
    const { gate, sent } = gateOver(connection);

    gate.offer(Buffer.from("frame-1"));
    connection.busy = false;
    gate.offer(Buffer.from("frame-2"));
    gate.ack();
    vi.runAllTimers();

    expect(sent).toEqual(["frame-2"]);
  });

  it("sends a refused frame once the connection is free, without another repaint", () => {
    const connection = { busy: true };
    const { gate, sent } = gateOver(connection);

    gate.offer(Buffer.from("frame-1"));
    vi.advanceTimersByTime(1000);
    connection.busy = false;
    vi.runAllTimers();

    expect(sent).toEqual(["frame-1"]);
  });

  it("sends nothing after it was stopped", () => {
    const connection = { busy: true };
    const { gate, sent } = gateOver(connection);

    gate.offer(Buffer.from("frame-1"));
    gate.stop();
    connection.busy = false;
    gate.offer(Buffer.from("frame-2"));
    vi.runAllTimers();

    expect(sent).toEqual([]);
  });
});
