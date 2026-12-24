## Why

The agent runs on Gemini only. When Google has an outage, changes a limit or withdraws a model, the demo stops, and moving to another company's model means writing code. A company that uses this agent has to be able to move to another model in a minute, by changing a setting.

The core is ready for that: the agent's loop sees a model through one small interface (`model.ts`), and the tools, the save checks and the check for made-up details do not know which model answers. Only the edges are tied to Gemini: the translation of the conversation, retries, errors, the key check, the settings and the page's texts.

## What Changes

- One setting, `AGENT_MODEL`, names the company and the model: `google/gemini-3.5-flash-lite`, `openai/gpt-6-luna`, `anthropic/claude-haiku-5-5`. The keys of several companies can be set at the same time, so a switch needs no new key in a hurry.
- On the hosted demo a switch is a changed variable and a restarted deploy: no commit, no build of new code.
- The model is called through the provider packages of the AI SDK. Everything a company needs is one entry in one file.
- What keeps a call pleasant (retries, the second request after 2 seconds, one short sentence on a failure) is written once and holds for every company.
- Writing speech down gets its own setting, `TRANSCRIBE_MODEL`, and stays on Gemini.
- The page names the company in use: in the notice about who gets the words, and at the field for the visitor's own key.
- `pnpm check:agent` runs the same conversations with the model in `AGENT_MODEL`. A model counts as supported only after it passed.
- **BREAKING**: `GEMINI_MODEL`, `GEMINI_THINKING_LEVEL` and `GEMINI_TRANSCRIBE_MODEL` are replaced by `AGENT_MODEL`, `AGENT_REASONING` and `TRANSCRIBE_MODEL`. The server refuses to start with an old name and says which new one to use.

For the reviewers: the demo can be moved off a failing model before they notice, and the code shows where one company ends and the agent begins.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `contact-agent`: the loop runs on the configured model of any supported company; errors are told apart by kind and not by Gemini's names; the live check covers the configured model.
- `call-session`: settings and keys per company; a visitor's key belongs to the company in use; the page can ask which one that is; speech is written down on its own model and key.
- `voice-interface`: the notice and the key field name the company in use.

## Impact

- New dependencies: `@ai-sdk/google`, `@ai-sdk/openai`, `@ai-sdk/anthropic` and `@ai-sdk/provider` (types), nine new packages in all.
- Server: `src/server/agent/gemini-model.ts` and the streaming half of `src/server/gemini.ts` go; `src/server/llm/` comes. `config.ts`, `session.ts`, `transcriber.ts`, `static.ts` and `main.ts` lose Gemini's name.
- Page: the notice, the key field and their texts.
- Deploy: `OPENAI_API_KEY` and `ANTHROPIC_API_KEY` as optional secrets, `AGENT_MODEL`, `AGENT_REASONING` and `TRANSCRIBE_MODEL` as optional variables.
- `.env.example`, README, `docs/deploy.md`, `docs/testing.md`.
