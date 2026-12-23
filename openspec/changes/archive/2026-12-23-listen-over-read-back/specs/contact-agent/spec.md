## MODIFIED Requirements

### Requirement: Read-back comes from the form

The sentence the user hears before a save SHALL be built by the server from the values read from the form, with empty fields left out, so the user hears what the form holds and not what the model remembers. The agent SHALL have a `read_back` tool that reads the current form through the driver and sends that sentence for speech, and, once the page reported it as spoken, SHALL send a sentence of its own that asks "Shall I create this contact?". The session SHALL record the read-back as heard when the page reported the sentence with the values as complete: spoken to its end, or shown in the transcript because the browser could not speak it (`voice-interface`). It SHALL record it as begun when the user heard at least one word of that sentence. When `read_back` is the last tool of a response, the agent SHALL wait for the user after that question and send the tools' results together with the user's answer, so no sentence of the model follows the question. A read-back the user interrupts while the form is still being read from the CRM SHALL NOT be spoken or recorded, and one cut off while its values are spoken SHALL NOT be followed by the question. An empty form is said to be empty, and the user is not asked to save it.

When the user has already heard exactly this form to its end, `read_back` SHALL ask only the question again; it SHALL read the values again when the model says that the user asked to hear them, or when the user since said anything that can be about the values: any word that does not belong to a yes, to courtesy or to a phrase such as "one moment" or "you can go on", or a request to correct something ("please correct", "correct it"). An answer to the repeated question counts like an answer to the first.

After a change to a form the user has heard to its end, `read_back` SHALL read only the fields that differ from what they heard, and say of an emptied one that it is empty. It SHALL read the whole form when every value of it is new, when nothing differs, when the user asked to hear it, and for another contact. A reading that was cut off does not count as heard.

When the user's latest message already allows the save ("Save only after the user's confirmation"), `read_back` SHALL say nothing and tell the model to call `save_contact` with that message, unless a message before it, sent since the form got its values, can be about them. A contact the user left is not one they heard: once `start_new_contact` or `cancel_form` starts, the next reading holds the whole form. When the user only agreed over the values ("Yes, please") and said nothing that can be about them, it SHALL ask only the question.

#### Scenario: One value corrected

- **WHEN** the user heard the whole read-back, the model then replaced the email address, and calls `read_back`
- **THEN** the user hears the new email address and the question, and not the name again

#### Scenario: The model reads again after a request to create

- **WHEN** the user said "Please create the contact" over the values, and the model calls `read_back` with the form unchanged
- **THEN** nothing is spoken, and the `tool_result` tells the model to call `save_contact`

#### Scenario: The model reads again after a correction it did not make

- **WHEN** the form was filled, the user said "No, the last name is Testenko" and then "Please create the contact", and the model calls `read_back` with the form unchanged
- **THEN** the user hears the values, and nothing is saved

#### Scenario: Yes over the values

- **WHEN** the user said "Yes, please" over the values, and the model calls `read_back` with the form unchanged
- **THEN** the user hears only "Shall I create this contact?", and a "Yes" to it allows the save

#### Scenario: Correction the model did not make

- **WHEN** the user heard the read-back, said "No, the last name is wrong", and the model calls `read_back` with the form unchanged
- **THEN** the user hears all the values again before the question

#### Scenario: Correction that names no field

- **WHEN** the user heard the read-back, said "I said Hanna", and the model calls `read_back` with the form unchanged
- **THEN** the user hears all the values again before the question

#### Scenario: Question asked again for the same form

- **WHEN** the user heard the read-back and its question, said "Hmm, one moment", and the model calls `read_back` with the form unchanged
- **THEN** the user hears only "Shall I create this contact?", and a "Yes" to it allows the save

#### Scenario: Read-back after a correction

- **WHEN** the model first filled "Anna", then replaced it with "Hanna", and calls `read_back`
- **THEN** the spoken sentence says "Hanna" and not "Anna", and the `tool_result` holds the same values

#### Scenario: The server asks the question

- **WHEN** the page reports the form's values as spoken to their end
- **THEN** the page receives "Shall I create this contact?" for speech, and no request goes to the model until the user answers

#### Scenario: Read-back cut off without words

- **WHEN** the values or the question are cut off and no `user_text` follows within the wait for words
- **THEN** the agent sends its next request with the note that no words were recognized, and a later "Yes, save it" does not save

#### Scenario: Read-back cut off

- **WHEN** the user interrupts while the read-back is being spoken
- **THEN** the session does not record that read-back as heard

#### Scenario: Read-back interrupted before the form was read

- **WHEN** the user interrupts while `read_back` is still reading the form
- **THEN** no read-back is spoken, and a later "Yes, save it" does not save

### Requirement: Save only after the user's confirmation

The server SHALL decide in code whether a save may run, from the form's changes, the read-backs the user heard, what the agent said after them, the user's messages and the quote the model gives. The `save_contact` tool SHALL require a `user_confirmation` field with that quote, and the agent SHALL run the save only when the decision allows it; otherwise the `tool_result` SHALL be the decision's message.

A clear request to create or save the contact is enough once the form holds its current values, since the user sees them; no read-back is needed. It SHALL hold "create" or "save", at most 40 words, and only words of agreement, courtesy and that request, such as "I already checked it. This is correct. Please create a contact." It SHALL be the user's latest message, received after the last change to the form and, once its values began to be read, after that beginning, hold the quote, and be no question, except one that asks the agent ("Can you create it?"). While the save question about an older version of the form is still unanswered, only the reading of the new values counts. A message that holds any other word, asks about the user's own part ("should I save it"), says what the user does ("I create it"), says only that the form is ready ("so this is ready to save"), or asks for a correction or a confirmation first is no such request, and neither is "create" alone, which can be a misheard name. When the user stopped the agent before it made all the changes of its last step, a request SHALL NOT save until the form was read or filled again. The request SHALL be the user's own: no request in it is in a sentence the agent sent since that reading began, and once the agent asked its question, the message holds a word that is neither in that question nor what its "Shall I" can come back as ("so create this contact"). "Sure" counts as the user's answer there, although "Shall I" can sound like it.

Any other permission allows the save only when all of these hold; otherwise the decision SHALL name the failed condition and tell the model what to do: ask again through a new read-back, after dealing with what the user said when that was not permission:

1. The values were reported as heard to their end after the last change to the form. The question after them need not be: a user who knows it answers early. An action that can change the form (`start_new_contact`, `fill_form`, `select_account`, `clear_account`, `cancel_form`) counts as a change once it starts, even when it then fails.
2. The quote appears (ignoring case, punctuation and how "okay" is spelled) in a user message received after those values ended.
3. That message is the latest user message.
4. That message holds no question mark and no symbol such as an emoji.
5. That message, and the quote too, gives plain permission: without case, punctuation and the sounds "um", "uh" and "hmm", and "oh", "ah" or "well" before "yes", "yeah", "yep", "yup" or "sure", and with "uh-uh" read as "no", it is made only of whole phrases from these lists, in this order, with at least one answer or request. Answers: "yes", "yeah", "yep", "yup", "sure", "of course", "definitely", "absolutely", "okay", "ok", "alright", "perfect", "correct", "right", "it's correct", "that's correct", "that's right", "that is correct", "that is right", "all correct", "that's all correct", "everything is correct", "looks good", "that looks good", "everything looks good", "sounds good", "confirm", "confirmed", "I confirm", "I agree", "agreed", "it's good", "it's all correct", "it is correct", "it looks good", "everything is good", "this is correct", "everything's correct", "that's perfect", "all right". "You can", "you may", "you shall" and "you can, yes" are answers too, but only courtesy may follow them: "You can correct" asks for a change. Requests, each with an optional "please" before it, and an optional "now" before the first and after the last: "do it", "please do", "go for it", "go ahead", "save", "save it", "save the contact", "save this contact", "go ahead and save", "go ahead and save it", "go ahead and save the contact", "go ahead and create it", "go ahead and create the contact", "go ahead and create this contact", "go ahead and create", "go ahead and do it", "save contact", "save this", "save that", and any of these, or a request to create the contact, after "you can", "you can please", "you can go ahead and", "you may", "you shall", "you should", "I want you to", "I would like you to", "I'd like you to" or "let's", and also "you can create a contact" and "you can do that". A request to create the contact is "create", "create" with "it", "this", "that", "him", "her" or "this one", "create", "add" or "make" with "contact", "the contact" or "this contact", "create this contact for me", "save him" and "save her". No permission alone are a request to create the contact, "create a contact", "go on", "continue", "proceed" and "do that"; of these only the first two and "do that" count after "you can". "A new contact" is refused everywhere, since it can be another one, and so are "add her" and "make it", which can go on with a detail. Before the first request there may also be "and", "so" or "then", and after the last a wish to open or show the record ("and then open it"). Courtesy, no permission alone: "please", "thanks", "thank you", "nice", "great", "good", "very good", "cool", "fine", "all good", "that's fine", "that is fine", "it's fine", "I do", "that's it", and "it is" right after "yes", "yeah", "yep" or "yup" ("It is all right, thanks" can be a polite no); all but "please" may also stand among the answers. A message that holds anything else or more than 40 words, or these in another order ("Please correct"), is refused, and so is one that ends in "correct, please" or "right, please", which may ask for a change.
6. That message holds the word "save" in the user's own consent (rule 8), or it answers the save question the read-back ends with: beside that question and a repeated reading of the same form, the user heard no whole word of any sentence the agent sent for speech between the values and the message (a "yes" said while its first word begins answers the question), and every user message received since the values ended gives plain permission or is a piece of the save question, returned by the microphone. A bare "yes" to anything else the agent asked, or an "okay" that follows a "no", is not permission to save.
7. No save was tried since that message, and no interruption came after it: one confirmation allows one try. Otherwise the model is told to ask the user again, through a new read-back.
8. Some of the message's consent is the user's own: an answer or a request that the agent did not say, nor any listed phrase inside it, since that read-back began, or since its question was asked again ("The agent's own words are no confirmation").

#### Scenario: Confirmed

- **WHEN** the read-back was heard to its end, the user then said "Yes, save it", and the model calls `save_contact` with `user_confirmation: "Yes, save it"`
- **THEN** the driver saves the contact

#### Scenario: Consent in the user's own words

- **WHEN** the read-back and its question were heard to their end, and the user then said "You can create", "Yes, you can create this contact" or "Yes, you shall"
- **THEN** the driver saves the contact

#### Scenario: One more detail begun

- **WHEN** the user then said "I want you to add", "Let's continue" or "You can correct"
- **THEN** the save is refused

#### Scenario: Consent with a condition

- **WHEN** the user then said "You can save it later" or "You can create this contact without the email"
- **THEN** the save is refused

#### Scenario: Bare yes to the save question

- **WHEN** the read-back and its save question were heard to their end, the agent said nothing after them, and the user then said "Yes"
- **THEN** the save is allowed

#### Scenario: Bare yes to another question

- **WHEN** the read-back was heard to its end, the agent then asked "Should I add a phone number?", and the user said "Yes"
- **THEN** the save is refused because the message may not answer the save question, and the model is told to ask through a new read-back

#### Scenario: Short answer after a refusal

- **WHEN** the read-back and its save question were heard to their end, the user said "No" and then "Okay", the agent said nothing in between, and the quote is "Okay"
- **THEN** the save is refused because the user also said something that is not permission, and the model is told to deal with that first

#### Scenario: Confirmation older than a correction

- **WHEN** the user said "Yes, save it", then corrected the first name, and the model calls `save_contact` with the earlier quote
- **THEN** the save does not run, and the `tool_result` says the form changed and needs a new read-back

#### Scenario: Correction that fails partway

- **WHEN** the read-back was heard, a `fill_form` changed a field and then failed, and the user says "Yes, save it"
- **THEN** the save does not run, and the `tool_result` says the form changed and needs a new read-back

#### Scenario: Invented confirmation

- **WHEN** the model passes a quote that no user message contains
- **THEN** the save does not run, and the `tool_result` says the quote was not found

#### Scenario: Save stopped without words

- **WHEN** the user said "Yes", then interrupted before the click without a word, and the model calls `save_contact` with the same quote again
- **THEN** the save does not run, and the `tool_result` tells the model to ask the user again

#### Scenario: Second try on one confirmation

- **WHEN** a try to save on the user's "Save it" did not store the contact, and the model calls `save_contact` again with the same quote
- **THEN** the save does not run, and the `tool_result` tells the model to ask the user again

#### Scenario: Refusal that contains the quote

- **WHEN** the user said "Don't save it yet" and the model calls `save_contact` with `user_confirmation: "save it"`
- **THEN** the save does not run, and the `tool_result` says the message is not a confirmation

#### Scenario: Question instead of permission

- **WHEN** the read-back was heard to its end, the user then asked "What happens next?", and the model calls `save_contact` with `user_confirmation: "What happens next?"`
- **THEN** the save does not run, and the `tool_result` says the message is not a confirmation

#### Scenario: Question that holds a word of consent

- **WHEN** the read-back was heard to its end, the user then asked "Is the email correct", and the quote is "correct"
- **THEN** the save is refused because the message is not a confirmation

#### Scenario: Words of consent that ask for a change

- **WHEN** the read-back was heard to its end, the user then said "Please correct", and the quote is the whole message
- **THEN** the save is refused because the message is not a confirmation

#### Scenario: Consent with a delay

- **WHEN** the read-back was heard to its end, the user then said "Save it later", and the model calls `save_contact` with `user_confirmation: "Save it"`
- **THEN** the save does not run, and the `tool_result` says the message is not a confirmation and tells the model to ask through a new read-back

#### Scenario: Words of consent that decline

- **WHEN** the read-back was heard to its end, the user then said "That's all right, thanks", and the quote is the whole message
- **THEN** the save is refused because the message is not a confirmation

#### Scenario: Request over the read-back

- **WHEN** the user says "I already checked it. This is correct. Please create a contact." while the values are being spoken, which cuts them off
- **THEN** the driver saves the contact, and the form is not read again

#### Scenario: Request before the read-back

- **WHEN** the agent filled the form, and the user says "Yeah, you can create this contact, please." before anything was read
- **THEN** the driver saves the contact, and the form is not read

#### Scenario: Request after a filling the user stopped

- **WHEN** the user stopped the agent before it typed the city they gave, and then says "Please create the contact"
- **THEN** the save does not run, because the form lacks what the user asked for

#### Scenario: Request in the same words as the details

- **WHEN** the user says "Create a contact for Olha Testenko and save it", and the model fills the form and calls `save_contact`
- **THEN** the save does not run, because the user has not seen the filled form

#### Scenario: Request with a correction over the read-back

- **WHEN** the user says "Please create the contact but change the email" while the values are being spoken
- **THEN** the save does not run, and the `tool_result` says the message is not a confirmation

#### Scenario: Yes over the values

- **WHEN** the user said "Yes" while the values were still being spoken, which cut them off
- **THEN** the save does not run, and the `tool_result` says the user has not heard the current details

#### Scenario: Yes over the save question

- **WHEN** the values were heard to their end, and the user says "Yes" while the question is being spoken
- **THEN** the driver saves the contact

### Requirement: The next request waits for the user's words

After an interruption the agent SHALL send the next request as soon as both the user's words have arrived as `user_text` and the interrupted action has reported its result at its safe point, and SHALL NOT wait for anything else. When no `user_text` arrives within 5 seconds of the last recognition activity the page reported, the agent SHALL send the request, once the action has reported, with a note that the user interrupted and no words were recognized. The agent SHALL wait for that report at most 5 seconds after the interruption: an action that has not reported by then gets a `tool_result` that says its outcome is not known yet, its result follows as a note in a later user message, and the next action waits until it has finished.

#### Scenario: Words arrive

- **WHEN** the user interrupts and their final words arrive 3 seconds later, after the interrupted action has reported
- **THEN** the next request starts within 200 milliseconds of that `user_text`

#### Scenario: Words arrive while a field is still being typed

- **WHEN** the user's words arrive while `fill_form` is still typing the field it was on when the interruption came
- **THEN** the next request starts within 200 milliseconds of `fill_form` reporting its result, and carries that result and the user's words

#### Scenario: Action that does not report

- **WHEN** the user interrupts and the action in progress does not report within 5 seconds
- **THEN** the next request carries a `tool_result` that says the outcome is not known yet, the next action starts only once that action has finished, and its result reaches the model as a note in a later user message

#### Scenario: Interruption with no words

- **WHEN** the page sends `interrupt` and no `user_text` follows for 5 seconds
- **THEN** the next request carries the note "The user interrupted; no words were recognized", which says that it may have been noise and that the agent does not say the sentence again but goes on with the next step
