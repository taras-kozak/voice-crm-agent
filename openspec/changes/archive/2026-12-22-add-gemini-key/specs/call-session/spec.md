## RENAMED Requirements

- FROM: `### Requirement: A visitor may bring their own Claude key`
- TO: `### Requirement: A visitor may bring their own key for Claude or Gemini`

## MODIFIED Requirements

### Requirement: Configuration from the environment

The server SHALL read the Claude credentials, model and effort, the Gemini model, the EspoCRM URL, host, port, allowed origins, access code, video address and limits from environment variables, with the defaults documented in `.env.example`. When no Claude credential is available it SHALL still start, SHALL say so in its log, and SHALL require a visitor's key for every call. When the Claude API cannot be reached to check the server's credential, the server SHALL check it again on the next call that carries no key. It SHALL refuse to start with an access code shorter than 20 or longer than 200 characters, the most a `start_call` may carry.

#### Scenario: Missing credential

- **WHEN** the server starts without `ANTHROPIC_API_KEY` and without a stored `ant auth login` profile
- **THEN** it starts, logs that every call needs a visitor's key and names both ways to provide a server credential, and answers `key_required` to a `start_call` that carries no key

#### Scenario: Claude API unreachable at start

- **WHEN** the server starts while the Claude API cannot be reached, and the API answers again later
- **THEN** the next call without a key checks the server's credential again and opens on it

### Requirement: A visitor may bring their own key for Claude or Gemini

The server SHALL accept in `start_call` an optional API key and the provider it is for, `claude` or `gemini` (Claude when none is named), and SHALL use that key, and no other credential, for that call's requests. It MUST keep the key in memory for that call only, MUST NOT write it to a log, a file or the transcript, MUST NOT send it back to the page or to the other provider (a key that shows by its first characters that it is the other provider's is answered `key_rejected` without a check), and SHALL check it at its own provider with a request that costs nothing before it starts the browser. Usage on a visitor's key SHALL NOT count against the daily token budget. The access code, when configured, is required for such a call too.

#### Scenario: Call on the visitor's key

- **WHEN** `start_call` carries a valid key and the right access code
- **THEN** the call opens, every model request of that call goes to the key's provider with that key, and the daily budget's count does not change

#### Scenario: Key for Gemini

- **WHEN** `start_call` carries a key with the provider `gemini`
- **THEN** only the Gemini API is asked about the key, and the call's agent runs on the Gemini model

#### Scenario: Key the API refuses

- **WHEN** `start_call` carries a key that the check request refuses
- **THEN** the page receives `key_rejected`, no browser is started, and the key is in no log line

#### Scenario: Key after the call

- **WHEN** a call on a visitor's key ends
- **THEN** the server holds no copy of the key, and the next call from the same page needs it again

#### Scenario: API error that quotes the request

- **WHEN** the model API answers a request made with a visitor's key with an error
- **THEN** the page receives a short message that says what the visitor can do and quotes nothing of the error, and the server log holds the error's type and status without the request's headers

#### Scenario: Page leaves during the check

- **WHEN** the connection closes while the key is being checked
- **THEN** the check request is cancelled, and no browser is started for it

### Requirement: No secrets reach the client

The server MUST NOT send the Claude credential, a visitor's key, raw API errors or server stack traces to the page.

#### Scenario: API error

- **WHEN** the model API returns an error
- **THEN** the page receives a short message that the agent cannot answer, and the details are only in the server log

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
- **THEN** the running action is aborted, no request to a model API stays open, the call's agent is closed, the screen stream is stopped, the browser context is closed and the call's place is free for another call, which the server log records with the session id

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

#### Scenario: Server stops during a call

- **WHEN** the server stops while a call is open or its browser is still starting
- **THEN** it waits until that call's browser context is closed

#### Scenario: Page that never answers the close

- **WHEN** the server closes a call's connection and the page does not answer within 5 seconds
- **THEN** the connection is cut off, and the browser context is closed

#### Scenario: Agent failure

- **WHEN** the call's agent throws while it handles a message
- **THEN** that call ends with the reason `error`, and the server keeps taking calls

### Requirement: Calls need the access code

When an access code is configured, the server MUST start a call only for a `start_call` that carries that code, compared in constant time, and SHALL answer any other `start_call` with `denied` and close the connection. The code MUST NOT appear in the server log.

#### Scenario: Link with the code

- **WHEN** a page sends `start_call` with the configured code
- **THEN** the browser starts and the call opens

#### Scenario: No code or a wrong one

- **WHEN** a page sends `start_call` without a code, or with another value
- **THEN** the page receives `denied`, no browser is started, no request reaches a model API, and the log records the refusal without the value

#### Scenario: Local run without a code

- **WHEN** no access code is configured and the server listens on `127.0.0.1`
- **THEN** `start_call` opens a call without a code
