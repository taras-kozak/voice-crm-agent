## Why

When Gemini stays silent for 2 seconds, the same request goes out a second time, with the same chance of being slow. Google offers a priority tier for paid keys that handles a request before the usual ones. A visitor who brings such a key should get it where it helps most.

## What Changes

- The second request asks for the priority tier. The first one stays as it is.
- The log says on which tier Google handled the second request.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `contact-agent`: what the second request asks for, and what the log says about it.

## Impact

`src/server/llm/`, one field in the `model_request` line of the log, and the README. No new setting or dependency.
