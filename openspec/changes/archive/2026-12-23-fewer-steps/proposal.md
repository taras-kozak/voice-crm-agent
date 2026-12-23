## Why

After "The contact is Anna Kovalenko" the user waited about 13 seconds until the form was filled and read out. The model was asked four times: open the list, open the form, fill it, read it out. Each request is a wait in silence, about 10 seconds together in the test call.

In the next test call the model said "I'm creating a contact for" with both names and passed on only the last one. Then the user corrected a name right after a pause: the request with the wrong name was already on its way, and the wrong name was typed after the correction was heard.

## What Changes

- `start_new_contact` takes the details the user has given. It opens the list and the form and types them in one go.
- The prompt tells the model to ask for every action it can already decide on in one reply, so the read-back can come with it.
- With details, `start_new_contact` needs both names, an empty one when the user has not said it.
- A reply that comes while the user goes on speaking waits for their words, and is dropped when they come.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `contact-agent`: opening and filling the form is one step.

## Impact

- `src/server/agent/agent.ts`, `tools.ts`, `prompt.ts`, `tool-results.ts` and their tests.
