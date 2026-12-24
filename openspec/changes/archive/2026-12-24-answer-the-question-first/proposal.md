## Why

In a full run of `pnpm check:agent` two replies were not right. Asked which accounts there are together with a new contact, the agent looked them up, did not name them and asked whether to save. Asked what it had filled in, it did not say that nothing was saved.

## What Changes

- The prompt tells the agent to answer the user's question before it reads the form back, since the read-back ends its turn with a question of its own.
- Asked what it has done, the agent always says whether the contact on the form is saved, also when the CRM did not confirm the save.

Rejected: a check in code that finds a question in the user's words. It would be a list of phrases; the model understands the question already.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `contact-agent`: adds that a question is answered first, and that the agent says whether the contact is saved.

## Impact

The system prompt and the description of `read_back`. Only a run with the real model shows how it follows them.
