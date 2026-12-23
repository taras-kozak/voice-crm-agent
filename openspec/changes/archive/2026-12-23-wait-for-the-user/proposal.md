## Why

The agent answered 0.7 seconds after the user's last word. People stop to think for about a second, so it talked over them in the middle of a thought.

## What Changes

- The page waits for 1.5 seconds of silence before it takes the user for done, also after a short "yes" or "no".
- After words a sentence does not end with ("her email is") it waits for 2.5 seconds.
- A refusal stops the agent at its first word, before the message with it is sent.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `voice-interface`: how long the page waits.

## Impact

- `src/client/voice-input.ts`, its tests, README.
