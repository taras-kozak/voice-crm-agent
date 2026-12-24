## Context

What is tied to Gemini today, on `main` at `2283930`:

| Place                                | What                                                                         |
| ------------------------------------ | ---------------------------------------------------------------------------- |
| `agent/gemini-model.ts`              | translation of the conversation, tool schemas, the second request after 2 s  |
| `gemini.ts`                          | HTTP, retries, reading the stream, the key check, writing speech down        |
| `model-api.ts`, `agent.ts`           | `GeminiApiError`, the name `INVALID_ARGUMENT`, a sentence that says "Google" |
| `config.ts`, `session.ts`, `main.ts` | `GEMINI_*` settings, `geminiKey`                                             |
| page                                 | "Gemini API key", the link to Google's key page, the notice                  |

A backup model inside a call was built and dropped on 2026-12-24 (pull request 39, closed): two other Gemini models, asked in the middle of a call, went on with the user's sentence, made up a phone number and tried to save unasked. Connecting a model is not the same as the model working well. This plan therefore makes switching easy, and gives every switch a check.

## Goals / Non-Goals

**Goals:**

- Another supported model or company: one setting, no code.
- Another company: one entry in one file and its tests, nothing in the agent, the session or the page.
- Gemini behaves and answers as it does today.

**Non-Goals:**

- Changing the model inside a call. A call stays on the model it began with.
- Switching by itself when a company fails. See the open question.
- Another company for writing speech down. The setting and the seam are there; Gemini stays the only one.
- Prompts per model. One prompt serves all; a model that cannot follow it is not supported.

## Decisions

### The shape

```
settings: AGENT_MODEL, keys
        |
   llm/providers.ts     one entry per company
        |
   llm/sdk-model.ts     conversation <-> AI SDK, the same for all
        |
   llm/patience.ts      retries, second request after 2 s, time limit
        |
   agent/model.ts       the interface the loop already uses
        |
   agent.ts             does not change
```

An entry in `providers.ts` holds all that differs between companies:

- its id (`google`) and the name people know ("Google Gemini");
- the variable with the server's key, and the page where a visitor makes one;
- how to build the model from a key and a model name;
- how to check a key with a free request;
- how to read an error: `quota`, `key`, `malformed` or `unavailable`;
- the request options of its own, such as "do not store" at OpenAI.

A lint rule lets only `src/server/llm/` import `@ai-sdk/*`, so a company's name cannot leak back into the agent.

### AI SDK, provider packages only

`@ai-sdk/google`, `@ai-sdk/openai` and `@ai-sdk/anthropic` share one documented interface (`LanguageModelV4`, `doStream`). The server calls it directly.

Tried on 2026-12-24 against fake servers, versions 4.0.146, 4.0.141 and 4.0.125:

| Question                                               | Result                                                                                   |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Does it send a request again by itself?                | No, one request per call: our retries stay the only ones                                 |
| Do Gemini's thought signatures survive the round trip? | Yes, on the part they came with                                                          |
| Are tokens known for a request that was stopped?       | Yes for Gemini, from the raw pieces (`includeRawChunks`)                                 |
| Do errors carry the status and the reason?             | Yes, also an error in the middle of a stream                                             |
| Is a stream that closed early told apart?              | Yes, it ends as `interrupted`                                                            |
| Can thinking be turned down for all with one option?   | Yes: `reasoning`. OpenAI and Claude have no "minimal" and get "low"; "none" turns it off |

Rejected:

- **The whole `ai` package.** It brings 33 packages instead of nine, among them a client for Vercel's gateway and command-line helpers. What it adds (its own tool loop, retries) this agent already has in a form made for speech.
- **Own adapters.** No new packages, but every company's protocol would be ours to write and to follow.
- **A gateway such as OpenRouter.** One key for all, but one more company that hears the conversation, can fail and takes a fee. It can become an entry in `providers.ts` later.
- **The OpenAI-compatible addresses of Google and Anthropic.** Google calls its own beta, and Anthropic says its own is not meant for production.

### Settings

```
AGENT_MODEL=google/gemini-3.5-flash-lite     company/model
AGENT_REASONING=minimal                      none | minimal | low | medium | high
TRANSCRIBE_MODEL=google/gemini-transcribe-1  or "off": the browser's words are used
GEMINI_API_KEY=  OPENAI_API_KEY=  ANTHROPIC_API_KEY=
```

The server checks the names when it starts: an unknown company, or an old `GEMINI_MODEL`, stops the start with the fix in the message. On the hosted demo an unknown company stops the deploy before the running server is replaced; an old name set there never reaches the server, since the deploy passes on only the names it knows. Whether the company has the model is not checked, neither at the start nor by the health check: with a mistyped model name the deploy succeeds and the agent cannot answer, so a change of the model ends with a test call.

The second request after 2 seconds goes out at "none" and "minimal" only, as now: above that the silence is the model thinking.

### A switch on the hosted demo

```
gh variable set AGENT_MODEL --env demo --body "openai/gpt-6-luna"
gh workflow run Deploy
```

The deploy workflow can already be started by hand, and a run takes under a minute. The restart ends the calls that are open. Back is the same with the old value. `docs/deploy.md` gets these two lines and a rehearsal is part of the tasks.

Alternative: a page or an address for administrators that switches at run time. Rejected: a new way in to protect, for a gain of seconds.

### Keys

- The server's keys may all be set. Only the one of the company in `AGENT_MODEL` is used for the agent.
- A visitor's key belongs to that company too. The page has to say which one before the call, so the server answers it at `GET /model.json`: names and links, never a key.
- Speech is written down on the visitor's key when it is a key of the same company as `TRANSCRIBE_MODEL`. Otherwise the server's key of that company is used and counts against the daily budget. Without one, the browser's own words are used, as on a phone today.

### Checks before a model is trusted

1. **One set of tests for all companies.** The same scenarios (two tool calls, a cut-off reply, a spent quota, a refused key, silence, an early close, a stop by the user) run against a fake server that speaks each company's protocol.
2. **`pnpm check:agent`** runs its typed conversations on the model in `AGENT_MODEL`. It gets one more: the user names a contact without a phone or an email, and says "stop" while the form is read. It fails when the model saves unasked or gives a detail nobody said, also when the server's checks caught it.
3. **A call by voice.**

`docs/models.md` lists the models that passed, with the date and the median time to an answer.

## Risks / Trade-offs

- [Gemini gets slower or answers differently through the library] → the change to the library is a pull request of its own; before it is merged, the same conversations run on the old and the new code and the times are compared.
- [The library sends Gemini ids for tool calls that Gemini did not give, and two user turns in a row where one is sent now] → seen in the trial, not tried on the real API; the first task of that pull request is a run with a real key. If Gemini refuses it, the fetch hook of the package can put the request right.
- [OpenAI keeps requests by default] → the entry turns storing off, and a test pins it.
- [An error's text can quote the request] → only the kind and the status leave `llm/`, as today.
- [The library changes its interface in a new major version] → exact versions, and only two files touch it.
- [A paid key on an open site] → the daily budget stays. At the prices of 2026-12-24 (0.10 USD in, 0.50 USD out per million tokens for GPT-6 Luna and Claude Haiku 5.5) the default of 2 million tokens costs at most 1 USD a day. A spend limit at the company comes on top.
- [OpenAI and Claude are not tried with real keys] → until someone runs the check with a key, they are listed as "connected, not checked".

## Migration Plan

1. Three pull requests, each deployable by itself (see tasks).
2. The demo sets none of the old names, so its deploy needs no change. A local `.env` made from the example does: the server names the new setting on start.
3. Back: revert the pull request. A switch of the model alone needs no revert.

## Open Questions

- Should the server switch by itself when a company is down? It could, between calls only: after several failed calls new ones open on the next model of a list. Proposed answer: not now. First a second model has to pass the check, or the server would switch to one nobody has heard.
