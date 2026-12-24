## 1. Gemini's name leaves the shared code

- [x] 1.1 `AGENT_MODEL`, `AGENT_REASONING` and `TRANSCRIBE_MODEL` in `config.ts`; an unknown company or an old name stops the start with the fix in the message
- [x] 1.2 `ModelApiError` with a kind (`quota`, `key`, `malformed`, `unavailable`) and a status instead of `GeminiApiError`; `agent.ts` and `transcriber.ts` read it
- [x] 1.3 `src/server/llm/providers.ts` with one entry, `google`; `main.ts`, `session.ts` and `scripts/check-agent.ts` take the model, the key and the key check from it
- [x] 1.4 New tries, the second request and the time limit in `llm/patience.ts`
- [x] 1.5 `.env.example`, `compose.yaml`, `deploy/settings.sh`, the workflow and the docs use the new names
