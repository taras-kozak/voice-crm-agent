## Why

This is the first of three slices of `switchable-model`, whose goal is to move the agent to another company's model by a setting. Gemini's name was all over the server: in the settings, the errors, the retries, the key check and the live check. As long as it is, a second company means changes in all of those places.

## What Changes

- `AGENT_MODEL` (`google/gemini-3.5-flash-lite`), `AGENT_REASONING` and `TRANSCRIBE_MODEL` (or `off`) replace `GEMINI_MODEL`, `GEMINI_THINKING_LEVEL` and `GEMINI_TRANSCRIBE_MODEL`. **BREAKING**: with an old name set the server refuses to start and says what to write.
- All that belongs to a company is one entry in `src/server/llm/providers.ts`. Google is the only one.
- An API error carries what it means for the user (`quota`, `key`, `malformed`, `unavailable`), so the agent no longer reads Gemini's names.
- New tries, the second request after 2 seconds and the time limit are written once, for any company.
- The deploy passes the three settings on from the `demo` environment's variables, so the demo changes its model without a commit.

Nothing else changes for the user. The requests to Gemini are the same.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `contact-agent`: the loop runs on the model that a setting names; the sentence about a refused key names the company in use.
- `call-session`: the settings' names, and speech that can be switched off.

## Impact

- `src/server/llm/` holds `gemini.ts` and `gemini-model.ts`, moved, and `patience.ts` and `providers.ts`, new. `config.ts`, `model-api.ts`, `session.ts`, `transcriber.ts`, `main.ts`, `crm/browser.ts`, `agent/agent.ts` and `scripts/check-agent.ts` lose Gemini's name.
- `.env.example`, `deploy/settings.sh`, the deploy workflow, README and docs.
- No new dependency.
