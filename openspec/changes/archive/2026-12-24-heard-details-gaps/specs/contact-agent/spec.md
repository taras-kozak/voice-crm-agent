## MODIFIED Requirements

### Requirement: Contact details come from the user

Neither `fill_form` nor `start_new_contact` SHALL type an email address when no message of the user about the contact in progress holds anything like one: an "@", two words joined by a dot, or a word people say in an address ("dot", "com", "gmail"), or "point" or "period" after "at" and a word. A message that ends in "@" or "at" holds none, since the rest of the address is missing, unless a whole address stands before the "at" or the "at" follows a dot ("firma.at", "firma dot at"). After one that ends in a name and "@", only the messages that follow it count; while it is the latest one, an address it holds whole counts too. Neither SHALL type a phone number when no message holds three digits or number words in a row, those of an email address left out. The messages about the contact in progress begin with the one that confirmed the save of the contact before it, or that led to its unsaved form being dropped; before that, all messages of the call count. Emptying the open form, its account included, does not end the contact. When `start_new_contact` follows on the empty form, the next contact begins with the message that emptied it.

What the user said earlier in the call, and an address or number accepted earlier in it, SHALL count only when it holds the value itself: the address as written or as spoken ("bob at example dot com"), or the digits of the number, as digits or as words, with "hundred" as two zeros. The digits of a written email address, also of one whose end is missing, SHALL NOT count as a number. While the latest message ends in a name and "@", no address from before it SHALL count, since the user is still giving another one. So details given for two contacts at once, and the same address for a second contact, are typed.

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

#### Scenario: Accepted address, then a new one cut off

- **WHEN** `anna@example.com` was accepted, the user says "No, anna@", and the model fills `anna@example.com` again
- **THEN** no field is typed, and the model learns that it has to ask for the address

#### Scenario: Whole address next to a cut-off one

- **WHEN** the user says "Keep anna@example.com, and add Bob, bob@", and the model fills `anna@example.com`
- **THEN** the address is typed

#### Scenario: Back to the accepted address

- **WHEN** the user said "No, anna@" and then "Keep the old one", and the model fills the address accepted before
- **THEN** the address is typed

#### Scenario: Number said with "hundred"

- **WHEN** the user said "five five five oh one hundred" before the first contact was saved, and the model fills `555 0100` for the second
- **THEN** the number is typed

#### Scenario: Digits of an address

- **WHEN** the only digits the user gave are those of `anna15550100@example.com`, for the first contact, and the model fills `15550100` for the second
- **THEN** no form is opened, and the model learns that it has to ask for the number

#### Scenario: Form emptied for the same contact

- **WHEN** the user gave an address the recognizer misheard, a later message has the form emptied, and the model then fills that address
- **THEN** the address is typed
