## ADDED Requirements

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
- **THEN** the running action is aborted and the browser context is closed, which the server log records with the session id

### Requirement: Live screen stream

The server SHALL stream the browser viewport to the page as JPEG frames over the call's WebSocket while the call is open, and SHALL stop the stream when the call ends.

#### Scenario: Frames follow actions

- **WHEN** the driver opens the create form
- **THEN** the page receives a frame showing the form within one second

#### Scenario: Slow client

- **WHEN** the client has not acknowledged the previous frame
- **THEN** the server drops new frames instead of queueing them

### Requirement: Validated messages

The server SHALL parse every message from the page with a schema and SHALL ignore a message that does not match, logging its type. It MUST refuse a WebSocket frame larger than 16 KB and a `user_text` longer than 1000 characters.

#### Scenario: Malformed message

- **WHEN** the page sends `{"type":"user_text"}` without text
- **THEN** the message is ignored, the call stays open, and nothing reaches the agent

#### Scenario: Oversized message

- **WHEN** a client sends a 1 MB frame
- **THEN** the connection is closed, and nothing reaches the agent

### Requirement: Connections come from the page

The server MUST accept a WebSocket upgrade only when its `Origin` header is in the configured list of allowed origins, which defaults to the server's own origin.

#### Scenario: Another site opens the socket

- **WHEN** a page on another origin opens a WebSocket to the server
- **THEN** the upgrade is refused with status 403, and no session is created

### Requirement: Configuration from the environment

The server SHALL read the Claude credentials, model, effort, EspoCRM URL, host, port, allowed origins, access code, video address and limits from environment variables, with the defaults documented in `.env.example`. When no Claude credential is available it SHALL still start, SHALL say so in its log, and SHALL require a visitor's key for every call.

#### Scenario: Missing credential

- **WHEN** the server starts without `ANTHROPIC_API_KEY` and without a stored `ant auth login` profile
- **THEN** it starts, logs that every call needs a visitor's key and names both ways to provide a server credential, and answers `key_required` to a `start_call` that carries no key

### Requirement: Local by default

The server SHALL listen on `127.0.0.1` unless the `HOST` variable names another address, so a plain local run is not reachable from the network. It MUST refuse to start on any other address when no access code of at least 20 characters is configured.

#### Scenario: Default start

- **WHEN** the server starts without `HOST`
- **THEN** it answers on `http://127.0.0.1:<port>` and refuses connections to the machine's network address

#### Scenario: Network address without a code

- **WHEN** the server starts with `HOST=0.0.0.0` and no `ACCESS_CODE`
- **THEN** it exits with a message that says a code is required to listen on the network

### Requirement: Calls need the access code

When an access code is configured, the server MUST start a call only for a `start_call` that carries that code, compared in constant time, and SHALL answer any other `start_call` with `denied` and close the connection. The code MUST NOT appear in the server log.

#### Scenario: Link with the code

- **WHEN** a page sends `start_call` with the configured code
- **THEN** the browser starts and the call opens

#### Scenario: No code or a wrong one

- **WHEN** a page sends `start_call` without a code, or with another value
- **THEN** the page receives `denied`, no browser is started, no request reaches the Claude API, and the log records the refusal without the value

#### Scenario: Local run without a code

- **WHEN** no access code is configured and the server listens on `127.0.0.1`
- **THEN** `start_call` opens a call without a code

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

### Requirement: Static files stay inside the public folder

The server MUST serve only files inside `public/`, MUST answer any path that resolves outside it with 404, and SHALL send `X-Content-Type-Options: nosniff` and a Content Security Policy that allows scripts and styles only from its own origin.

#### Scenario: Path that climbs out

- **WHEN** a client requests `/../.env` or `/%2e%2e/package.json`
- **THEN** the answer is 404, and no file outside `public/` is read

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
