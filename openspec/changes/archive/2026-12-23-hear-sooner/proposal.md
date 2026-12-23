## Why

In a test call the agent went on speaking for a moment when the user talked over it, and a corrected last name ("the last name is Testenko, sorry" and then "Kovalenko") was typed in its first version until the user said "no".

## What Changes

- One word stops the agent when the microphone hears the user alone. It took two before.
- Words that follow before the agent answered are marked as going on from the last message and correcting it.
- The prompt says that the later of two values for one field counts, whatever stands between them.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `voice-interface`: what stops the agent.
- `contact-agent`: how a correction reaches the model.

## Impact

- `src/client/` (`echo-guard.ts`, `voice-input.ts`, `recorder.ts`, `main.ts`), `src/server/agent/` (`agent.ts`, `prompt.ts`).
