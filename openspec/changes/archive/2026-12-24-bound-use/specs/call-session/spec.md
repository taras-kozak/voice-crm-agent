## MODIFIED Requirements

### Requirement: Validated messages

The server SHALL parse every message from the page with a schema and, once `start_call` was accepted, SHALL ignore a message that does not match, logging its type; the 20th such message in a call SHALL end the connection. Binary messages are taken as the user's speech in an open call, and ignored otherwise. A first message that does not match closes the connection, as any first message other than `start_call` does. It MUST refuse a WebSocket frame larger than 16 KB and a `user_text` longer than 1000 characters.

#### Scenario: Malformed message

- **WHEN** the page sends `{"type":"user_text"}` without text during a call
- **THEN** the message is ignored, the call stays open, and nothing reaches the agent

#### Scenario: Oversized message

- **WHEN** a client sends a 1 MB frame
- **THEN** the connection is closed, and nothing reaches the agent

#### Scenario: Malformed messages without end

- **WHEN** a client sends messages that do not match the schema one after another during a call
- **THEN** the connection is closed at the 20th, and the log holds no more than one line for each of those

#### Scenario: Speech while nobody listens

- **WHEN** the page sends speech before the call listens or during the goodbye
- **THEN** it is ignored without a line in the log, and the connection stays open

### Requirement: Limits on sessions and cost

The server SHALL cap concurrent calls, end a call after an idle period and after a maximum duration, cap the number of agent turns per call, and stop starting agent turns on the server's credential once the day's token budget is spent. When a limit ends a call, the agent SHALL say so and say whether the contact was saved, after waiting up to 5 seconds for a save that was already clicked; a save still running after that wait is told as one whose outcome could not be confirmed. The budget SHALL count every request made with the server's credential: one stopped by an interruption or failed counts with the tokens the API reported before it stopped, or with an estimate of the tokens it sent when the API may have taken it and reported none. The server SHALL keep passing the page's speech reports and frame confirmations while the goodbye is spoken, and SHALL close the session once the goodbye was spoken or after 12 seconds.

#### Scenario: Capacity reached

- **WHEN** a page starts a call while the maximum number of calls is open
- **THEN** the page receives a `busy` message and no browser is started

#### Scenario: Idle call

- **WHEN** no user message arrives for the configured idle period
- **THEN** the agent says the call is ending, the page receives `call_ended` with the reason, and the session is closed

#### Scenario: Maximum duration

- **WHEN** a call reaches its maximum duration while the user keeps talking
- **THEN** the call ends the same way, with the duration as its reason

#### Scenario: Goodbye spoken

- **WHEN** the agent says a goodbye as the call ends, and the page reports it spoken
- **THEN** the screen keeps updating until then, and the page receives `call_ended` right after the report

#### Scenario: Turn cap reached with an unsaved form

- **WHEN** the call reaches its turn cap while the create form is filled and not saved
- **THEN** the agent says the call is ending and that the contact was not saved, and the session is closed

#### Scenario: Limit during a save

- **WHEN** a limit ends the call after the agent clicked Save and before the CRM stored the record, and the CRM confirms the save within the 5 seconds
- **THEN** the closing sentence says the contact was saved

#### Scenario: Save still running after the wait

- **WHEN** a limit ends the call after the agent clicked Save, and the CRM has not answered 5 seconds later
- **THEN** the closing sentence says the save could not be confirmed, not that the contact was not saved

#### Scenario: New form after an unconfirmed save

- **WHEN** the CRM did not confirm a save, the agent then filled a new form, and a limit ends the call
- **THEN** the closing sentence says the contact on the form was not saved and that an earlier save could not be confirmed

#### Scenario: Unconfirmed save after a saved contact

- **WHEN** a contact was saved, the CRM did not confirm the save of a second one, and a limit ends the call
- **THEN** the closing sentence says the save could not be confirmed and names the contact saved earlier

#### Scenario: Account action that left the form empty

- **WHEN** the only actions on an empty form looked for an account the CRM does not have, or removed an account when none was linked, and a limit ends the call
- **THEN** the closing sentence does not say that a contact on the form was not saved

#### Scenario: Day's budget spent before a call

- **WHEN** the day's token budget is spent and a page starts a call without a visitor's key
- **THEN** the page receives `budget_spent` with the configured video address and no browser is started, while a call that carries a visitor's key opens

#### Scenario: Day's budget spent during a call

- **WHEN** the tokens used since midnight UTC reach the configured budget while calls are open
- **THEN** each open call on the server's credential ends with a spoken message when it would send its next request, calls on a visitor's key go on, and no request is sent with the server's credential until the next day or until the server restarts, since the count is kept in memory

#### Scenario: Interrupted request on the server's credential

- **WHEN** the user interrupts a request made with the server's credential while it streams
- **THEN** the tokens it used before it stopped count against the day's budget

#### Scenario: Request interrupted before the first piece of its reply

- **WHEN** the user interrupts a request made with the server's credential before the API reported any tokens
- **THEN** an estimate from the length of what was sent counts against the day's budget
