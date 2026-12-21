The built part of this capability is archived as `2026-12-21-add-voice-contact-agent-call-server` and lives in `openspec/specs/call-session/spec.md`. What follows is still open: the parts the agent loop and the container add.

## ADDED Requirements

### Requirement: The browser sandbox stays on

The server MUST launch Chromium with its sandbox enabled, in the container as well, and MUST NOT pass `--no-sandbox`.

#### Scenario: Container start

- **WHEN** the server runs in the Docker image as the non-root user
- **THEN** Chromium starts with the sandbox, and the live check passes inside the container

### Requirement: No secrets reach the client

The server MUST NOT send the Claude credential, a visitor's key, raw API errors or server stack traces to the page.

#### Scenario: API error

- **WHEN** the Claude API returns an error
- **THEN** the page receives a short message that the agent cannot answer right now, and the details are only in the server log

## MODIFIED Requirements

### Requirement: One isolated browser per call

The server SHALL start a new browser context and driver for a WebSocket connection when that connection sends `start_call`, not when it opens, and SHALL close the context when the connection closes, when the call ends, or when the session fails. The one exception is a save whose button was already clicked: the context SHALL then close once that save has reported its outcome or the action timeout has passed. A connection that sends no `start_call` within 10 seconds SHALL be closed.

#### Scenario: Two calls at once

- **WHEN** two pages start a call at the same time
- **THEN** each gets its own browser context, and a form filled in one does not appear in the other's screen stream

#### Scenario: Connection that never starts a call

- **WHEN** a client opens the WebSocket and sends nothing
- **THEN** no browser is started, and the connection is closed after 10 seconds

#### Scenario: Page closed mid-call

- **WHEN** the WebSocket closes while an action other than a clicked save is running
- **THEN** the running action is aborted, no request to the Claude API stays open, and the browser context is closed, which the server log records with the session id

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

### Requirement: Limits on sessions and cost

The server SHALL cap concurrent calls, end a call after an idle period and after a maximum duration, cap the number of agent turns per call, and stop starting agent turns on the server's credential once the day's token budget is spent. When a limit ends a call, the agent SHALL say so and say whether the contact was saved, was not saved, or may be saved because EspoCRM did not confirm it. When a call ends for any reason after Save was clicked, the server SHALL let that save finish, up to the action timeout, before it closes the browser, and SHALL log its outcome.

#### Scenario: Capacity reached

- **WHEN** a page starts a call while the maximum number of calls is open
- **THEN** the page receives a `busy` message and no browser is started

#### Scenario: Idle call

- **WHEN** no user message arrives for the configured idle period
- **THEN** the agent says the call is ending, and the session is closed

#### Scenario: Turn cap reached with an unsaved form

- **WHEN** the call reaches its turn cap while the create form is filled and not saved
- **THEN** the agent says the call is ending and that the contact was not saved, and the session is closed

#### Scenario: Disconnect after the Save click

- **WHEN** the page disconnects after Save was clicked and before the stored record was read back
- **THEN** the server closes the browser only after the save reported its outcome or the action timeout passed, and the log holds that outcome without the contact's details

#### Scenario: Day's budget spent

- **WHEN** the tokens used since midnight UTC reach the configured budget
- **THEN** open calls on the server's credential end with a spoken message, calls on a visitor's key go on, new calls without a visitor's key get `budget_spent` with the configured video address, and no request is sent with the server's credential until the next day or until the server restarts, since the count is kept in memory
