## MODIFIED Requirements

### Requirement: The call starts on the user's action

The page SHALL open the call only when the user presses Start call, and SHALL show next to that button a notice that the CRM demo is public, that speech recognition sends audio to the browser vendor and, when the agent runs on Gemini, to Google, that what is said goes to the model, and that only invented contact details belong in the call.

#### Scenario: Page opened

- **WHEN** the page loads
- **THEN** no WebSocket is open, the microphone is not requested, and the notice is visible

#### Scenario: Server does not answer

- **WHEN** the connection closes before the server answers `start_call`
- **THEN** the page says the call could not start, and Start call works again

#### Scenario: Call fails after it started

- **WHEN** the server sends `error` after `call_started`
- **THEN** the call ends and the server's reason stays on screen

#### Scenario: New call right after one ended

- **WHEN** the user ends a call and starts the next one at once, and the server has a free place
- **THEN** the new call opens and stays open

#### Scenario: Ended call still holds the last place

- **WHEN** the user ends a call and starts the next one before the server closed the ended call's browser, and no other place is free
- **THEN** the server answers `busy`, and the page says that a place is free again a few seconds after a call ended

#### Scenario: Enter held down

- **WHEN** the user starts or ends a call with the Enter key and keeps it down
- **THEN** the key's repeats neither end that call nor start another

#### Scenario: Status while the CRM opens

- **WHEN** a frame arrives before the server listens
- **THEN** the page shows the frame, and the status says that the call is open only once `call_open` arrives
