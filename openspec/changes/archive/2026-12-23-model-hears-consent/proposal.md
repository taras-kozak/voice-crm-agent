## Why

In a call the user asked eight times, in plain words, to create the contact. The model understood each time and called `save_contact`, and each time the server refused: a word of the message was not in its list ("told", a misheard "love"), or the model had quoted it without the repeated words. After most refusals the form was read from the start again. The lists grew with every call and still fell behind how people talk.

## What Changes

- The model alone decides whether the user agreed, in any words. The lists of phrases no longer guard the save.
- The server keeps the checks that need no meaning: the form has not changed since, the message is the latest one and has not been used, and it is not the agent's own voice. The page marks words that cannot be that voice: typed ones, and spoken ones first heard after a pause.
- A form that was read, or that the user cut off, is not read again unless they ask: they only hear the question.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `contact-agent`: what allows a save, and when the form is read again.
- `voice-interface`: two scenarios that named the old check.

## Impact

- `src/server/agent/` (`save-gate.ts`, `agent.ts`, `prompt.ts`, `tools.ts`, `heard-details.ts`, `speech.ts`), and the mark on its way from `src/client/voice-input.ts` through `src/server/protocol.ts` and `session.ts`. The word lists move to `src/client/request-words.ts`, where the page still uses them to tell an answer from an echo. No new dependency.
