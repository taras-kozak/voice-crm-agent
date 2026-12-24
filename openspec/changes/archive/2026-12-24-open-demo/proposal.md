## Why

The hosted demo is a test server that anyone may try. The access code kept out the people it is for: opened by its plain address, the page only said that the link is incomplete.

## What Changes

- The server starts on a network address without an access code.
- The deploy no longer asks for, sends or creates `ACCESS_CODE`: the demo opens at `https://<host>/`.
- `ACCESS_CODE` stays as an optional setting for whoever wants a closed server.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `call-session`: a network address no longer needs a code.

## Impact

- `src/server/config.ts`, `deploy/`, the deploy workflow, their tests, README, `docs/deploy.md`, `.env.example`.
