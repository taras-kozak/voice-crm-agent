## ADDED Requirements

### Requirement: The page returns to a call after an outage

During a call the page SHALL ask the server every 4 seconds whether it is there. It SHALL give the connection up when nothing arrived for two rounds after a question, when the browser reports that it is offline, or when the connection ends without a close message. It SHALL then try for 30 seconds to return to the same call.

While it tries, the status SHALL say that the connection is lost and the page is reconnecting, and what the user says or types SHALL be kept and sent after the return. Speech the server did not write down SHALL be sent in the browser's own words. After the return the status SHALL say that the call goes on. Speech recognition that failed because of the outage SHALL start again, unless the user turned the microphone off. When the call is gone, or the time is over, the page SHALL say that the connection was lost, and Start call SHALL work again. End call SHALL work at any time.

#### Scenario: Wi-Fi off for 15 seconds

- **WHEN** the network goes away for 15 seconds during a call
- **THEN** the page says that it is reconnecting, and goes on with the same call and transcript after that

#### Scenario: Server silent, network up

- **WHEN** nothing arrives from the server although the browser reports a network
- **THEN** the page notices within 12 seconds and connects again

#### Scenario: Text typed during the outage

- **WHEN** the user sends a line while the page is reconnecting
- **THEN** the line is in the transcript at once, and reaches the agent after the return

#### Scenario: Outage longer than the wait

- **WHEN** the network stays away for longer than 30 seconds
- **THEN** the page says that the connection was lost, and offers Start call again; the server refuses a new call from the same address until it has closed the old one
