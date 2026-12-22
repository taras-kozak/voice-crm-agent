## Why

Slice 7 of `add-voice-contact-agent`, the plan for the voice-driven agent that creates a contact in EspoCRM's public demo. The page (slice 3) showed the agent's sentences and reported each as spoken at once. This slice makes the page speak them, and tell the server how far a sentence got when it is cut off: the agent's note about what the user heard depends on it. Speech recognition, barge-in by voice and the echo guard are the next slice.

## What Changes

- `src/client/browser-speaker.ts`: the agent's sentences are spoken with the browser's speech synthesis, one after another, with an English voice that runs on the device when there is one.
- Each sentence is reported to the server when it ends. A sentence cut off by Interrupt, Escape, a typed line or the end of the call is reported with the part that was spoken: the words before the last boundary event, or, for a voice that sends none, an estimate from the time spoken, cut back to a whole word and marked approximate. Sentences still waiting are reported as not spoken.
- A sentence the browser fails to speak, or one whose end event never comes, counts as spoken, so the call goes on; the sentence stands in the transcript either way.
- In a browser without speech synthesis the page behaves as before: sentences are shown and reported as spoken.
- The transcript keeps only the spoken part of a sentence the user interrupted and marks it. A sentence the end of the call cuts off stays whole.

## Capabilities

### Modified Capabilities

- `voice-interface`: adds speech synthesis, the report of speech progress and the cut-off by button, key or typed line; the transcript's cut-off lines and "speech stops when the call ends" are now built.

## Impact

- New code in `src/client/`; no new dependency. The bundle grows by the speaker.
- The page tests install a stand-in for the browser's speech objects, since headless Chromium has no voices.
- External system: the browser's speech synthesis. A voice that runs on the device needs no network.
