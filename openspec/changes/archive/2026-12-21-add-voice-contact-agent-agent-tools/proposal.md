## Why

Slice 4 of `add-voice-contact-agent`, the plan for the voice-driven agent that creates a contact in EspoCRM's public demo. The driver, the call server and the page are archived as their own slices. This slice records the parts of the agent that hold whatever the model does: what a tool call may contain, when a save may run, what the user hears before a save, and how text written by strangers in the CRM reaches the model. They are pure functions, so they are built and tested before the loop that calls them.

## What Changes

- `src/server/agent/tools.ts`: twelve tools, one per driver action plus `read_back`. Each input is one zod schema; the definition for the model and the check of a call both come from it. Tools that change the screen require `say`. An email must be an address and a record id must look like one.
- `src/server/agent/save-gate.ts`: `checkSave` decides whether a save may run. It needs a read-back heard to its end after the last form change, the model's quote in the user's latest message after that read-back, and that message a plain permission: no question mark or symbol, and nothing but answers, requests and courtesy from fixed lists, in that order. A message without the word "save" counts only as the answer to the read-back's save question, and only when no other message since the read-back speaks against it.
- `src/server/agent/read-back.ts`: the sentence the user hears before a save, built from the form's values.
- `src/server/agent/crm-text.ts`: a marked data block for text read from the CRM, each value cut to at most 200 characters and 2,000 UTF-16 units, the closing "…" included, written so no value can close the block.

## Capabilities

### New Capabilities

- `contact-agent`: the tool schemas, the read-back sentence, the Save check and the data block. The loop that streams requests, runs tools, speaks and handles interruptions is added by the next slice.

## Impact

- New code: `src/server/agent/` with four modules and their unit tests. `HIGHLIGHT_TARGETS` in `src/server/crm/types.ts` is exported for the `highlight` tool's schema, and `RECORD_ID` and `MAX_VALUE_LENGTH` move there from `driver.ts` for the schemas of `open_record` and `fill_form`.
- Nothing calls these modules yet; the placeholder agent still answers calls.
- No new dependency, no external system.
