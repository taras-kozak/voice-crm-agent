## Why

In a call on Gemini the user waited 3 to 5 seconds for an answer. The log shows about one second until their words are written down, and then 1.1 to 5.9 seconds until the model's first sentence. The server asked the model for a "low" thinking level, while this model's own default is "minimal", the fastest one. The log could not tell thinking from new tries after an overload.

## What Changes

- Gemini is asked for the "minimal" thinking level; `GEMINI_THINKING_LEVEL` sets another one.
- The log holds, for each reply of the model, its time, the new tries and the thinking tokens.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `contact-agent`: the thinking level on Gemini and what the log says about a reply.

## Impact

- `src/server/config.ts`, `src/server/gemini.ts`, `src/server/agent/`, `.env.example`. No new dependency.
