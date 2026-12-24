## 1. Pull request: Gemini's name leaves the shared code (nothing changes for the user)

- [ ] 1.1 `AGENT_MODEL`, `AGENT_REASONING` and `TRANSCRIBE_MODEL` in `config.ts`; an unknown company or an old name stops the start with the fix in the message
- [ ] 1.2 `ModelApiError` with a kind (`quota`, `key`, `malformed`, `unavailable`) and a status instead of `GeminiApiError`; `agent.ts` and `transcriber.ts` read the kind
- [ ] 1.3 `src/server/llm/providers.ts` with one entry, `google`; `main.ts`, `session.ts` and `scripts/check-agent.ts` take the model, the key and the key check from it
- [ ] 1.4 Move retries, the second request and the time limit out of `gemini-model.ts` into `llm/patience.ts`, with their tests
- [ ] 1.5 `.env.example`, `compose.yaml`, `deploy/settings.sh`, the workflow and the docs use the new names

## 2. Pull request: Gemini through the AI SDK

- [ ] 2.1 With a real Gemini key, before anything else: a conversation with two tool calls, an interruption note after a tool result, and a thought signature sent back; record the times next to those of the present code
- [ ] 2.2 Add the packages at exact versions at least three days old
- [ ] 2.3 `llm/sdk-model.ts`: the conversation, tools, reasons to stop, tokens of a finished and of a stopped request
- [ ] 2.4 The common set of tests against a fake server, run for `google`
- [ ] 2.5 Remove `gemini-model.ts` and the streaming half of `gemini.ts`; the lint rule for `@ai-sdk/*`
- [ ] 2.6 A call by voice on the new code; no merge when the median time to an answer grew by more than 0.2 seconds

## 3. Pull request: OpenAI and Claude

- [ ] 3.1 Entries `openai` (storing off) and `anthropic`, each with its key check and errors; the common set of tests runs for both
- [ ] 3.2 `GET /model.json`; the page's notice, key field, link and messages name the company in use
- [ ] 3.3 Speech on a call whose key is of another company: the server's key and budget, or the browser's words
- [ ] 3.4 `OPENAI_API_KEY` and `ANTHROPIC_API_KEY` in the deploy, and kept from the browser's environment
- [ ] 3.5 The new conversation in `check:agent`, which fails on a made-up detail and on a save nobody asked for
- [ ] 3.6 `docs/models.md` with what was checked and when; `docs/deploy.md` with the two lines that switch the demo

## 4. On the hosted demo, with the maintainer

- [ ] 4.1 Rehearse a switch to another model and back without a commit, and note how long it took
- [ ] 4.2 With a paid key, if the maintainer gets one: `check:agent` and a call by voice on GPT-6 Luna or Claude Haiku 5.5
