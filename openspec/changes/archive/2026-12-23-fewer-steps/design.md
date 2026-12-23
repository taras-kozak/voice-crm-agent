## Decisions

- **One tool does the three steps, instead of asking the model to call three tools at once.** The model called them one by one although the prompt already described the order. A single tool leaves it no choice.
- **`open_contacts` stays.** Search needs it, and it is the way to drop a form that is not saved.
- **An unsaved form is refused, not dropped.** The old order protected it: a new form could only be opened from the list. The page is asked what the form holds, since an interrupted or failed action can leave more or less there than the agent counted. Refused before the sentence, so the user does not hear that another contact is being created.
- **A failed change stops the read-back and the save after it.** With several actions in one reply the model does not see the failure in between, and the user would hear or save the old values. An account that was not found or a skipped field counts too. After a new contact that was not started, the changes meant for it are left out as well: they would land on the old one.
- **A made-up email or phone stops the whole step.** The model then calls it again without the detail. This costs one more request, only when the model invents something.
- **Both names are required by the schema.** The read-back can now come in the same reply, so the model no longer sees that it left one out. The schema makes it think of both.
- **A reply is held, not stopped, while the user speaks.** Sounds can turn out to be noise or the agent's own voice. A stopped request would then cost the user 5 more seconds of silence, a held one 1.5 seconds after the last report. The page reports every half a second, and up to a second apart when its timer is late, so one late report does not let the reply go.
- **The hold has no limit of its own.** The page reports until the user's turn ends and its text is back. A limit here would act in the middle of a long correction.

## Risks

- The model may still split the work over several replies. Only a call on a real key shows it.
