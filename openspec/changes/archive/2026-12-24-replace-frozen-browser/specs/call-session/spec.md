## ADDED Requirements

### Requirement: A frozen browser does not keep a place

The server SHALL replace the browser that the calls share when it does not open or close a call's page, or start its screen stream, within 15 seconds. The time the CRM takes during a login SHALL NOT count. The server SHALL then start a new browser for the next call, close the old one, and have it killed when it does not close within 30 seconds. A call that waits for the old browser SHALL be over once that browser is gone, and its place free. Every other call on it SHALL then end as when its CRM page is lost. The log SHALL hold one `browser_frozen` line for it.

#### Scenario: The browser freezes during a call

- **WHEN** the browser stops answering, and the user ends the call
- **THEN** the next call opens in a new browser, and the place of the first call is free once the old browser is gone

#### Scenario: The page freezes while its stream starts

- **WHEN** the user leaves while the screen stream of the call is still starting, and it never starts
- **THEN** the call's page is closed and its place is free

#### Scenario: A call starts on a frozen browser

- **WHEN** the browser does not open the page for a new call
- **THEN** that call ends with the reason `crm_unreachable` once the old browser is gone, and the next call opens in a new browser

#### Scenario: The CRM is slow

- **WHEN** a login takes longer than 15 seconds because the CRM answers slowly, each step within its own limit
- **THEN** the call opens, and the browser and the other calls on it stay

#### Scenario: The browser answers in time

- **WHEN** a call ends and its page closes within 15 seconds
- **THEN** the next call uses the same browser, and other calls go on

## MODIFIED Requirements

### Requirement: One isolated browser per call

The server SHALL start a new browser context and driver for a WebSocket connection when that connection sends `start_call`, not when it opens, and SHALL close the context when the page closes the connection for another reason than an outage, when a cut connection is not taken up again in time ("A call outlives a cut connection"), when the call ends, or when the session fails. A connection that sends neither `start_call` nor `resume_call` within 10 seconds, or sends another message first, SHALL be closed. A call's place under the cap SHALL be freed only once its browser context is closed, also when the page leaves while the browser is still starting. The server SHALL ping the page and close a connection that misses a pong, and SHALL cut off a page that does not answer the server's close within 5 seconds. A failure of the call's agent or of its CRM page SHALL end that call and no other.

#### Scenario: Two calls at once

- **WHEN** two pages start a call at the same time
- **THEN** each gets its own browser context, and a form filled in one does not appear in the other's screen stream

#### Scenario: Connection that never starts a call

- **WHEN** a client opens the WebSocket and sends nothing
- **THEN** no browser is started, and the connection is closed after 10 seconds

#### Scenario: Another message before `start_call`

- **WHEN** a client's first message is neither `start_call` nor `resume_call`
- **THEN** the connection is closed with code 1008, and nothing is started, also when a `start_call` arrives before the close completes

#### Scenario: Second `start_call`

- **WHEN** a page sends `start_call` again on the same connection
- **THEN** the second one is ignored: the call keeps one browser and one agent

#### Scenario: Page closed mid-call

- **WHEN** the page closes the WebSocket for another reason than an outage, while the call is open and an action is running
- **THEN** the running action is aborted, no request to a model API stays open, the call's agent is closed, the screen stream is stopped, the browser context is closed and the call's place is free for another call, which the server log records with the session id

#### Scenario: Page leaves while the browser starts

- **WHEN** the page closes the WebSocket during the CRM login or while the screen stream starts
- **THEN** no agent is created, the browser context is closed once the login is over, or at once while the stream starts, and only then is the call's place free for another call

#### Scenario: End call while the browser starts

- **WHEN** the page sends `end_call` before the call is open
- **THEN** the page receives `call_ended` with the reason `user` at once, nothing more is started, and the browser context is closed

#### Scenario: Page that stops answering

- **WHEN** the page stops answering the server's pings while the TCP connection stays half open
- **THEN** the connection is closed after a missed pong, and the call is kept for a page that returns, and cleaned up when none does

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
