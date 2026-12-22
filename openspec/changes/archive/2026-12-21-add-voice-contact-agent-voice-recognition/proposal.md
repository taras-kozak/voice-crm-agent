## Why

Slice 8 of `add-voice-contact-agent`, the plan for the voice-driven agent that creates a contact in EspoCRM's public demo. With slice 7 the page speaks; with this one it listens. The user can now talk to the agent, and talk over it: the page stops the agent's voice at once, tells the server what was heard, and sends the user's words. The agent's own voice coming back through the microphone must not count as the user, so every result passes an echo guard first.

## What Changes

- `src/client/listener.ts`: the browser's speech recognition (continuous, interim results, English), running while a call is open. The browser ends a run after a silence; the page starts the next one. A refused microphone, a missing one, or three runs in a row that hear nothing and end within a second or lose the recognition service turn the microphone off with a visible reason, and nothing retries until the user presses the control.
- `src/client/echo-guard.ts`: a result made mostly (70 %) of the words of the sentence being spoken is the agent's echo and is dropped. For one second after a sentence, a result is an echo only if it is mostly that sentence and also holds most of it, so "create this contact" right after "Shall I create this contact?" still counts as the user. A result that spans several sentences, such as a read-back and its question, is an echo too.
- `src/client/voice-input.ts`: a result that passes the guard stops the agent's speech on the page (the same path as Interrupt and Escape), reports recognition activity to the server at most twice a second, shows the words in the transcript while they are recognized, and sends the final text as `user_text`.
- The microphone control: off before a call and after it, on during a call, a toggle for the user, disabled with a reason in a browser without speech recognition. The microphone is released when the call ends, whoever ends it.

## Capabilities

### Modified Capabilities

- `voice-interface`: adds the echo guard; speech recognition, barge-in by voice and the release of the microphone are now built.

## Impact

- New code in `src/client/`; no new dependency.
- The page tests install a stand-in recognizer, since a test cannot speak into a microphone.
- External system: the browser's speech recognition. In Chrome it sends the audio to Google; the page says so before the call.
- Not run with a real microphone: that needs a person, and it is tasks 1.2 to 1.4 and 5.7 of the parent change. The guard's share of words (70 %) is the voice spike page's default and its one-second tail a choice of this slice, until those runs give measured numbers.
