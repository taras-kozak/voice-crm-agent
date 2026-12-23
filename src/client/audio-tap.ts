// Runs in the browser's audio thread: passes the microphone's samples to the page in pieces of
// a tenth of a second. Built as a file of its own, because the audio thread loads it by address.

/** The audio thread's own globals. The DOM typings do not have them. */
declare const registerProcessor: (name: string, processor: unknown) => void;
declare const AudioWorkletProcessor: new () => { readonly port: MessagePort };

const PIECE_SAMPLES = 1600;

class AudioTap extends AudioWorkletProcessor {
  private piece = new Int16Array(PIECE_SAMPLES);
  private filled = 0;

  process(inputs: Float32Array[][]): boolean {
    for (const sample of inputs[0]?.[0] ?? []) {
      this.piece[this.filled] = Math.max(-1, Math.min(1, sample)) * 0x7fff;
      this.filled += 1;
      if (this.filled === PIECE_SAMPLES) {
        this.port.postMessage(this.piece, [this.piece.buffer]);
        this.piece = new Int16Array(PIECE_SAMPLES);
        this.filled = 0;
      }
    }
    return true;
  }
}

registerProcessor("audio-tap", AudioTap);
