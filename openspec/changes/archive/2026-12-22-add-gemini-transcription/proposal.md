## Why

The browser's speech recognition misheard almost every name and address in the first real call: "Anna Testenko" became "under Teslanco", and "a mail" became "a male". On the same recording from the same microphone, `gemini-transcribe-1` wrote both the name and the email address correctly. The agent cannot create a contact from words it never got.

## What Changes

- On a visitor's Gemini key, Gemini writes down what the user says. The browser still notices when the user speaks, so an interruption is as fast as before.
- Whenever Gemini gives no text, the browser's words are used.
- "Yes", "no" and other answers of one or two words go to the agent at once, unless an earlier utterance is still being written down.
- The page says that Google gets the recordings.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `voice-interface`: recording an utterance and sending its text.
- `call-session`: writing speech down on the visitor's key; `GEMINI_TRANSCRIBE_MODEL`.

## Impact

- New files: `src/server/transcriber.ts`, `src/server/speech-audio.ts`, `src/client/recorder.ts`, `src/client/transcription.ts`, `src/client/audio-tap.ts` (its own bundle, loaded by the audio thread). No new dependency.
- One more request to Google for each utterance, on the visitor's key.
- Calls on a Claude key keep the browser's recognition.
