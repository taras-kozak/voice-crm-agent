## Why

Slice 5 of `add-voice-contact-agent`, the plan for the voice-driven agent that creates a contact in EspoCRM's public demo. The driver, the call server, the page and the agent's tool schemas and Save check are archived as their own slices. This slice records the agent itself: the loop that sends the conversation to Claude, runs the tools a reply asks for while a sentence is spoken, and keeps the books when the user interrupts. With it a typed conversation on the page creates a contact; speech and the deployment stay open in `add-voice-contact-agent`.

## What Changes

- `src/server/agent/agent.ts`: the agent of one call, behind the `CallAgent` interface. It replaces the placeholder.
  - Streaming requests; a reply's tools run in order, each with one `tool_result`.
  - A tool's sentence is sent for speech when its action starts; the next action waits until the page reports the sentence as ended, or 6 seconds.
  - A reply is added to the history only once the user heard it to its end. An interrupted reply is dropped, and a note in the next user message says what the user heard.
  - Any user input during a turn is an interruption. A running action stops at its next safe point; tools not started report "Not executed". The next request waits for the user's words and the action's report, or 5 seconds without recognition activity.
  - `read_back` speaks the form, asks "Shall I create this contact?" and waits for the user; `save_contact` runs only when the Save check allows it.
  - A cap on requests per call, the day's token budget (counted on the server's credential only), a spoken ending that says whether the contact was saved, and a short sentence for API errors, whose details stay in the log as type and status.
  - Three timings logged per turn.
- `src/server/agent/model.ts`: the edge to the Claude API: `client.beta.messages.stream` with adaptive thinking, the configured effort, the server-side refusal fallback and prompt caching.
- `src/server/agent/prompt.ts`: the system prompt.
- `src/server/agent/speech.ts`, `tool-results.ts`: what was said and how it ended; what the model is told after each action, with CRM text inside the data block.
- Tests: the agent driven through the call server by a real WebSocket client, with a scripted model and the in-memory CRM.

## Capabilities

### Modified Capabilities

- `contact-agent`: adds the loop, narration, the append-only history and the interruption bookkeeping; the tool input, read-back and Save requirements now describe the tools as they run.
- `call-session`: the visitor's key is used for every request of its call and its usage is not counted; the cap on requests and the budget end a call with a spoken message; API errors reach the page as one short sentence.

## Impact

- New code in `src/server/agent/`; `src/server/placeholder-agent.ts` is removed; `src/server/main.ts` wires the real agent.
- `@anthropic-ai/sdk` is now used for requests, not only for the key check.
- External system: the Claude API, paid per token. Nothing in the test suite calls it. This slice was not run against the real model: the machine it was built on has no Claude credential. That run is `pnpm check:agent`, the next task.
