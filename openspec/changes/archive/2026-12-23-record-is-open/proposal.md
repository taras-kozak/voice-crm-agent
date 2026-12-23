## Why

After a save the agent asked "Would you like me to open the record?", while the browser already showed that record. For the next contact it then tried to open a form from the record's page, where that cannot be done, and had to go back to the list first.

## What Changes

- After a save the agent asks whether to add another contact, and does not offer to open the record.
- The result of a save tells the model what the browser shows and where the next contact starts.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `contact-agent`: what the agent says and does after a save.

## Impact

- `src/server/agent/prompt.ts`, `src/server/agent/tool-results.ts`, `src/server/agent/agent.ts`, a reminder in `scripts/agent-check/run.ts`. No new dependency.
- The open change `add-voice-contact-agent` holds the same requirement, so it changes with it.
