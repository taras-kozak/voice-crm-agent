## Why

A review of the whole project found two faults in the agent, both reproduced with a scripted model:

- The check against made-up details asked whether the user had given any email address or phone number in the call. After a first contact with an address, an address the model made up for a second contact was saved.
- When a reply holds text next to an action, only the action runs. The text stays in the history, so the model believes the user heard it, a question included.

## What Changes

- The check looks at the messages about the contact in progress. What was said before it counts only when it holds the value itself.
- The next request tells the model that the text next to its actions was not spoken. The log records how often this happens.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `contact-agent`: which words count as a given detail, and text next to an action.

## Impact

- `src/server/agent/` (`heard-details.ts`, `agent.ts`, `prompt.ts`), `README.md`.
