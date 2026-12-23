## Why

Most answers came after one to two seconds, but some after seven to nine, and the user could not tell why. The log shows it: of 34 requests to Gemini in the test calls, 30 took one to two seconds and four took 7.2 to 9.3, with no error, no new try and no thinking in between. One of them came right after a save, so the user looked at a saved record in silence.

## What Changes

- The server says that the contact is saved as soon as the CRM confirmed it, and no longer waits for the model to say so.
- A request on which Gemini stays silent for two seconds is sent a second time, and the first complete reply that can be used wins. This happens only at the thinking level "minimal".
- The log tells whether a request was sent twice, and which of the two answered.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `contact-agent`: who tells the user of a save, slow requests, what the log holds.

## Impact

- `src/server/agent/` (`agent.ts`, `gemini-model.ts`, `model.ts`, `prompt.ts`, `read-back.ts`, `tool-results.ts`), `src/server/gemini.ts`, README, `.env.example`. No new dependency.
