## Why

After "The contact is Anna Kovalenko" the user waited about 13 seconds until the form was filled and read out. The model was asked four times: open the list, open the form, fill it, read it out. Each request is a wait in silence, about 10 seconds together in the test call.

## What Changes

- `start_new_contact` takes the details the user has given. It opens the list and the form and types them in one go.
- The prompt tells the model to ask for every action it can already decide on in one reply, so the read-back can come with it.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `contact-agent`: opening and filling the form is one step.

## Impact

- `src/server/agent/agent.ts`, `tools.ts`, `prompt.ts`, `tool-results.ts` and their tests.
