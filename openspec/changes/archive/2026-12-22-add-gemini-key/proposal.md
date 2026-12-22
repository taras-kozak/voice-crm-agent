## Why

The hosted demo has no model credit of its own, so every visitor needs a key, and until now only a Claude key worked. A Claude key needs an account with paid credit. Google offers a free tier for Gemini, so a visitor should be able to choose.

## What Changes

- The page offers a choice between Claude and Gemini next to the key field, with a link to where each key is made and what a free Gemini key means.
- `start_call` names the provider of the key. The key is checked at that provider and the call runs on it there.
- The agent's loop, instructions, tools and Save check stay the same; a second model edge translates the conversation for the Gemini API.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `call-session`: a visitor's key may be for Claude or Gemini; `GEMINI_MODEL` in the configuration.
- `voice-interface`: the choice next to the key field.
- `contact-agent`: the loop on Gemini.

## Impact

- New files: `src/server/gemini.ts`, `src/server/agent/gemini-model.ts`, `src/server/model-api.ts`. No new dependency.
- A server credential is still Claude's only.
