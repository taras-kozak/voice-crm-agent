## Why

The demo offered two models, and only one of them was ever tried. Every test call, every fix to the voice and the choice of what the agent hears were made on Gemini. A reviewer who brought a Claude key would have got a call nobody had checked, without the recordings that make names and addresses right.

## What Changes

- The agent runs on Gemini only. The page asks for one key and has no choice of a provider.
- **BREAKING** `ANTHROPIC_API_KEY` and the `CLAUDE_*` settings are gone, and so is a stored `ant auth login`.
- Every call writes speech down, so the page is no longer told whether it does.
- `pnpm check:agent` runs on Gemini.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `call-session`: one credential, and a visitor's key without a provider.
- `contact-agent`: the loop no longer describes the Claude API.
- `voice-interface`: the key field and when speech is recorded.
- `code-quality-checks`: the variable the default suite runs without.

## Impact

- `src/server/`, `src/client/`, `public/`, `scripts/`, `deploy/`, `.github/workflows/deploy.yml`, docs. `@anthropic-ai/sdk` is removed; no new dependency.
