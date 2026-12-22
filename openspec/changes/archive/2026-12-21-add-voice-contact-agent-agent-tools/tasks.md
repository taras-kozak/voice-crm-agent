Slice 4 of `add-voice-contact-agent`: the parts of task group 4 that need no model. The numbers are the parent's.

## 4. Agent loop and tools

- [x] 4.1 Add `src/server/agent/tools.ts`: zod schemas and Claude tool definitions for each driver action and for `read_back`, `say` required on screen-changing tools, email and record id formats checked, no `eager_input_streaming`
- [x] 4.4a Add `src/server/agent/read-back.ts`: the sentence built from the form's values
- [x] 4.5a Add `src/server/agent/save-gate.ts`: the check with its six conditions (read-back heard after the last form change, quote in a newer user message, that message the latest, no question mark or symbol, plain permission: answers, requests and courtesy from fixed lists only, a request to save or an answer to the save question)
- [x] 4.5b Add `src/server/agent/crm-text.ts`: the data block for text read from the CRM, each value cut to 200 characters and 2,000 UTF-16 units
- [x] 4.9a Unit-test them: every tool with a valid input and without `say`, a spoken-form email, ids that are not ids; the Save check's scenarios and the word lists; the data block's tag, cut and closing-tag escape; the read-back after a correction
