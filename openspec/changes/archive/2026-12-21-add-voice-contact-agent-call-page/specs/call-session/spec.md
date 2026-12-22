## MODIFIED Requirements

### Requirement: Live screen stream

The server SHALL stream the browser viewport to the page as JPEG frames over the call's WebSocket while the call is open and while the agent says goodbye, and SHALL stop the stream when the connection closes. It SHALL send no frame while more than 1 MB is still waiting in the connection, and SHALL send the newest one once the connection has drained, without waiting for another repaint. It MUST NOT send a frame older than one it already sent.

#### Scenario: Frames follow actions

- **WHEN** the driver opens the create form
- **THEN** the page receives a frame showing the form within one second

#### Scenario: Slow client

- **WHEN** the client has not acknowledged the previous frame
- **THEN** the server keeps only the newest frame, drops those in between, and sends the kept one once the client acknowledges

#### Scenario: Confirmations ahead of delivery

- **WHEN** the page confirms frames faster than the connection delivers them
- **THEN** the server holds the newest frame while more than 1 MB waits in the connection, and memory does not grow with the frames

#### Scenario: Last repaint during a slow spell

- **WHEN** the CRM page stops repainting while more than 1 MB waits in the connection
- **THEN** the page receives the last frame once the connection has drained, and no older frame after it

#### Scenario: First frame confirmed while the call starts

- **WHEN** the page acknowledges the first frame before the call is open
- **THEN** the acknowledgement counts, and the next frame follows once the browser repaints

## ADDED Requirements

### Requirement: The page learns when the call listens

The server SHALL send `call_started` once a call passed the checks, and `call_open` once the CRM is open and the agent receives the page's messages. When an open call starts to end, the server SHALL send `call_ending` before the agent's goodbye. Text and interrupts sent before `call_open` or after `call_ending` are not routed.

#### Scenario: Call opens

- **WHEN** a page starts a call and the CRM opens
- **THEN** the page receives `call_started`, then `call_open`, and a `user_text` sent after `call_open` reaches the agent

#### Scenario: Call ends with a goodbye

- **WHEN** an open call ends and the agent says a goodbye
- **THEN** the page receives `call_ending`, then the goodbye, then `call_ended`
