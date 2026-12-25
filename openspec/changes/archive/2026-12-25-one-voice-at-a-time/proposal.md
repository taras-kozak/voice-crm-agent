## Why

In the first call with a screen reader (VoiceOver in Chrome, 2026-12-25) the user heard two voices at once saying the same: the agent spoke a sentence, and VoiceOver read the line that appeared in the transcript for it.

## What Changes

- While the browser speaks the agent's sentences, new lines of the transcript are not announced. A screen reader can still go to the transcript and read them.
- Without a voice the lines are announced as before. If the voice fails in the middle of a call, the failed sentence and the lines after it are announced.
- A goodbye that the end of the call cuts off is announced whole: it may be the only word on whether the contact was saved.
- The end of the call is still announced, by the call status.

The user's own lines and the action lines are silent too while there is a voice. They appear when the agent speaks, so they would cover it, and the agent says itself what it does and reads the details back.

Rejected:

- Marking only the agent's lines as silent. The user's words and the actions would still be read over the agent's voice.
- Announcing a line after the agent finished it. The user would hear every sentence twice.
- Turning the agent's voice off for people with a screen reader. A page cannot know that there is one.

Not solved, and not ours to solve: a screen reader names each control the user moves to, also while the agent speaks.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `voice-interface`: when the transcript is announced.

## Impact

`src/client/main.ts`, `src/client/transcript.ts` and the speakers, which now report a failed voice. The page looks the same.
