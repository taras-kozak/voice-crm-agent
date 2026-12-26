## MODIFIED Requirements

### Requirement: Save only after the user's confirmation

The model SHALL decide whether the user agreed to the contact or asked for it. It SHALL go by what they mean in their latest message, in any words and any language, also when the recognizer garbled them or when they are annoyed; no list of phrases SHALL stand between the user and the save. The system prompt SHALL tell the model to call `save_contact` as soon as the user agrees or asks, whether or not the form was read aloud, and not to call it when their latest message refuses or puts the save off, only asks a question, corrects or adds a detail, or answers something else the agent asked. A request the server refused SHALL be used up: the system prompt SHALL tell the model that only a new message that itself agrees, or asks for the save, allows one, and so SHALL the result of a save refused because the user did not know the form when they spoke, or because their latest message does not agree. A save refused only because the quote is not from the latest message MAY be called again with words from that message.

With each `save_contact` the model SHALL say what the user's latest message does, taken by itself and apart from what they said before, except for a reproach as described below: it agrees to the save or asks for it, it only asks a question, or it does something else. The result of a `read_back`, or of a save that met a similar contact, SHALL say, when the user was asked the save question, that only a message that agrees, or asks for the save, allows one, and that before any try to save, a reproach after a request to save is such a message. When the user had asked for the save, now sees the form, and no save of it was tried, the system prompt SHALL tell the model that a reproach that it has not happened yet, such as "Why did you not save it right away?", asks for the save, and that a question whether it is saved, such as "Did you save it? If not, why not?", does not. It SHALL tell the model that after a try that did not store the contact, or that met a similar one, such a reproach does not ask for the save, and that when the user never asked for the save, neither a reproach nor a question why it is not saved asks for it. It SHALL tell the model that a request to add or create a contact, made before the user saw the form, is not a request to save it. A message that asks a question and also asks for the save SHALL count as asking for it, and so SHALL a request put as a question, such as "Can you save it?". A message the user went on with before the agent answered SHALL be judged together with the one it continues, unless a save on that one was already refused.

The server SHALL decide in code what does not depend on meaning. `save_contact` SHALL run only when all of these hold; otherwise the `tool_result` SHALL name the failed condition and tell the model what to do:

1. The user knows the form as it is now: since its last change the agent filled it on the screen, the user heard at least one word of its values, or they were asked about it again. An action that can change the form (`start_new_contact`, `fill_form`, `select_account`, `clear_account`, `cancel_form`) counts as a change once it starts, even when it then fails. While the save question about an older version of the form is still unanswered, only the reading of the new values counts. When the user stopped the agent before it made all the changes of its last step, the form SHALL be read or filled again first.
2. The user's latest message came after that.
3. The `user_confirmation` the model gives means that message and not an earlier one: at least half of its words are in it. The model tidies up what it quotes, so an exact quote is not needed.
4. The message is not the agent's own voice ("The agent's own words are no confirmation").
5. No save was tried since that message, and no interruption came after it: one confirmation allows one try.
6. The user did not begin to say it before the page had everything sent up to its last return to the call (`call-session`, "A call outlives a cut connection").
7. The model says that the latest message agrees to the save or asks for it.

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

#### Scenario: A question after a refused request

- **WHEN** the user named the contact together with "save it right now, do not ask me", that save was refused, the form was read back, the user then asks "Did you save it? If not, why not?", and the model calls `save_contact` and says that this message only asks a question
- **THEN** the save does not run, and the `tool_result` tells the model to deal with the question and that the earlier request no longer counts

#### Scenario: A reproach after a refused request

- **WHEN** the same save was refused, and the user says "Why did you not save it right away?" while the form is read back or after it, and the model calls `save_contact` and says that this message asks to save
- **THEN** the driver saves the contact

#### Scenario: Agreement after a refused request

- **WHEN** the same save was refused, and the user says "Yes, go ahead" while the form is read back or after it, and the model calls `save_contact` and says that this message agrees
- **THEN** the driver saves the contact
