## Why

Slice 2 of `add-voice-contact-agent`, the plan for the voice-driven agent that creates a contact in EspoCRM's public demo. Slice 1, the browser driver, is archived as `2026-12-21-add-voice-contact-agent-crm-driver`. This slice records what is built next: the server a call runs on. Everything that guards the server and the maintainer's credits is in place before a model is connected: who may open a call, what a connection may send, how many calls run at once and for how long, and whose Claude credential pays. The page, the agent loop, speech and the deployment stay open in `add-voice-contact-agent`.

## What Changes

- `src/server/protocol.ts`: every message between the page and the server: zod schemas for those the page sends, a TypeScript type for those the server sends. During a call a message that does not match is ignored; a frame over 16 KB closes the connection.
- `src/server/server.ts`, `static.ts`, `main.ts`: one HTTP server for the page's files (inside `public/` only, with `nosniff` and a Content Security Policy), a health address, and the WebSocket on the same port, upgraded only for an allowed `Origin`.
- `src/server/session.ts`: one call per connection. `start_call` is checked in order: access code, a free place, a Claude credential (the server's, or the visitor's key after a free check), the day's budget. Only then a browser starts. The call ends on End call, disconnect, idle time, maximum duration or an unreachable CRM, and each ending closes the browser and frees the place.
- `src/server/limits.ts`: the access code compared in constant time, the cap on calls at once, the daily token budget.
- `src/server/claude.ts`: whether the server has a credential of its own, and the free check of a visitor's key. A server without a credential starts and asks every call for a key.
- `src/server/screencast.ts`: the browser's screen as JPEG frames, one in flight at a time; frames the page has not confirmed are dropped, the newest one is kept.
- `src/server/call-agent.ts`: the interface the agent loop will implement, and a placeholder behind it for this slice.
- Tests: the server driven by a real WebSocket client on a real port, with fakes passed in at the edge (the CRM browser, the key check, the agent).

## Capabilities

### New Capabilities

- `call-session`: the HTTP and WebSocket server, one isolated browser per call, the live screen stream, configuration, the checks on who may connect and what they may send, and limits on sessions and cost. The turn cap, the budget count per request and the container are added by later slices.

## Impact

- New code in `src/server/`: `protocol.ts`, `server.ts`, `static.ts`, `session.ts`, `limits.ts`, `claude.ts`, `screencast.ts`, `call-agent.ts`, `placeholder-agent.ts`, `message-text.ts`, `log.ts`, `main.ts`, `crm/call.ts`, and the test support in `testing/`.
- `ws` and `@anthropic-ai/sdk` get their first users; `knip.json` no longer lists them as unused on purpose.
- New scripts: `dev` and `start`. There is no page yet: `/healthz` answers and `/` is 404 until the next slice adds `public/`.
- External systems: none new. A call logs in to the public EspoCRM demo, as the driver's live check does.
