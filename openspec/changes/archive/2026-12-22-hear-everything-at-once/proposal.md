## Why

In the first call that saved a contact, the user had to follow the agent's script. A pause cut one request into two, and the agent acted on the first half. "Yes, you can create this contact" and "Yes, you shall" were refused as permission, and the whole form was read aloud again each time. The agent also filled in an email address that is not in the transcript.

## What Changes

- The agent gets everything the user says in one go as one message, over short pauses.
- Permission to save is understood in more of the words people use.
- A form the user has already heard is not read again: only the question is.
- The server refuses an email address or a phone number when the user said nothing like one.
- The server waits for the end of a long sentence longer than the page does, so it no longer goes on over a slow voice.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `voice-interface`: when the user's words are sent.
- `contact-agent`: the Save check, the read-back, where contact details come from, the wait for a sentence.

## Impact

- `src/client/` (`voice-input.ts`, `recorder.ts`, `echo-guard.ts`, `main.ts`, new `taken-words.ts`), `src/server/agent/` (`agent.ts`, `save-gate.ts`, `prompt.ts`, `tools.ts`, new `heard-details.ts`). No new dependency.
