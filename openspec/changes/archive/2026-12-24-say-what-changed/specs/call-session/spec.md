## ADDED Requirements

### Requirement: Messages say what changed

An `action` message SHALL say in its field `form` which form the screen shows after the action, when the action tells: `new` for a form just opened, `open` for a form that was changed, `closed` when there is none any more. A `say` message that warns of a similar contact SHALL have `about: "similar_contact"`. The page SHALL take both from these fields and never from the text, which is only shown or spoken.

#### Scenario: The agent goes back to the list of contacts

- **WHEN** a form was open and the agent opens the list of contacts
- **THEN** the `action` message has `form: "closed"`, and the page no longer expects a save after the user's words

#### Scenario: Starting a contact stops at the list

- **WHEN** the list opened, and then the user interrupts or the new form does not open
- **THEN** the page gets an `action` with `form: "closed"`

#### Scenario: The form opens, though starting a contact failed

- **WHEN** the browser is at the new form, but the step that opens it reports a failure, interrupted or not
- **THEN** the page gets an `action` with `form: "new"`

#### Scenario: The form is filled after the warning

- **WHEN** the agent warned of a similar contact, a field of the same form is filled, and the user says "create a new one"
- **THEN** the page still takes these words for a permission to save

#### Scenario: A new form is opened after the warning

- **WHEN** the agent warned of a similar contact, opens a new form, and the user says "create a new one"
- **THEN** the page does not take these words for a permission to save

#### Scenario: A sentence reads like the warning

- **WHEN** a `say` without `about` begins with "The CRM already has a contact named"
- **THEN** the page speaks it and changes nothing else
