## Decisions

### Translate at the model's edge

The loop keeps its history in the shape of the Claude Messages API, and `gemini-model.ts` translates it on each request. A Gemini reply is kept whole in a block of its own next to its text and tool calls, because the API wants its thought signatures back exactly where they were. Alternative: a neutral history format for both. Rejected: it would rewrite a tested loop for no change a user sees.

### Plain `fetch`, not Google's SDK

`@google/genai` 3.12.0 adds 38 packages, one of them deprecated and one with an install script this repository blocks. The server needs one streaming request and one key check. The wire format was read from the SDK's own types and source, and the answer to an unknown key (400 with `API_KEY_INVALID`, not 401) from the API itself.

### `generateContent`, not the Interactions API

Google recommends its newer Interactions API for new code and calls `generateContent` fully supported. The older one is stateless: the server sends the whole history each time, as it does for Claude, so the history stays append-only. Moving later touches `gemini.ts` and `gemini-model.ts` only.

### No server key for Gemini

A visitor brings the Gemini key. A server key would open the free tier to other people through this demo, and Google's terms allow only paid use for an app offered to users in the EEA, Switzerland and the UK; the page tells the visitor that.

### A reduced tool schema

The API documents fewer JSON Schema keywords than zod writes, so patterns and lengths are left out of what Gemini gets. Every input is still checked against the full schema before a tool runs.

## Risks

- [No call has run on a real Gemini key yet] → the translation is tested against a fake API; the first real call shows whether the API accepts the requests and whether the model follows the instructions.
- [The free tier's limits are not published for this model] → a spent quota makes the agent say that the key has reached its usage limit, and the log names the reason.
