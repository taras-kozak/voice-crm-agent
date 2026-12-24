## Why

The demo had two places for calls and is open to everyone. Nothing kept one visitor from holding both for as long as they liked, and then everybody else is told that the demo is busy.

## What Changes

- One address gets one call at a time, and half an hour of calls within any hour.
- One address may hold ten WebSocket connections.
- The page says which of the two limits on calls stopped the call, not only that the demo is busy.
- The demo has three places instead of two.
- After silence or the time limit the page says why it closed the call and how to start a new one.
- The log says whether the address of a call was known, never which one it was.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `call-session`: adds the limits for each address.

## Impact

`src/server/` (a new `address.ts`), two messages of the protocol, the page's texts, the README and `docs/deploy.md`. No new dependency or setting.
