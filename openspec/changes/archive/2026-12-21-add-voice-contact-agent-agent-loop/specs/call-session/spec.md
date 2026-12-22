## ADDED Requirements

### Requirement: No secrets reach the client

The server MUST NOT send the Claude credential, a visitor's key, raw API errors or server stack traces to the page.

#### Scenario: API error

- **WHEN** the Claude API returns an error
- **THEN** the page receives a short message that the agent cannot answer right now, and the details are only in the server log

## MODIFIED Requirements

### Requirement: One isolated browser per call

The server SHALL start a new browser context and driver for a WebSocket connection when that connection sends `start_call`, not when it opens, and SHALL close the context when the connection closes, when the call ends, or when the session fails. A connection that sends no `start_call` within 10 seconds, or sends another message first, SHALL be closed. A call's place under the cap SHALL be freed only once its browser context is closed, also when the page leaves while the browser is still starting. The server SHALL ping the page and close a connection that misses a pong, and SHALL cut off a page that does not answer the server's close within 5 seconds. A failure of the call's agent or of its CRM page SHALL end that call and no other.

#### Scenario: Two calls at once

- **WHEN** two pages start a call at the same time
- **THEN** each gets its own browser context, and a form filled in one does not appear in the other's screen stream

#### Scenario: Connection that never starts a call

- **WHEN** a client opens the WebSocket and sends nothing
- **THEN** no browser is started, and the connection is closed after 10 seconds

#### Scenario: Another message before `start_call`

- **WHEN** a client's first message is not `start_call`
- **THEN** the connection is closed with code 1008, and nothing is started, also when a `start_call` arrives before the close completes

#### Scenario: Second `start_call`

- **WHEN** a page sends `start_call` again on the same connection
- **THEN** the second one is ignored: the call keeps one browser and one agent

#### Scenario: Page closed mid-call

- **WHEN** the WebSocket closes while the call is open and an action is running
- **THEN** the running action is aborted, no request to the Claude API stays open, the call's agent is closed, the screen stream is stopped, the browser context is closed and the call's place is free for another call, which the server log records with the session id

#### Scenario: Page leaves while the browser starts

- **WHEN** the WebSocket closes during the CRM login or while the screen stream starts
- **THEN** no agent is created, the browser context is closed once that step is over, and only then is the call's place free for another call

#### Scenario: End call while the browser starts

- **WHEN** the page sends `end_call` before the call is open
- **THEN** the page receives `call_ended` with the reason `user` at once, nothing more is started, and the browser context is closed

#### Scenario: Page that stops answering

- **WHEN** the page stops answering the server's pings while the TCP connection stays half open
- **THEN** the connection is closed after a missed pong, and the call is cleaned up as if the page had closed it

#### Scenario: CRM page lost

- **WHEN** the CRM page crashes or the browser under it exits during a call
- **THEN** the page receives `call_ended` with the reason `crm_unreachable`, the browser context is closed, and the call's place is free for another call

#### Scenario: Page that never answers the close

- **WHEN** the server closes a call's connection and the page does not answer within 5 seconds
- **THEN** the connection is cut off, and the browser context is closed

#### Scenario: Server stops during a call

- **WHEN** the server stops while a call is open or its browser is still starting
- **THEN** it waits until that call's browser context is closed

#### Scenario: Agent failure

- **WHEN** the call's agent throws while it handles a message
- **THEN** that call ends with the reason `error`, and the server keeps taking calls

### Requirement: A visitor may bring their own Claude key

The server SHALL accept an optional Claude API key in `start_call` and SHALL use it, and no other credential, for that call's requests. It MUST keep the key in memory for that call only, MUST NOT write it to a log, a file or the transcript, MUST NOT send it back to the page, and SHALL check it with a request that costs nothing before it starts the browser. Usage on a visitor's key SHALL NOT count against the daily token budget. The access code, when configured, is required for such a call too.

#### Scenario: Call on the visitor's key

- **WHEN** `start_call` carries a valid key and the right access code
- **THEN** the call opens, every Claude request of that call is made with that key, and the daily budget's count does not change

#### Scenario: Key the API refuses

- **WHEN** `start_call` carries a key that the check request refuses
- **THEN** the page receives `key_rejected`, no browser is started, and the key is in no log line

#### Scenario: Key after the call

- **WHEN** a call on a visitor's key ends
- **THEN** the server holds no copy of the key, and the next call from the same page needs it again

#### Scenario: API error that quotes the request

- **WHEN** the Claude API answers a request made with a visitor's key with an error
- **THEN** the page receives the short message that the agent cannot answer right now, and the server log holds the error's type and status without the request's headers

#### Scenario: Page leaves during the check

- **WHEN** the connection closes while the key is being checked
- **THEN** the check request is cancelled, and no browser is started for it

### Requirement: Limits on sessions and cost

The server SHALL cap concurrent calls, end a call after an idle period and after a maximum duration, cap the number of agent turns per call, and stop starting agent turns on the server's credential once the day's token budget is spent. When a limit ends a call, the agent SHALL say so and say whether the contact was saved, after waiting up to 5 seconds for a save that was already clicked; a save still running after that wait is told as one whose outcome could not be confirmed. The budget SHALL count every request made with the server's credential: one stopped by an interruption or failed counts with the tokens it used before it stopped, and one the server-side fallback served counts every model that ran. The server SHALL keep passing the page's speech reports and frame confirmations while the goodbye is spoken, and SHALL close the session once the goodbye was spoken or after 12 seconds.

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
