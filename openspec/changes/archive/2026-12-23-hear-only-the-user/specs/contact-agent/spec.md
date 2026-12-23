## ADDED Requirements

### Requirement: A similar contact is created when the user wants it

When the CRM warns before a save that similar contacts exist, the agent SHALL save nothing yet. The server SHALL then say itself that the CRM already has such a contact, with the name and email of the first one the user has not been told about, each cut to 60 characters, and how many more such there are, and SHALL ask its save question, which the user answers like the one after a read-back. When `save_contact` is the last tool of the response, the agent SHALL wait for that answer. When the user was told of another one before, the sentence SHALL say so ("one more contact named"), since the names are often the same. A contact counts as known to the user once they heard that sentence as far as the name it gives, or, when it tells of several, to its end, before their next words; cut off earlier, or answered before it was heard, it SHALL be said again before a save. The next save the Save check allows SHALL create the contact beside the known ones, also after the user changed a detail, and SHALL be stopped again only by a contact the user has not been told about. What the user knows SHALL be forgotten when the form is closed or another one is opened. While the user knows of a similar contact, "a new one", "another one" and "a new contact" in their words mean the contact on the form, and so do they in the agent's sentences: its own "I can create a new one", returned by the microphone, is no permission, and neither is the name in the warning ("Wright" as "right").

#### Scenario: Warning cut off before the name

- **WHEN** the user says "Please create the contact" as the warning begins, before the name in it was heard
- **THEN** nothing is saved, and the user is told again

#### Scenario: Warning about several cut off after the first name

- **WHEN** the CRM lists two similar contacts, and the user says "Please create the contact" after the name of the first one, before the agent says that there is one more
- **THEN** nothing is saved, and the user is told again

#### Scenario: The user wants it anyway

- **WHEN** the CRM warned about a similar contact, the user was told, and says "Yes, create a new one anyway"
- **THEN** the contact is created beside the existing one

#### Scenario: Another email after the warning

- **WHEN** the user was told of the similar contact, changes the email, and says "Now you can create the contact"
- **THEN** the contact is created, and the same warning is not repeated

#### Scenario: Another form

- **WHEN** the user was told of a similar contact, closes the form, and fills another with the same name
- **THEN** the save is stopped, and the user is told again

## MODIFIED Requirements

### Requirement: Save only after the user's confirmation

The server SHALL decide in code whether a save may run, from the form's changes, the read-backs the user heard, what the agent said after them, the user's messages and the quote the model gives. The `save_contact` tool SHALL require a `user_confirmation` field with that quote, and the agent SHALL run the save only when the decision allows it; otherwise the `tool_result` SHALL be the decision's message.

A clear request to create or save the contact is enough once the form holds its current values, since the user sees them; no read-back is needed. It SHALL hold "create" or "save", at most 40 words, and only words of agreement, courtesy and that request, such as "I already checked it. This is correct. Please create a contact." It SHALL be the user's latest message, received after the last change to the form and, once its values began to be read, after that beginning, hold the quote, and be no question, except one that asks the agent ("Can you create it?"). While the save question about an older version of the form is still unanswered, only the reading of the new values counts. A message that holds any other word, asks about the user's own part ("should I save it"), says what the user does ("I create it"), says only that the form is ready ("so this is ready to save"), or asks for a correction or a confirmation first is no such request, and neither is "create" alone, which can be a misheard name. "Contacts", "contract" and "contracts", which the recognizer makes of "contact", count as "contact". When the user stopped the agent before it made all the changes of its last step, a request SHALL NOT save until the form was read or filled again. The request SHALL be the user's own: no request in it, taken as its longest phrase, is in a sentence the agent sent since that reading began ("you can create the contact" is the user's though the agent said "create a new one"), and once the agent asked its question, the message holds a word that is neither in that question nor what its "Shall I" can come back as ("so create this contact"). "Sure" counts as the user's answer there, although "Shall I" can sound like it.

Any other permission allows the save only when all of these hold; otherwise the decision SHALL name the failed condition and tell the model what to do: ask again through a new read-back, after dealing with what the user said when that was not permission:

1. The values were reported as heard to their end after the last change to the form. The question after them need not be: a user who knows it answers early. An action that can change the form (`start_new_contact`, `fill_form`, `select_account`, `clear_account`, `cancel_form`) counts as a change once it starts, even when it then fails.
2. The quote appears (ignoring case, punctuation and how "okay" is spelled) in a user message received after those values ended.
3. That message is the latest user message.
4. That message holds no question mark and no symbol such as an emoji.
5. That message, and the quote too, gives plain permission: without case, punctuation and the sounds "um", "uh" and "hmm", and "oh", "ah" or "well" before "yes", "yeah", "yep", "yup" or "sure", and with "uh-uh" read as "no", it is made only of whole phrases from these lists, in this order, with at least one answer or request. Answers: "yes", "yeah", "yep", "yup", "sure", "of course", "definitely", "absolutely", "okay", "ok", "alright", "perfect", "correct", "right", "it's correct", "that's correct", "that's right", "that is correct", "that is right", "all correct", "that's all correct", "everything is correct", "looks good", "that looks good", "everything looks good", "sounds good", "confirm", "confirmed", "I confirm", "I agree", "agreed", "approved", "I approve", "I approve it", "it's good", "it's all correct", "it is correct", "it looks good", "everything is good", "this is correct", "everything's correct", "that's perfect", "all right". "You can", "you may", "you shall" and "you can, yes" are answers too, but only courtesy may follow them: "You can correct" asks for a change. Requests, each with an optional "please" before it, and an optional "now" before the first and after the last: "do it", "please do", "go for it", "go ahead", "save", "save it", "save the contact", "save this contact", "go ahead and save", "go ahead and save it", "go ahead and save the contact", "go ahead and create it", "go ahead and create the contact", "go ahead and create this contact", "go ahead and create", "go ahead and do it", "save contact", "save this", "save that", and any of these, or a request to create the contact, after "you can", "you can please", "you can go ahead and", "you may", "you shall", "you should", "I want you to", "I would like you to", "I'd like you to" or "let's", and also "you can create a contact" and "you can do that". A request to create the contact is "create", "create" with "it", "this", "that", "him", "her" or "this one", "create", "add" or "make" with "contact", "the contact" or "this contact", "create this contact for me", "save him" and "save her". No permission alone are a request to create the contact, "create a contact", "go on", "continue", "proceed" and "do that"; of these only the first two and "do that" count after "you can". "A new contact" is refused everywhere, since it can be another one ("A similar contact is created when the user wants it" names the exception), and so are "add her" and "make it", which can go on with a detail. Before the first request there may also be "and", "so" or "then", and after the last a wish to open or show the record ("and then open it"). Courtesy, no permission alone: "please", "thanks", "thank you", "nice", "great", "good", "very good", "cool", "fine", "all good", "that's fine", "that is fine", "it's fine", "I do", "that's it", and "it is" right after "yes", "yeah", "yep" or "yup" ("It is all right, thanks" can be a polite no); all but "please" may also stand among the answers. A message that holds anything else or more than 40 words, or these in another order ("Please correct"), is refused, and so is one that ends in "correct, please" or "right, please", which may ask for a change.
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

### Requirement: The same loop on Gemini

On a visitor's Gemini key the agent SHALL run the same loop, instructions, tools and Save check on the Gemini API with streaming, the model from `GEMINI_MODEL`, a low thinking level and a limit on output tokens. A reply SHALL go back in the next request with its parts unchanged, thought signatures included, and every tool result SHALL name the tool it answers. A reply that ended for any reason but `STOP`, or a conversation the API blocked, SHALL be discarded like a truncated one, and a stream that closed before a reason to finish arrived SHALL count as a failed request. A request the API could not take (408 or 5xx, or no connection) SHALL be tried again: up to three more times, after 0.5, 1.5 and 3 seconds, when the API answered so, and once in all when there was no connection. One refused for a spent quota SHALL NOT.

#### Scenario: Tool turn on Gemini

- **WHEN** a Gemini reply calls two tools, one of them with a thought signature
- **THEN** both tools run in order, and the next request holds that reply unchanged and then one user turn with two function responses in the same order

#### Scenario: Truncated reply on Gemini

- **WHEN** a Gemini reply holds a function call and ends with `MAX_TOKENS`
- **THEN** the tool does not run, and the agent tells the user it could not finish that step

#### Scenario: Spent quota

- **WHEN** the Gemini API answers 429
- **THEN** the request is not repeated, and the log holds the error's type and status only
