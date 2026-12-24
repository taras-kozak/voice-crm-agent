// How the page sends the user's speech to the server. No dependencies: the page bundle imports
// this file.

/** 16-bit mono samples, little-endian, at this rate. */
export const SAMPLE_RATE = 16_000;
/** The longest utterance that is transcribed; for a longer one the browser's text is used. */
export const MAX_UTTERANCE_MS = 30_000;
/** One binary message holds at most this many samples: it has to fit into a frame. */
export const MAX_SAMPLES_PER_MESSAGE = 8000;
/** The server gives a transcription this long. */
export const TRANSCRIPTION_TIMEOUT_MS = 6000;
