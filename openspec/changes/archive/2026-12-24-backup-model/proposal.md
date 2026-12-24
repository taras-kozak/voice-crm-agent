## Why

Gemini is at times overloaded: replies took up to 9 seconds in a test call. A slow request was already sent twice, but both times to the same overloaded model.

## What Changes

- A request that stays silent for 2 seconds also goes to a second model, and the first usable reply wins.
- A request refused as overloaded goes to the second model at once, while the first model is tried again.
- `GEMINI_BACKUP_MODEL` names the second model, `gemini-3.1-flash-lite` unless set. The same name as `GEMINI_MODEL` turns it off.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `contact-agent`: which model gets the copy of a request, and when.

## Impact

- `src/server/agent/gemini-model.ts`, `src/server/gemini.ts`, `src/server/config.ts`, their tests, README, `.env.example`.
