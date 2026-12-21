// What the user heard of a sentence that was cut off, and which voice speaks. Pure functions:
// the browser's speech objects stay in `browser-speaker.ts`.

/** A voice at the default rate speaks about one character in this many milliseconds. */
const MS_PER_CHARACTER = 65;

/**
 * The words before the one a boundary event points at. The event comes when the voice
 * starts a word, so the user heard everything before that position.
 */
export function spokenBefore(text: string, charIndex: number): string {
  return text.slice(0, Math.max(0, Math.min(charIndex, text.length))).trimEnd();
}

/** An estimate of the part spoken after this long, cut back to a whole word. */
export function estimateSpoken(text: string, elapsedMs: number): string {
  const count = Math.floor(Math.max(0, elapsedMs) / MS_PER_CHARACTER);
  if (count >= text.length) {
    return text;
  }
  const cut = text.slice(0, count);
  if (/\s/.test(text.charAt(count))) {
    return cut.trimEnd();
  }
  const lastSpace = cut.search(/\s\S*$/);
  return lastSpace < 0 ? "" : cut.slice(0, lastSpace).trimEnd();
}

interface VoiceTraits {
  readonly lang: string;
  /** True for a voice that runs on the device: it needs no network and sends boundary events. */
  readonly localService: boolean;
}

/**
 * An English voice that runs on the device, US English first. Undefined when there is none:
 * the browser then speaks with its default voice.
 */
export function pickVoice<T extends VoiceTraits>(voices: readonly T[]): T | undefined {
  const local = voices.filter(
    (voice) => voice.localService && voice.lang.toLowerCase().startsWith("en"),
  );
  return local.find((voice) => voice.lang.replace("_", "-").toLowerCase() === "en-us") ?? local[0];
}
