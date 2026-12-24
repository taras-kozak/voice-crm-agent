## Context

The decisions behind the whole change are in `openspec/changes/switchable-model/design.md`. This slice prepares the ground and changes no request.

## Decisions

- **An entry per company, not a class per company.** `PROVIDERS` is a record: names, the variable of the key, and three functions (model, key check, writing speech down). `config.ts` takes the list of known companies from it, so a company cannot be allowed in a setting and missing in the code.
- **An error's meaning is decided where the company is known.** `gemini.ts` turns a status and Google's name for the error into a kind; the agent only picks a sentence for it.
- **Patience does not know HTTP.** `patience.ts` gets a function that asks once and reports four things: refused, accepted, a piece arrived, tokens so far. A failure after the API accepted a request is not tried again, as before.
- **An old setting stops the server.** Passing over it would run the server on another model than the one its owner chose, and nobody would notice.
- **`none` waits for the next slice.** Gemini's present requests have no such thinking level.
