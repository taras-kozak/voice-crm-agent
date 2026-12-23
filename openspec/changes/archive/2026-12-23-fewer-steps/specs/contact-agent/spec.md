## ADDED Requirements

### Requirement: New contact in one step

`start_new_contact` SHALL take the contact's details the user has given so far, and SHALL open the Contacts list, open an empty form and type those details, without a request to the model in between, since the user waits in silence for each. The page SHALL get the opened form and the filled fields as two actions. A call with details SHALL be refused unless it holds both the first and the last name, each empty when the user has not said it; an empty one SHALL NOT be typed. When the form on the screen holds values that are not saved, it SHALL open nothing, SHALL leave them as they are and SHALL NOT say its sentence. The `tool_result` SHALL then name `fill_form` for the same contact, and `open_contacts`, which discards the form, for another one once the user agreed. After a save that nothing confirmed it SHALL say instead that the contact may be stored. An empty form, or one the browser has left, SHALL NOT stop it. The model SHALL be told to ask for every action it can already decide on in one reply.

#### Scenario: Name in the first words

- **WHEN** the user's first words are "The contact is Anna Kovalenko"
- **THEN** one reply of the model is enough to open the form and type both names

#### Scenario: Only one of the names

- **WHEN** the user said "It's Anna Testenko" and the model calls `start_new_contact` with the last name alone
- **THEN** the call is refused, and the error names the first name and says that it may be empty

#### Scenario: Form that is not saved

- **WHEN** a form holds "Kovalenko", not saved, and the model calls `start_new_contact` for "Testenko"
- **THEN** the form still holds "Kovalenko", and the `tool_result` has `is_error: true`

#### Scenario: Form that was opened and not filled

- **WHEN** the user interrupted after the form had opened and before its first field was typed, and the model calls `start_new_contact` again
- **THEN** the form is opened and filled

### Requirement: Failed change stops what depends on it

When `start_new_contact`, `fill_form`, `select_account` or `clear_account` did not succeed, the agent SHALL NOT run a `read_back` or a `save_contact` that follows it in the same reply, since the form does not hold what the user asked for. A field that was not filled and an account that was not linked count as no success. After a `start_new_contact` that returned an error, and until one in the same reply starts the contact, the agent SHALL NOT run a `fill_form`, `select_account` or `clear_account` of that reply either: they would change the contact still on the form. Their `tool_result` SHALL say why.

#### Scenario: Refused correction, then a save

- **WHEN** the form holds "Kovalenko", the user says "No, it's Testenko, and save it", and the reply holds a `fill_form` that is refused and a `save_contact`
- **THEN** nothing is saved, and the model gets both results

#### Scenario: Details of a contact that was not started

- **WHEN** the form holds "Kovalenko", not saved, and the reply holds a `start_new_contact` for "Bondar" and a `select_account`
- **THEN** no account is linked to "Kovalenko"

### Requirement: A reply waits while the user goes on speaking

When the model's reply comes less than 1.5 seconds after the page last reported recognition activity, and no `user_text` followed that report, the agent SHALL NOT speak or act on the reply yet. When a `user_text` arrives, the reply SHALL be dropped and the next request SHALL hold those words. When none arrives and the page reported nothing for 1.5 seconds, the agent SHALL go on with the reply, since the sound can have been noise or the agent's own voice.

#### Scenario: Correction right after a pause

- **WHEN** the user says "The first name is Olivia", the request is sent, and the user says "No, Olha" before the reply came
- **THEN** "Olivia" is never typed, and the next request holds "No, Olha"

#### Scenario: Noise while the model answers

- **WHEN** the page reports activity during a request, and no words follow
- **THEN** the reply is spoken and its actions run, 1.5 seconds after the last report

## MODIFIED Requirements

### Requirement: Contact details come from the user

Neither `fill_form` nor `start_new_contact` SHALL type an email address when no message of the user in this call holds anything like one: an "@", two words joined by a dot, or a word people say in an address ("dot", "com", "gmail"), or "point" or "period" after "at" and a word. A message that ends in "@" or "at" holds none, since the rest of the address is missing, unless a whole address stands before the "at" or the "at" follows a dot ("firma.at", "firma dot at"). After one that ends in a name and "@", only the messages that follow it count. Neither SHALL type a phone number when no message holds three digits or number words in a row, those of an email address left out. In both cases no form is opened and nothing is typed, and the `tool_result` SHALL tell the model to ask for the detail. The value itself is not compared, because speech arrives misheard and the model repairs it. Emptying a field is always allowed.

#### Scenario: Address the user did not say

- **WHEN** the user said "Anna Kovalenko. Add also please a mail." and the model calls `fill_form` with `anna.kovalenko@example.com`
- **THEN** no field is typed, and the model learns that it has to ask for the address

#### Scenario: Address cut off after the "@"

- **WHEN** the user's words arrived as "a.kovalenko@" and the model fills `a.kovalenko@example.com`
- **THEN** no field is typed, and the model learns that it has to ask for the address

#### Scenario: Misheard address

- **WHEN** the user's words arrived as "Then dog and example.com" and the model fills an address
- **THEN** the address is typed, and the read-back lets the user check it

### Requirement: Interruption before and after Save

The agent SHALL cancel a save when the interruption arrives before the driver clicks Save, and SHALL let a save finish once Save was clicked. When Save was clicked and the CRM did not confirm the save, the `tool_result` SHALL say that the contact may be saved and must not be saved again, and nothing SHALL tell the user it was not saved. As soon as the CRM confirmed a save, the server SHALL tell the user itself that the contact is saved, by the stored name, without waiting for the model, and the `tool_result` SHALL say that they were told. When that sentence was cut off, the next request SHALL tell the model that the user may not know of the save yet. The page SHALL show the save before that sentence. When the user interrupted before that sentence began, the server SHALL NOT speak it: the `tool_result`, or the later note of a save that did not report in time, SHALL NOT say that they were told, and the agent tells them. After a save the agent SHALL NOT claim it can change the saved record; this change has no edit action. The CRM shows the new record by itself after a save: the `tool_result` SHALL say so and that another contact starts with `start_new_contact`, unless it arrives late, as a note, since later actions may have moved the browser on, and the agent SHALL ask whether to add another contact, and offer neither to open that record nor to edit it.

#### Scenario: Interrupted before the click

- **WHEN** the cursor is moving to the Save button and the user says "Wait"
- **THEN** Save is not clicked, and the `tool_result` says "Not saved: the user interrupted"

#### Scenario: Save not confirmed

- **WHEN** Save was clicked and reading the stored record back fails
- **THEN** the `tool_result` says the contact may be saved and is not to be saved again, and a closing sentence at a limit says the save could not be confirmed

#### Scenario: Model slow after a save

- **WHEN** the CRM confirmed the save and the model takes seconds to reply
- **THEN** the user has already heard that the contact is saved, and the model's reply does not have to say it

#### Scenario: News of the save cut off

- **WHEN** the user interrupts the sentence that the contact is saved before its end
- **THEN** the next request says that they may not know it, so the agent tells them

#### Scenario: The question after a save

- **WHEN** a contact was saved
- **THEN** the `tool_result` says the browser is at the saved record, and the agent asks whether to add another contact without offering to open or edit that record

#### Scenario: A save that reports late

- **WHEN** the user interrupts after Save was clicked, the save does not report in time, and its result arrives after a new form was opened
- **THEN** the note tells of the save and the stored values, and does not say where the next contact starts

#### Scenario: Another contact after a save

- **WHEN** a contact was saved and the user asks for another one
- **THEN** `start_new_contact` opens the Contacts list and a new form, without `open_contacts` before it

### Requirement: Interruption between actions

When the user interrupts while tools run, the action in progress SHALL stop at its next safe point: after the field being typed for `fill_form`; after the Contacts list opened, after the form opened or after the field being typed for `start_new_contact`; and after the step in progress for an action with one step (a click, a whole account selection). The agent SHALL NOT start the remaining tools of that response. Each `tool_result` SHALL say what was done and what was not: the interrupted action lists the fields filled and the fields skipped, and each tool not started says it was not executed because of the interruption. An action that had started and fails after the interruption SHALL say that it may have partly happened, not that it was not executed.

#### Scenario: Interrupted while typing the second of four fields

- **WHEN** `fill_form` has first name, last name, email and phone, and the user interrupts while the last name is being typed
- **THEN** the last name is typed to the end, email and phone stay empty, and the `tool_result` lists first and last name as filled and email and phone as not filled because the user interrupted

#### Scenario: Tools not started

- **WHEN** a response requests `fill_form`, `select_account` and `highlight`, and the user interrupts during `fill_form`
- **THEN** `select_account` and `highlight` are not run, and the next user message has three `tool_result` blocks, the last two saying "Not executed: the user interrupted"

#### Scenario: Action stops quickly

- **WHEN** the user interrupts during a `fill_form` with eight fields
- **THEN** the driver stops typing within the time of one field, not after the remaining fields

#### Scenario: Started action that fails after the interruption

- **WHEN** the user interrupts while `fill_form` types, and it fails after it changed a field
- **THEN** its `tool_result` is an error that says it may have partly happened, and differs from the result of a tool that never started
