## Why

When the user's internet goes away for 10 to 15 seconds, the call is over: the form, the conversation and a contact that is not saved yet are lost, and the user starts again. The page may not even notice for a while, since a browser does not close a WebSocket when the network goes. And when a call ends right after Save was clicked, for this or any other reason, the server closes the browser without waiting, so nobody learns whether the contact was stored.

## What Changes

- After a lost connection the server keeps the call for 30 seconds: the browser, the form and the conversation stay.
- The page notices a silent connection by itself, says that it is reconnecting, and returns to the same call. What either side sent in between arrives once and in order.
- A clicked save is finished before the call's browser is closed, and the log says how it ended.
- A closed or reloaded tab still ends the call at once.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `call-session`: a call outlives its connection for a limited time, and a clicked save outlives its call.
- `contact-agent`: words from before the return allow no save.
- `voice-interface`: the page finds out that the connection is gone and returns to the call.

## Impact

- `src/server/session.ts`, `server.ts`, `protocol.ts`, `screencast.ts`, `transcriber.ts`, the agent's `close`; `src/client/connection.ts`, `main.ts`, `messages.ts`; `main.ts` and `compose.yaml` for a save during a stop.
- New messages: `resume_call` and `ping` from the page, `call_resumed`, `call_gone` and `pong` from the server. `call_started` carries a secret for the return.
- A call whose user is gone for good holds its place up to 30 seconds longer once the server has noticed.
- Finishes task 7.4 of `add-voice-contact-agent`.
