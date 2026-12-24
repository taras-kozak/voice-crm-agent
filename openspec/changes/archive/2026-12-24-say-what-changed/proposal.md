## Why

The page has to know two things about the CRM: whether a form is open, and whether the agent warned of a similar contact. Both decide whether the user's next words can come too late for a save. The page read them from the agent's own sentences: `Opened a new contact form` meant an open form, `The CRM already has a contact named …` meant a warning. A person who changes such a sentence breaks the page and sees no reason why.

It was also wrong in one case: when the agent goes back to the list of contacts, or opens a stored contact, the form is gone, but the page still counted on it.

## What Changes

- `action` gets an optional field `form`: `new`, `open` or `closed`, the form on the screen after this action. An action that says nothing about the form has no such field.
- `say` gets an optional field `about`: `similar_contact` for the warning.
- The page takes both from the fields. `isFormOpenAfter`, `isSimilarWarning` and the constants for the sentences go.
- Going back to the list and opening a stored contact say `closed`. When starting a contact stops at the list, the transcript now shows `Opened Contacts`, because that did happen. When the step fails with the form already open, the page is told `new`.
- `src/shared/start-call-limits.ts` becomes `message-limits.ts` and also holds the longest `user_text`. The page had a copy of that number.

`new` is a value of its own: a new form makes the page forget the warning about a similar contact, a filled field does not.

Rejected: one message type for each event (`form_opened`, `form_closed`). The transcript line and the change of the form belong to the same step, and in one message neither can be sent without the other.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `call-session`: adds how the page learns about the form and the warning.
- `code-quality-checks`: its example names another constant, since the longest `user_text` left `protocol.ts`.

## Impact

`src/shared/protocol.ts`, the agent's port, `agent.ts`, `tool-results.ts`, and `main.ts` and `voice-input.ts` on the page. What the agent says stays the same.
