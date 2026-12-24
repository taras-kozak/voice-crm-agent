## Why

The code is split by part: the page, the session, the agent, the CRM. Someone who reads it for the first time does not see what follows what, since one call goes through all of them and back.

`scripts/voice-spike/` adds to that. It is a trial page from before the real one, and nothing uses it.

## What Changes

- `docs/one-call.md` follows one call from start to end. Each step names the file and the function to open. The README links to it.
- `scripts/voice-spike/` and `pnpm spike:voice` are removed. What the trial was for is in the plan of `add-voice-contact-agent`.

Rejected:

- The same map as comments in the code. It would be spread over the files that it is meant to connect.
- A test that every function named in the map exists. It would test a document and not what somebody in a call gets. The definition of done asks for the update instead.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `repository-docs`: adds that one call is described step by step.

## Impact

Documents, one script in `package.json` and two files that nothing imports. The server and the page stay as they are.
