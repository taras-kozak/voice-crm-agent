## Decisions

- **Remove it, not hide it.** A second model behind a setting would still need its own voice tests with each change to the prompt or the tools.
- **The model stays behind an interface.** `agent/model.ts` keeps the loop apart from the API, which the scripted model of the tests needs anyway. Another model can come back there.
- **Messages keep their shape.** The history still uses `tool_use` and `tool_result` blocks, now types of this repository, and `agent/gemini-model.ts` translates them.

## Risks

- When Google is down or refuses the key, there is no second provider: the call says so and the visitor can try again or bring a key.
- An `ANTHROPIC_API_KEY` secret left on GitHub is no longer read. The maintainer can delete it.
