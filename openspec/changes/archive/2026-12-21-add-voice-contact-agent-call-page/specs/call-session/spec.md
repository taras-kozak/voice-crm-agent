## MODIFIED Requirements

### Requirement: Live screen stream

The server SHALL stream the browser viewport to the page as JPEG frames over the call's WebSocket while the call is open and while the agent says goodbye, and SHALL stop the stream when the connection closes. It SHALL send no frame while more than 1 MB is still waiting in the connection.

#### Scenario: Frames follow actions

- **WHEN** the driver opens the create form
- **THEN** the page receives a frame showing the form within one second

#### Scenario: Slow client

- **WHEN** the client has not acknowledged the previous frame
- **THEN** the server drops new frames instead of queueing them

#### Scenario: Confirmations ahead of delivery

- **WHEN** the page confirms frames faster than the connection delivers them
- **THEN** the server holds the newest frame while more than 1 MB waits in the connection, and memory does not grow with the frames

#### Scenario: First frame confirmed while the call starts

- **WHEN** the page acknowledges the first frame before the call is open
- **THEN** the acknowledgement counts, and the next frame follows once the browser repaints

## ADDED Requirements

### Requirement: The page learns when the call listens

The server SHALL send `call_started` once a call passed the checks, and `call_open` once the CRM is open and the agent receives the page's messages. Text and interrupts sent before `call_open` are not routed.

#### Scenario: Call opens

- **WHEN** a page starts a call and the CRM opens
- **THEN** the page receives `call_started`, then `call_open`, and a `user_text` sent after `call_open` reaches the agent
