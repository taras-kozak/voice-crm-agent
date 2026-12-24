## MODIFIED Requirements

### Requirement: Contact details come from the user

Neither `fill_form` nor `start_new_contact` SHALL type an email address when no message of the user about the contact in progress holds anything like one: an "@", two words joined by a dot, or a word people say in an address ("dot", "com", "gmail"), or "point" or "period" after "at" and a word. A message that ends in "@" or "at" holds none, since the rest of the address is missing, unless a whole address stands before the "at" or the "at" follows a dot ("firma.at", "firma dot at"). After one that ends in a name and "@", only the messages that follow it count. Neither SHALL type a phone number when no message holds three digits or number words in a row, those of an email address left out. The messages about the contact in progress begin with the one that confirmed the save of the contact before it, or that led to its unsaved form being dropped; before that, all messages of the call count.

What the user said earlier in the call, and an address or number accepted earlier in it, SHALL count only when it holds the value itself: the address as written or as spoken ("bob at example dot com"), or the digits of the number, as digits or as words. So details given for two contacts at once, and the same address for a second contact, are typed.

When the user did not give the detail, no form is opened and nothing is typed, and the `tool_result` SHALL tell the model to ask for the detail. For the contact in progress the value itself is not compared, because speech arrives misheard and the model repairs it. Emptying a field is always allowed.

#### Scenario: Address the user did not say

- **WHEN** the user said "Anna Kovalenko. Add also please a mail." and the model calls `fill_form` with `anna.kovalenko@example.com`
- **THEN** no field is typed, and the model learns that it has to ask for the address

#### Scenario: Address cut off after the "@"

- **WHEN** the user's words arrived as "a.kovalenko@" and the model fills `a.kovalenko@example.com`
- **THEN** no field is typed, and the model learns that it has to ask for the address

#### Scenario: Misheard address

- **WHEN** the user's words arrived as "Then dog and example.com" and the model fills an address
- **THEN** the address is typed, and the read-back lets the user check it

#### Scenario: Address made up for the second contact

- **WHEN** a contact with an email address was saved, the user says "Now Bob Testenko", and the model calls `start_new_contact` with `bob.testenko@example.com`
- **THEN** no form is opened, and the model learns that it has to ask for the address

#### Scenario: Two contacts in one message

- **WHEN** the user said "Create Anna Testenko, anna at example dot com, and Bob Testenko, bob at example dot com", the first contact was saved, and the model calls `start_new_contact` with `bob@example.com`
- **THEN** the form is opened and the address is typed

#### Scenario: Next contact in the confirmation

- **WHEN** the user confirms the save with "Yes, and then add Olha Kovalenko, her mail is Olga gmail com", and the model fills an address for the second contact
- **THEN** the address is typed

### Requirement: Narrated actions

Every tool that changes the screen SHALL require a `say` field: one short sentence the agent speaks while the action runs. The sentence SHALL be sent for speech at the moment its action starts, and never earlier. The agent SHALL start the next screen-changing action only after the page reported the previous action's sentence as finished or cut off, or after a timeout without that report: 6 seconds plus 200 milliseconds per character, which is longer than the page itself waits for its voice (`voice-interface`, "Speech progress is reported").

Text that a reply holds next to its tool calls SHALL NOT be spoken. The next request SHALL then tell the model, before any words of the user, that the user did not hear that text, since the text stays in the history. The server log SHALL record that it happened, without the text.

#### Scenario: Question next to an action

- **WHEN** a reply holds the text "What is her phone number?" and a call of `start_new_contact`
- **THEN** only the `say` sentence of the action is spoken, and the next request says that the text next to the action was not spoken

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
