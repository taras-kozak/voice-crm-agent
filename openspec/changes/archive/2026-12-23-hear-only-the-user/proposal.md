## Why

In two calls on speakers the recognizer still heard the agent. The guard against that compares words, and the browser's recognition listens to the raw microphone. In the same call the user could not create a contact the CRM thought it knew: the agent asked "Should I create a new one anyway?" three times, and nothing could answer that with a save. The call then lost its answer to an overloaded model.

## What Changes

- The page opens the microphone without the computer's own sound and gives that track to the recognizer.
- After the CRM's warning about a similar contact the server asks the user, and a "yes" creates the contact beside the existing one.
- "Please create the contacts", "the contract, I approve" and "now you can create the contact" after the agent said "create" count as requests to save.
- A request to an overloaded Gemini model is tried up to four times.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `voice-interface`: what the recognizer listens to.
- `contact-agent`: the Save check, similar contacts, tries on Gemini.
- `crm-browser-driver`: saving beside a known duplicate.

## Impact

- `src/client/` (`recorder.ts`, `listener.ts`, `main.ts`), `src/server/agent/`, `src/server/crm/driver.ts`, `src/server/gemini.ts`. No new dependency.
- On a Mac, Chrome asks once for the permission to record the system's sound.
