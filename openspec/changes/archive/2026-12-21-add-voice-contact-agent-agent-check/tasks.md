Slice 6 of `add-voice-contact-agent`: the agent check of task group 4. The number is the parent's.

## 4. Agent loop and tools

- [x] 4.10 Add `scripts/check-agent.ts` and the `check:agent` script: typed conversations through the real model, the real call server and the demo CRM. The first creates a contact, names the account as speech would ("Strata Biz"), asks a question halfway, corrects the first name before Save, says "Don't save it yet" once, saves, and asks for an edit after the save. The second names an account that matches twice. The third runs on an in-memory CRM that holds an account named like an instruction. Print the three timings of every turn, their medians against the 2-second target, and the requests and tokens used

The run itself, and the transcript in a pull request, is task 4.11 of the parent: it needs a Claude credential.
