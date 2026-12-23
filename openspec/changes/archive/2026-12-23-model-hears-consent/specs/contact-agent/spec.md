## MODIFIED Requirements

### Requirement: Read-back comes from the form

The sentence the user hears before a save SHALL be built by the server from the values read from the form, with empty fields left out, so the user hears what the form holds and not what the model remembers. The agent SHALL have a `read_back` tool that reads the current form through the driver and sends that sentence for speech, and, once the page reported it as spoken, SHALL send a sentence of its own that asks "Shall I create this contact?". The session SHALL record the read-back as heard when the page reported the sentence with the values as complete: spoken to its end, or shown in the transcript because the browser could not speak it (`voice-interface`). It SHALL record it as begun when the user heard at least one word of that sentence. When `read_back` is the last tool of a response, the agent SHALL wait for the user after that question and send the tools' results together with the user's answer, so no sentence of the model follows the question. A read-back the user interrupts while the form is still being read from the CRM SHALL NOT be spoken or recorded, and one cut off while its values are spoken SHALL NOT be followed by the question. An empty form is said to be empty, and the user is not asked to save it.

A form the user knows SHALL NOT be read to them again. Once the values of the form as it is now were heard to their end, or cut off after at least one word, `read_back` SHALL ask only the question again, since the user sees the form and stopped the reading themselves. It SHALL read the values again only when the model says that the user asked to hear them. An answer to the repeated question counts like an answer to the first.

After a change to a form the user has heard to its end, `read_back` SHALL read only the fields that differ from what they heard, and say of an emptied one that it is empty. It SHALL read the whole form when every value of it is new, when nothing differs, when the user asked to hear it, when the reading before the change was cut off, and for another contact: once `start_new_contact` or `cancel_form` starts, the next reading holds the whole form.

#### Scenario: One value corrected

- **WHEN** the user heard the whole read-back, the model then replaced the email address, and calls `read_back`
- **THEN** the user hears the new email address and the question, and not the name again

#### Scenario: The user spoke over the values

- **WHEN** the user cut the values off with any words, and the model calls `read_back` with the form unchanged
- **THEN** the user hears only "Shall I create this contact?", and a "Yes" to it allows the save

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
- **THEN** the agent sends its next request with the note that no words were recognized

#### Scenario: Read-back cut off

- **WHEN** the user interrupts while the read-back is being spoken
- **THEN** the session does not record that read-back as heard

#### Scenario: Read-back interrupted before the form was read

- **WHEN** the user interrupts while `read_back` is still reading the form
- **THEN** no read-back is spoken

### Requirement: Save only after the user's confirmation

The model SHALL decide whether the user agreed to the contact or asked for it. It SHALL go by what they mean in their latest message, in any words and any language, also when the recognizer garbled them or when they are annoyed; no list of phrases SHALL stand between the user and the save. The system prompt SHALL tell the model to call `save_contact` as soon as the user agrees or asks, whether or not the form was read aloud, and not to call it when their latest message refuses or puts the save off, asks a question, corrects or adds a detail, or answers something else the agent asked.

The server SHALL decide in code what does not depend on meaning. `save_contact` SHALL run only when all of these hold; otherwise the `tool_result` SHALL name the failed condition and tell the model what to do:

1. The user knows the form as it is now: since its last change the agent filled it on the screen, the user heard at least one word of its values, or they were asked about it again. An action that can change the form (`start_new_contact`, `fill_form`, `select_account`, `clear_account`, `cancel_form`) counts as a change once it starts, even when it then fails. While the save question about an older version of the form is still unanswered, only the reading of the new values counts. When the user stopped the agent before it made all the changes of its last step, the form SHALL be read or filled again first.
2. The user's latest message came after that.
3. The `user_confirmation` the model gives means that message and not an earlier one: at least half of its words are in it. The model tidies up what it quotes, so an exact quote is not needed.
4. The message is not the agent's own voice ("The agent's own words are no confirmation").
5. No save was tried since that message, and no interruption came after it: one confirmation allows one try.

#### Scenario: Confirmed

- **WHEN** the read-back was heard to its end, the user then said "Yes, save it", and the model calls `save_contact` with `user_confirmation: "Yes, save it"`
- **THEN** the driver saves the contact

#### Scenario: Consent in the user's own words

- **WHEN** the user says "I told you you can create a contact, please", "What are you doing? Create." or "All fine by me, go for it", and the model calls `save_contact`
- **THEN** the driver saves the contact

#### Scenario: Consent the recognizer garbled

- **WHEN** the server receives "You can You can create create please create a contract.", and the model calls `save_contact` with `user_confirmation: "You can create a contact."`
- **THEN** the driver saves the contact

#### Scenario: Confirmation older than a correction

- **WHEN** the user said "Yes, save it", the model then changed the first name, and calls `save_contact` with that quote
- **THEN** the save does not run, and the `tool_result` says that the user said it before the form held what it holds now

#### Scenario: Correction that fails partway

- **WHEN** the read-back was heard, the user says "Yes, save it", and a `fill_form` after it changes a field and then fails
- **THEN** the save does not run

#### Scenario: Invented confirmation

- **WHEN** the user's latest message is "Hmm, wait", and the model calls `save_contact` with `user_confirmation: "Yes, save it"`
- **THEN** the save does not run, and the `tool_result` tells the model to read the latest message again

#### Scenario: Save stopped without words

- **WHEN** the user said "Yes", then interrupted before the click without a word, and the model calls `save_contact` with the same quote again
- **THEN** the save does not run, and the `tool_result` tells the model to ask the user again

#### Scenario: Second try on one confirmation

- **WHEN** a try to save on the user's "Save it" did not store the contact, and the model calls `save_contact` again with the same quote
- **THEN** the save does not run, and the `tool_result` tells the model to ask the user again

#### Scenario: Request over the read-back

- **WHEN** the user says "Please create a contact" while the values are being spoken, which cuts them off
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

### Requirement: A similar contact is created when the user wants it

When the CRM warns before a save that similar contacts exist, the agent SHALL save nothing yet. The server SHALL then say itself that the CRM already has such a contact, with the name and email of the first one the user has not been told about, each cut to 60 characters, and how many more such there are, and SHALL ask its save question, which the user answers like the one after a read-back. When `save_contact` is the last tool of the response, the agent SHALL wait for that answer. When the user was told of another one before, the sentence SHALL say so ("one more contact named"), since the names are often the same. A contact counts as known to the user once they heard that sentence as far as the name it gives, or, when it tells of several, to its end, before their next words; cut off earlier, or answered before it was heard, it SHALL be said again before a save. The next save the Save check allows SHALL create the contact beside the known ones, also after the user changed a detail, and SHALL be stopped again only by a contact the user has not been told about. What the user knows SHALL be forgotten when the form is closed or another one is opened. The warning is the agent's own voice like any other sentence: returned by the microphone, neither its words nor the name in it ("Wright" as "right") allow the save ("The agent's own words are no confirmation").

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

### Requirement: The agent's own words are no confirmation

A confirmation can be the agent's own voice, returned by the microphone. The Save check SHALL refuse a message that is nothing but a piece of what the agent sent for speech, one sentence after the other, since the user knows the form: from its filling or its last reading on, or, when only the question was asked again, from the first sentence after the user's latest message on; when that question follows the sentence about a similar contact, from that sentence on. Case, punctuation and the recognizer's "contract" for "contact" SHALL NOT matter. A message also counts as such a piece when it is what those words can sound like: "Wright" (also at the end of a name), "write" and "rite" as "right", "shore", "Shure" and "Schur" as "sure", "DeWitt" as "do it". One word of the question "Shall I create this contact?" alone SHALL pass, since "Create" is a whole answer to it. A message with a word more than the agent's SHALL pass, and so SHALL one the page marks as no echo. The page SHALL mark what the user typed, and spoken words when the browser first showed all of them more than a second after the agent's last voice, with the agent silent, unless it cannot tell when that was, the microphone, when the page records it, has heard no sound since that second, or the text of the recording holds more words than the browser showed. The `tool_result` of a refusal SHALL say that the message repeats the agent's own words. No refusal SHALL tell the model which words to ask for, since the agent would say them first. The system prompt SHALL tell the model never to ask whether to save itself and never to tell the user which words to say.

#### Scenario: Part of the save question comes back as an echo

- **WHEN** the read-back and its "Shall I create this contact?" were heard to their end, the page then sends `user_text` "create this contact", and the model calls `save_contact` with that quote
- **THEN** the save does not run, and the `tool_result` tells the model to ask through `read_back`

#### Scenario: The end of the values comes back with the question

- **WHEN** the agent read "Country: Germany." and asked "Shall I create this contact?", the page then sends `user_text` "Germany. Shall I create this contact?", and the model calls `save_contact` with that quote
- **THEN** the save does not run

#### Scenario: The warning about a similar contact comes back with the question

- **WHEN** the agent said "The CRM already has a contact named Anna Testenko." and asked its save question, the page then sends `user_text` "contact named Anna Testenko. Shall I create this contact?", and the model calls `save_contact` with that quote
- **THEN** no second contact is created

#### Scenario: A sentence before the repeated question comes back with it

- **WHEN** the user knows the form and asks where the last name is, the agent says "This is the last name." and asks its save question again, the page then sends `user_text` "This is the last name. Shall I create this contact?", and the model calls `save_contact` with that quote
- **THEN** the save does not run

#### Scenario: The user says the words of the question after a pause

- **WHEN** the agent asked "Shall I create this contact?", the browser first shows "create this contact" two seconds after the question ended, the microphone heard a sound in that time, and the model calls `save_contact` with that quote
- **THEN** the driver saves the contact

#### Scenario: A slow recognizer returns the question

- **WHEN** the browser first shows "create this contact" two seconds after the question ended, and the microphone has heard no sound since the question
- **THEN** the page does not mark it, and the save does not run

#### Scenario: The user types the words of the question

- **WHEN** the read-back and its question were heard to their end, the user types "Create this contact", and the model calls `save_contact` with that quote
- **THEN** the driver saves the contact

#### Scenario: The agent's own words come back as a confirmation

- **WHEN** the read-back was heard to its end, the agent then said "Say save it when you are ready", the page sends `user_text` "save it", and the model calls `save_contact` with `user_confirmation: "save it"`
- **THEN** the save does not run, and the user's "Yes" to the question asked again saves

#### Scenario: A name that sounds like a word of consent

- **WHEN** the form's last name is "Wright", the read-back and its question were heard to their end, the page then sends `user_text` "right", and the model calls `save_contact` with that quote
- **THEN** the save does not run; a "yes, that's right" from the user saves

#### Scenario: The user's own yes beside a word of the read-back

- **WHEN** the form's description holds "Save it for May", the read-back and its question were heard to their end, and the user says "Yes, save it"
- **THEN** the driver saves the contact
