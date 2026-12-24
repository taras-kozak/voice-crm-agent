// Opens the microphone with the computer's own sound taken out of it, and keeps the last seconds,
// so an utterance can be cut out once the browser's recognizer has noticed it. Nothing leaves the
// page from here.
import { MAX_UTTERANCE_MS, SAMPLE_RATE } from "../shared/speech-audio.ts";

const TAP_ADDRESS = "/build/audio-tap.js";

/** Sound this many times louder than the quietest moment is speech, within these bounds. */
const SPEECH_TO_QUIET = 3;
const LOWEST_SPEECH_LEVEL = 200;
const HIGHEST_SPEECH_LEVEL = 600;
/** A recording that began this much later than asked for lacks the first words. */
const LATEST_START_MS = 1000;

/**
 * What to take out of the microphone, best first. The agent's voice is played by the system and not
 * by the page, so only "all" removes it. On a Mac that needs the user's permission to record the
 * system's sound: without it the browser ends the track, and the next one is tried.
 */
const ECHO_CANCELLATION = ["all", true] as const;

type EchoCancellation = (typeof ECHO_CANCELLATION)[number];

interface Piece {
  samples: Int16Array;
  /** When its last sample was heard, on the page's clock. */
  endedAt: number;
  level: number;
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

export interface RecorderEvents {
  /** The browser ended the track, and another one is being opened. */
  trackLost(): void;
  /** Another track took the place of one that ended, or none could be opened any more. */
  trackChanged(): void;
}

export class Recorder {
  private readonly events: RecorderEvents;
  private stream: MediaStream | undefined;
  private context: AudioContext | undefined;
  private pieces: Piece[] = [];
  /** When the microphone last heard something as loud as speech. */
  private soundAt: number | undefined;
  private startedAt: number | undefined;
  /** Counts starts and stops: a start that a stop overtook releases what it opened. */
  private run = 0;

  constructor(events: RecorderEvents) {
    this.events = events;
  }

  /** What the microphone hears without the computer's own sound; undefined when it is not open. */
  get track(): MediaStreamTrack | undefined {
    return this.stream?.getAudioTracks().find((track) => track.readyState === "live");
  }

  /** Whether the browser takes out all the computer plays: with less the agent can be heard. */
  get hearsOnlyUser(): boolean {
    // The DOM typings know only `boolean` here.
    const echoCancellation: unknown = this.track?.getSettings().echoCancellation;
    return echoCancellation === "all";
  }

  /** Never rejects: without a track the recognizer opens the microphone itself. */
  async start(keepsSound: boolean): Promise<void> {
    this.stop();
    await this.open(keepsSound, ECHO_CANCELLATION);
  }

  /** Releases the microphone and forgets what it heard. */
  stop(): void {
    this.run += 1;
    this.close();
  }

  private async open(
    keepsSound: boolean,
    [echoCancellation, ...weaker]: readonly EchoCancellation[],
  ): Promise<void> {
    if (echoCancellation === undefined) {
      return;
    }
    const run = this.run;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation, noiseSuppression: true, autoGainControl: true },
      });
    } catch {
      return;
    }
    if (run !== this.run) {
      release(stream);
      return;
    }
    this.stream = stream;
    // Only the browser ends a track this way; `release` sends no event.
    stream.getAudioTracks()[0]?.addEventListener("ended", () => {
      if (this.stream === stream) {
        this.reopen(keepsSound, weaker).catch(() => undefined);
      }
    });
    if (keepsSound) {
      // Not awaited: the recognizer needs only the track, and hears nothing until it has it.
      this.record(stream).catch(() => undefined);
    }
  }

  private async reopen(keepsSound: boolean, modes: readonly EchoCancellation[]): Promise<void> {
    const run = this.run;
    this.close();
    this.events.trackLost();
    await this.open(keepsSound, modes);
    if (run === this.run) {
      this.events.trackChanged();
    }
  }

  /** Without a recording the browser's own text is used, so a failure here is none of the call. */
  private async record(stream: MediaStream): Promise<void> {
    try {
      const context = new AudioContext({ sampleRate: SAMPLE_RATE });
      this.context = context;
      await context.audioWorklet.addModule(TAP_ADDRESS);
      if (this.stream !== stream) {
        return;
      }
      const tap = new AudioWorkletNode(context, "audio-tap", { numberOfOutputs: 0 });
      tap.port.addEventListener("message", (event: MessageEvent<Int16Array>) => {
        // A piece can still arrive after the stop or the end of its track: it is not part of the next
        // recording.
        if (this.stream === stream) {
          this.keep(event.data);
        }
      });
      tap.port.start();
      context.createMediaStreamSource(stream).connect(tap);
    } catch {
      // The recognizer still listens to the stream.
    }
  }

  private close(): void {
    if (this.stream !== undefined) {
      release(this.stream);
    }
    this.context?.close().catch(() => undefined);
    this.stream = undefined;
    this.context = undefined;
    this.pieces = [];
    this.soundAt = undefined;
    this.startedAt = undefined;
  }

  /** Whether the microphone's sound arrives, silent or not. */
  get recording(): boolean {
    return this.startedAt !== undefined;
  }

  /** When the last sound as loud as speech ended; undefined when there was none. */
  get lastSound(): number | undefined {
    return this.soundAt;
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
    const level = loudness(samples);
    this.startedAt ??= now;
    this.pieces.push({ samples, endedAt: now, level });
    while ((this.pieces[0]?.endedAt ?? now) < now - MAX_UTTERANCE_MS) {
      this.pieces.shift();
    }
    const quietest = Math.min(...this.pieces.map((piece) => piece.level));
    const speech = Math.max(
      LOWEST_SPEECH_LEVEL,
      Math.min(HIGHEST_SPEECH_LEVEL, quietest * SPEECH_TO_QUIET),
    );
    if (level > speech) {
      this.soundAt = now;
    }
  }
}

/** The root mean square of the samples. */
function loudness(samples: Int16Array): number {
  let sum = 0;
  for (const sample of samples) {
    sum += sample * sample;
  }
  return Math.sqrt(sum / samples.length);
}

function release(stream: MediaStream): void {
  for (const track of stream.getTracks()) {
    track.stop();
  }
}
