## ADDED Requirements

### Requirement: Contact details come from the user

`fill_form` SHALL NOT type an email address when no message of the user in this call holds anything like one: an "@", two words joined by a dot, or a word people say in an address ("dot", "com", "gmail"), or "point" or "period" after "at" and a word. A message that ends in "@" or "at" holds none, since the rest of the address is missing, unless a whole address stands before the "at" or the "at" follows a dot ("firma.at", "firma dot at"). After one that ends in a name and "@", only the messages that follow it count. It SHALL NOT type a phone number when no message holds three digits or number words in a row, those of an email address left out. In both cases nothing is typed, and the `tool_result` SHALL tell the model to ask for the detail. The value itself is not compared, because speech arrives misheard and the model repairs it. Emptying a field is always allowed.

#### Scenario: Address the user did not say

- **WHEN** the user said "Anna Kovalenko. Add also please a mail." and the model calls `fill_form` with `anna.kovalenko@example.com`
- **THEN** no field is typed, and the model learns that it has to ask for the address

#### Scenario: Address cut off after the "@"

- **WHEN** the user's words arrived as "a.kovalenko@" and the model fills `a.kovalenko@example.com`
- **THEN** no field is typed, and the model learns that it has to ask for the address

#### Scenario: Misheard address

- **WHEN** the user's words arrived as "Then dog and example.com" and the model fills an address
- **THEN** the address is typed, and the read-back lets the user check it

## MODIFIED Requirements

### Requirement: Read-back comes from the form

The sentence the user hears before a save SHALL be built by the server from the values read from the form, with empty fields left out, so the user hears what the form holds and not what the model remembers. The agent SHALL have a `read_back` tool that reads the current form through the driver and sends that sentence for speech, and, once the page reported it as spoken, SHALL send a sentence of its own that asks "Shall I create this contact?". The session SHALL record the read-back as heard only when the page reported both sentences as complete: spoken to their end, or shown in the transcript because the browser could not speak them (`voice-interface`). When `read_back` is the last tool of a response, the agent SHALL wait for the user after that question and send the tools' results together with the user's answer, so no sentence of the model follows the question. A read-back the user interrupts while the form is still being read SHALL NOT be spoken or recorded, and one cut off while its values are spoken SHALL NOT be followed by the question. An empty form is said to be empty, and the user is not asked to save it.

When the user has already heard exactly this form to its end, `read_back` SHALL ask only the question again; it SHALL read the values again when the model says that the user asked to hear them, or when the user since said anything that can be about the values: any word that does not belong to a yes, to courtesy or to a phrase such as "one moment" or "you can go on", or a request to correct something ("please correct", "correct it"). An answer to the repeated question counts like an answer to the first.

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

The server SHALL decide in code whether a save may run, from the form's changes, the read-backs the user heard to their end, what the agent said after them, the user's messages and the quote the model gives. The `save_contact` tool SHALL require a `user_confirmation` field with that quote, and the agent SHALL run the save only when the decision allows it; otherwise the `tool_result` SHALL be the decision's message. The save is allowed only when all of these hold; otherwise the decision SHALL name the failed condition and tell the model what to do: ask again through a new read-back, after dealing with what the user said when that was not permission:

1. A read-back was reported as complete after the last change to the form. An action that can change the form (`start_new_contact`, `fill_form`, `select_account`, `clear_account`, `cancel_form`) counts as a change once it starts, even when it then fails.
2. The quote appears (ignoring case, punctuation and how "okay" is spelled) in a user message received after that read-back ended.
3. That message is the latest user message.
4. That message holds no question mark and no symbol such as an emoji.
5. That message, and the quote too, gives plain permission: without case, punctuation and the sounds "um", "uh" and "hmm", and "oh", "ah" or "well" before "yes", "yeah", "yep", "yup" or "sure", and with "uh-uh" read as "no", it is made only of whole phrases from these lists, in this order, with at least one answer or request. Answers: "yes", "yeah", "yep", "yup", "sure", "of course", "definitely", "absolutely", "okay", "ok", "alright", "perfect", "correct", "right", "it's correct", "that's correct", "that's right", "that is correct", "that is right", "all correct", "that's all correct", "everything is correct", "looks good", "that looks good", "everything looks good", "sounds good", "confirm", "confirmed", "I confirm", "I agree", "agreed", "it's good", "it's all correct", "it is correct", "it looks good", "everything is good", "this is correct", "everything's correct", "that's perfect", "all right". "You can", "you may", "you shall" and "you can, yes" are answers too, but only courtesy may follow them: "You can correct" asks for a change. Requests, each with an optional "please" before it, and an optional "now" before the first and after the last: "do it", "please do", "go for it", "go ahead", "save", "save it", "save the contact", "save this contact", "go ahead and save", "go ahead and save it", "go ahead and save the contact", "go ahead and create it", "go ahead and create the contact", "go ahead and create this contact", "go ahead and create", "go ahead and do it", "save contact", "save this", "save that", and any of these, or a request to create the contact, after "you can", "you can please", "you can go ahead and", "you may", "you shall", "you should", "I want you to", "I would like you to", "I'd like you to" or "let's", and also "you can create a contact" and "you can do that". A request to create the contact is "create", "create" with "it", "this", "that", "him", "her" or "this one", "create", "add" or "make" with "contact", "the contact" or "this contact", "create this contact for me", "save him" and "save her". No permission alone are a request to create the contact, "create a contact", "go on", "continue", "proceed" and "do that"; of these only the first two and "do that" count after "you can". "A new contact" is refused everywhere, since it can be another one, and so are "add her" and "make it", which can go on with a detail. Before the first request there may also be "and", "so" or "then", and after the last a wish to open or show the record ("and then open it"). Courtesy, no permission alone: "please", "thanks", "thank you", "nice", "great", "good", "very good", "cool", "fine", "all good", "that's fine", "that is fine", "it's fine", "I do", "that's it", and "it is" right after "yes", "yeah", "yep" or "yup" ("It is all right, thanks" can be a polite no); all but "please" may also stand among the answers. A message that holds anything else or more than 40 words, or these in another order ("Please correct"), is refused, and so is one that ends in "correct, please" or "right, please", which may ask for a change.
6. That message holds the word "save" in the user's own consent (rule 8), or it answers the save question the read-back ends with: the user heard no whole word of any sentence the agent sent for speech between that question and the message (a "yes" said while its first word begins answers the question), and every user message received since the read-back ended gives plain permission or is a piece of the save question, returned by the microphone. A bare "yes" to anything else the agent asked, or an "okay" that follows a "no", is not permission to save.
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

#### Scenario: No read-back heard

- **WHEN** the user said "Save it" while the read-back was still being spoken, which cut it off
- **THEN** the save does not run, and the `tool_result` says the user has not heard the current details

### Requirement: Narrated actions

Every tool that changes the screen SHALL require a `say` field: one short sentence the agent speaks while the action runs. The sentence SHALL be sent for speech at the moment its action starts, and never earlier. The agent SHALL start the next screen-changing action only after the page reported the previous action's sentence as finished or cut off, or after a timeout without that report: 6 seconds plus 200 milliseconds per character, which is longer than the page itself waits for its voice (`voice-interface`, "Speech progress is reported").

#### Scenario: Action with speech

- **WHEN** the agent calls `fill_form` with `say: "I'm entering Anna's name and email."`
- **THEN** the page receives that sentence for speech before the driver types the first character

#### Scenario: Two quick actions

- **WHEN** a response requests `open_contacts` and `start_new_contact`, and the first click finishes while its sentence is still being spoken
- **THEN** the second action and its sentence start only after the page reports the first sentence finished

#### Scenario: Speech report lost

- **WHEN** the page never reports the end of a sentence of 10 characters
- **THEN** the next action starts 8 seconds after the previous one finished, and the server log records the missing report

#### Scenario: Long sentence not reported

- **WHEN** the page never reports the end of the form's values, a sentence of 150 characters
- **THEN** the save question follows 36 seconds after the values were sent

### Requirement: The agent's own words are no confirmation

A confirmation can be the agent's own voice, returned by the microphone. The question that ends a read-back SHALL be "Shall I create this contact?", which holds no word that counts as a confirmation. The Save check SHALL NOT count an answer or a request of a message when it, or a listed phrase inside it, is in a sentence the agent sent for speech from the read-back on, the read-back included; when only the question was asked again, from that question on. A word of such a sentence that sounds like a listed phrase SHALL count as that phrase, since the recognizer may write it so: "Wright" (also at the end of a name), "write" and "rite" as "right", "shore", "Shure" and "Schur" as "sure", "DeWitt" as "do it", "all right" and "Al Wright" as "alright", and "alright" as "all right". It SHALL refuse a message with nothing left to count, and the `tool_result` SHALL say that the message repeats the agent's own words and needs a new read-back. No refusal SHALL tell the model to ask for words that count as a confirmation, since the agent would say them first: every refusal SHALL say to ask through a new read-back. The system prompt SHALL tell the model never to ask whether to save itself and never to tell the user which words to say.

#### Scenario: Part of the save question comes back as an echo

- **WHEN** the read-back and its "Shall I create this contact?" were heard to their end, the page then sends `user_text` "create this contact", and the model calls `save_contact` with that quote
- **THEN** the save does not run, and the `tool_result` says the message is not a confirmation

#### Scenario: The agent's own words come back as a confirmation

- **WHEN** the read-back was heard to its end, the agent then said "Say save it when you are ready", the page sends `user_text` "save it", and the model calls `save_contact` with `user_confirmation: "save it"`
- **THEN** the save does not run, and the `tool_result` says the message repeats the agent's own words and needs a new read-back

#### Scenario: Asking again after an unclear answer

- **WHEN** the read-back was heard to its end, the user said "Save it later", and the model calls `save_contact` with `user_confirmation: "Save it"`
- **THEN** the save does not run, and the `tool_result` tells the model to call `read_back` again and does not tell it to ask for "save it"

#### Scenario: A value in the read-back comes back as a confirmation

- **WHEN** the form's description holds "save it", the read-back and its question were heard to their end, the page then sends `user_text` "save it", and the model calls `save_contact` with that quote
- **THEN** the save does not run, and the `tool_result` says the message repeats the agent's own words and needs a new read-back

#### Scenario: A name that sounds like a word of consent

- **WHEN** the form's last name is "Wright", the read-back and its question were heard to their end, the page then sends `user_text` "right", and the model calls `save_contact` with that quote
- **THEN** the save does not run, and the `tool_result` says the message repeats the agent's own words and needs a new read-back; a "yes" from the user still saves

#### Scenario: The user's own yes beside a word of the read-back

- **WHEN** the form's description holds "Save the date for May", the read-back and its question were heard to their end, and the user says "Yes, save it"
- **THEN** the driver saves the contact: the "yes" is the user's own

#### Scenario: Echo of the question's last words before the yes

- **WHEN** the read-back and its question were heard to their end, the page sends `user_text` "this contact" and then "Yes", and the agent said nothing in between
- **THEN** the save is allowed
