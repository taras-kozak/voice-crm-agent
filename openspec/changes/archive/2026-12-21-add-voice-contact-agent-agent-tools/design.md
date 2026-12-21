## Context

Slice 4 of `add-voice-contact-agent`: the agent's parts that need no model. The loop that calls them, speech and the deployment stay open in `add-voice-contact-agent`.

## Decisions

### One schema per tool

Each tool's input is a zod schema. `z.toJSONSchema` turns it into the definition the model gets, and the same schema checks the call before anything runs, so the two cannot drift apart. What JSON Schema cannot say (an email that is an address, an id that is an id, at least one field) is still enforced by the check. A refused call names the field, so the model can correct it in its next step.
The tool list is the whole surface the model has in the CRM: there is no tool that edits or deletes a saved record.

### Save gate in code

`save_contact` takes `user_confirmation`. The session records the last form change, each user message, and each read-back the page reported as spoken to its end. The save runs only if all five hold:

1. A read-back was heard to its end after the last form change.
2. The quote is found (case- and punctuation-insensitive) in a user message newer than that read-back.
3. That message is the latest user message.
4. That message holds no word of refusal or delay ("no", "not", "don't", "wait", "stop", "hold", "cancel", "change").
5. That message gives permission: it holds a word of consent ("yes", "yeah", "yep", "sure", "okay", "ok", "correct", "save", "go ahead", "confirm") and no question word ("what", "why", "how", "when", "where", "who", "which", "shall").

The read-back is a tool, `read_back`: the driver reads the form and the server builds the sentence from those values, so the user confirms what the form holds, not what the model remembers. A rejected save returns an error result that names the failed condition and tells the model to read the details back and ask.
A substring check alone is not enough: "Don't save it yet" contains "save it", "What happens next?" is the latest message but no permission, and the agent's own "Shall I save it?" can come back through the microphone as a user message. Condition 4 stops the first, condition 5 the second; the echo guard's one-second tail and condition 5 ("shall") stop the third. A late echo of the last words alone ("save it") would pass both; the voice spike records whether echo finals come back split like that (task 1.2), and if they do, the tail rule is revisited before the voice group. The word lists err towards refusing: "No problem, save it" and "Yes, what's next?" are rejected and the agent asks once more, which costs a sentence, while a wrong save cannot be undone here.
Alternative: a prompt instruction only. Rejected: the reviewers will test exactly this case, and a prompt is not a guarantee.

The words are compared as whole words, lower-cased, with punctuation dropped and apostrophes kept, so "save item" does not hold the quote "save it", and any word ending in "n't" counts as a refusal.

### The read-back is built from the form

`readBackSentence` takes the form as the driver read it and names each filled field with its value. The model never writes this sentence, so a value it misremembers cannot be confirmed by mistake.

### CRM text in a data block

Values from the CRM go to the model as JSON inside `<crm_data>` tags, each string cut to 200 characters. `<` is written as an escape, so a value cannot close the block and continue as plain text. The tag name is a contract with the system prompt, which the loop slice adds.

### Testing

These are pure functions with an input space worth spanning, so they have unit tests: every tool with a valid input and with `say` removed, emails and ids that must be refused, the Save check's scenarios and word lists, the data block's contract. Assertions read the decision's reason code or the parsed call, not the wording of a message.
