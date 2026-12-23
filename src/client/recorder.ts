// Keeps the last seconds of the microphone, so an utterance can be cut out once the browser's
// recognizer has noticed it. Nothing leaves the page from here.
import { MAX_UTTERANCE_MS, SAMPLE_RATE } from "../server/speech-audio.ts";

const TAP_ADDRESS = "/build/audio-tap.js";

/** A recording that began this much later than asked for lacks the first words. */
const LATEST_START_MS = 1000;

interface Piece {
  samples: Int16Array;
  /** When its last sample was heard, on the page's clock. */
  endedAt: number;
}

/**
 * Whether this browser can record while it recognizes speech. On phones the two take the
 * microphone from each other, so only a desktop Chrome or Edge records.
 */
export function canRecord(scope: Navigator): boolean {
  const { userAgentData } = scope as { userAgentData?: { mobile: boolean; platform: string } };
  // A tablet, or a phone that asks for desktop sites, does not call itself mobile.
  return (
    userAgentData?.mobile === false &&
    userAgentData.platform !== "Android" &&
    "mediaDevices" in scope
  );
}

export class Recorder {
  private stream: MediaStream | undefined;
  private context: AudioContext | undefined;
  private pieces: Piece[] = [];
  private startedAt: number | undefined;
  /** Counts starts and stops: a start that a stop overtook releases what it opened. */
  private run = 0;

  /** Never rejects: without a recording the browser's own text is used. */
  async start(): Promise<void> {
    this.stop();
    const run = this.run;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (run !== this.run) {
        release(stream);
        return;
      }
      this.stream = stream;
      const context = new AudioContext({ sampleRate: SAMPLE_RATE });
      this.context = context;
      await context.audioWorklet.addModule(TAP_ADDRESS);
      if (run !== this.run) {
        return;
      }
      const tap = new AudioWorkletNode(context, "audio-tap", { numberOfOutputs: 0 });
      tap.port.addEventListener("message", (event: MessageEvent<Int16Array>) => {
        // A piece can still arrive after the stop: it is not part of the next recording.
        if (run === this.run) {
          this.keep(event.data);
        }
      });
      tap.port.start();
      context.createMediaStreamSource(stream).connect(tap);
    } catch {
      if (run === this.run) {
        this.stop();
      }
    }
  }

  /** Releases the microphone and forgets what it heard. */
  stop(): void {
    this.run += 1;
    if (this.stream !== undefined) {
      release(this.stream);
    }
    this.context?.close().catch(() => undefined);
    this.stream = undefined;
    this.context = undefined;
    this.pieces = [];
    this.startedAt = undefined;
  }

  /** What was heard since this moment, or undefined when there is none or it is too long. */
  since(from: number): Int16Array<ArrayBuffer> | undefined {
    const pieces = this.pieces.filter((piece) => piece.endedAt > from);
    const late = (this.startedAt ?? Infinity) - from > LATEST_START_MS;
    if (pieces.length === 0 || late || performance.now() - from > MAX_UTTERANCE_MS) {
      return undefined;
    }
    const all = new Int16Array(pieces.reduce((sum, piece) => sum + piece.samples.length, 0));
    let offset = 0;
    for (const { samples } of pieces) {
      all.set(samples, offset);
      offset += samples.length;
    }
    return all;
  }

  private keep(samples: Int16Array): void {
    const now = performance.now();
    this.startedAt ??= now;
    this.pieces.push({ samples, endedAt: now });
    while ((this.pieces[0]?.endedAt ?? now) < now - MAX_UTTERANCE_MS) {
      this.pieces.shift();
    }
  }
}

function release(stream: MediaStream): void {
  for (const track of stream.getTracks()) {
    track.stop();
  }
}
