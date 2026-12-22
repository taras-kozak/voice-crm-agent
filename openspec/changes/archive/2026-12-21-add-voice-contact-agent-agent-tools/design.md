## Context

Slice 4 of `add-voice-contact-agent`: the agent's parts that need no model. The loop that calls them, speech and the deployment stay open in `add-voice-contact-agent`.

## Decisions

### One schema per tool

Each tool's input is a zod schema. `z.toJSONSchema` turns it into the definition the model gets, and the same schema checks the call before anything runs, so the two cannot drift apart. The definition carries the same limits the check applies: a pattern for a record id, the driver's 500 characters for a field value, `minProperties` for at least one field, `additionalProperties: false` for a key the tool does not take. Each schema is strict, so the check refuses an unknown key instead of dropping it. A refused call names the field, so the model can correct it in its next step.
The tool list is the whole surface the model has in the CRM: there is no tool that edits or deletes a saved record.

### Save gate in code

`save_contact` takes `user_confirmation`. The session records the last form change, each user message, and each read-back the page reported as spoken to its end. The save runs only if all six hold:

1. A read-back was heard to its end after the last form change.
2. The quote is found (case- and punctuation-insensitive) in a user message newer than that read-back.
3. That message is the latest user message.
4. That message holds no question mark and no symbol such as an emoji, which can turn a "yes" around.
5. That message, and the quote, give plain permission: whole phrases from three lists and nothing else, first answers ("yes", "that's right"), then requests ("save it", "please go ahead now"), then courtesy ("please", "thanks", which may also come among the answers).
6. That message holds the word "save", or it answers the save question the read-back ends with: the agent said nothing in between, and every user message since the read-back is plain permission.

The read-back is a tool, `read_back`: the driver reads the form and the server builds the sentence from those values, so the user confirms what the form holds, not what the model remembers. The server ends it with a question of its own, "Shall I save it?" (added by the loop slice). A rejected save returns an error result that names the failed condition. It tells the model to read the details back only when the user has not heard the current ones; after an unclear answer it asks the user to say "save it", without a second read-back, which would cost the user the whole form again.
A substring check alone is not enough: "Don't save it yet" contains "save it", "What happens next?" is the latest message but no permission, and the agent's own "Shall I save it?" can come back through the microphone as a user message. A check that looks for one consent word and a list of words that block it is not enough either: "Is the email correct?", "Yes, but the phone is wrong" and "Save it later" each hold a consent word and none of a short block list. So condition 5 is an allow-list for the whole message: a refusal, a delay, a correction or a question holds something the lists do not know and is refused, without being listed. The lists hold phrases, not single words, because allowed words with filler between them can still decline ("That's all right, thanks"), ask ("So is it correct") or stop halfway ("Right, the contact"). Their order counts too: "Please correct" and "Do it right" hold only listed words, but ask for a change, and so may "Correct, please". "Fine" and "good" are not consent on their own for the same reason: "All good, thanks" after "Shall I save it?" can mean no. A bare "yes" means only what it answers: after the read-back the model may ask "Should I add a phone number?", and "Yes" to that is no permission to save. Condition 6 stops it without judging what the model's sentence asked: anything said after the save question takes the bare "yes" away. The user can also say two things before the agent speaks: "No", then "Okay" to nobody in particular. So a short answer counts only when nothing the user said since the read-back speaks against it; "No", then "Save it" is an explicit request and passes. The echo guard's one-second tail and condition 5 ("shall I" is in no list) stop the agent's own question. A late echo of the last words alone ("save it") would pass; the voice spike records whether echo finals come back split like that (task 1.2), and if they do, the tail rule is revisited before the voice group. The lists err towards refusing: "No problem, save it", "It looks fine to me" and any language the lists do not know are refused, and the agent asks once more, which costs a sentence, while a wrong save cannot be undone here.
Alternative: a prompt instruction only. Rejected: the reviewers will test exactly this case, and a prompt is not a guarantee.

The words are compared as whole words, lower-cased, with punctuation dropped and apostrophes kept (curly ones made straight), so "save item" does not hold the quote "save it". The quote must give permission on its own as well, so a quote such as "it" taken from "Save it" is refused.

### The read-back is built from the form

`readBackSentence` takes the form as the driver read it and names each filled field with its value. The model never writes this sentence, so a value it misremembers cannot be confirmed by mistake.

### CRM text in a data block

Values from the CRM go to the model as JSON inside `<crm_data>` tags, each string cut to at most 200 characters as a reader counts them (grapheme clusters), the closing "…" included, so an emoji is never split. One such character can carry any number of combining marks, so a value is also cut to 2,000 UTF-16 units; ordinary emoji sequences stay inside that. `<` and its fullwidth and small lookalikes are written as escapes, so a value cannot close the block and continue as plain text. The tag name is a contract with the system prompt, which the loop slice adds.

### Testing

These are pure functions with an input space worth spanning, so they have unit tests: every tool with a valid input and with `say` removed, emails and ids that must be refused, the Save check's scenarios and word lists, the data block's contract. Assertions read the decision's reason code or the parsed call, not the wording of a message.
