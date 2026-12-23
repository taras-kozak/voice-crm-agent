## Why

The owner of the demo types a Gemini key into the page before every call. The server can hold a Claude key of its own, but not one for Gemini.

## What Changes

- `GEMINI_API_KEY` gives the server a Gemini key. Calls without a visitor's key run on it.
- The deploy passes it from the `demo` environment's secrets on GitHub.
- The notice next to Start call says that Google gets the audio when the agent runs on Gemini.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `call-session`: which credential a call without a key runs on.
- `contact-agent`: the Gemini loop also runs on the server's key.
- `voice-interface`: the notice before a call.

## Impact

- `src/server/` (`call-key.ts`, `config.ts`, `session.ts`, `agent/model-for.ts`), `public/index.html`, `deploy/`, `.github/workflows/deploy.yml`, docs. No new dependency.
