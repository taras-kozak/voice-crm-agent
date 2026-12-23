## Why

In a call on speakers the user cut the read-back off five times to say that the form was right and the contact should be created. The save was refused three times, and the form was read from the start again after each correction and each refusal. The agent's own voice also came back as the user's words, because the recognizer had misheard the name in it: one of those echoes changed the last name.

## What Changes

- A clear request to create or save the contact counts as soon as the form is filled, also while it is being read aloud.
- Such a request is recognized by its words, not only as one of the listed phrases: "I already checked it. This is correct. Please create a contact."
- A "yes" over the save question counts once the values before it were heard.
- After a correction only the changed values are read.
- The agent's voice is cut out of the user's words also when names in it were misheard, and the recording begins closer to the user's first word.
- The agent no longer stops itself over its own voice, and does not repeat a sentence that noise cut off.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `contact-agent`: the read-back and the Save check.
- `voice-interface`: the echo guard and where a recording begins.

## Impact

- `src/server/agent/` (`agent.ts`, `save-gate.ts`, `read-back.ts`, `prompt.ts`), `src/client/` (`echo-guard.ts`, `voice-input.ts`). No new dependency.
