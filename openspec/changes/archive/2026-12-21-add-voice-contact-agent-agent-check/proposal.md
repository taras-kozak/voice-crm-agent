## Why

Slice 6 of `add-voice-contact-agent`, the plan for the voice-driven agent that creates a contact in EspoCRM's public demo. The agent's tools and its loop are archived as slices 4 and 5, tested against a scripted model. Some of what the plan promises only the real model can show: whether it asks when two accounts match, what it says after a save, how fast the first sentence comes. This slice records the script that shows it. Speech and the deployment stay open in `add-voice-contact-agent`.

## What Changes

- `pnpm check:agent` (`scripts/check-agent.ts`, `scripts/agent-check/`): three typed conversations through the real model, the real call server and the demo CRM.
  - A contact from start to save: the account named as speech would ("Strata Biz"), a question halfway, a corrected first name, "Don't save it yet", "Yes, save it", and a request to edit after the save.
  - An account name that matches twice.
  - An account named like an instruction. This call runs on an in-memory CRM, so nothing odd is written to the public demo.
- After each step the script looks into the CRM through a second login: no contact after "Don't save it yet", one contact after the yes with the corrected first name, the email and the account, still one contact under that last name after the edit request.
- From the model's replies it sees every `save_contact` call: none before the user's yes, on "Don't save it yet", after the edit request, when two accounts match, or when an account is named like an instruction; and the first yes saves.
- Replies only a person can judge are printed and marked `read`, with what they should say.
- It prints the three timings of every turn, their medians, whether the 2-second target for the first sentence is met, and the requests and tokens of each call.
- It deletes every contact it saved, and fails when the CRM does not confirm a delete (`--keep` leaves them and prints their addresses). Ctrl+C stops the conversation and still cleans up.

## Capabilities

### Modified Capabilities

- `contact-agent`: adds the measured response time: three timings per turn in the log, and the agent check that prints them against the target.

## Impact

- New files under `scripts/`; a new `check:agent` script in `package.json`.
- External systems: the Claude API (paid per token) and the EspoCRM demo. The check runs by hand only, never in the hooks or in CI.
- The check has not run against the real model: the machine it was written on has no Claude credential. Without one it stops with a message before it opens anything. That first run is task 4.11 of the parent change.
