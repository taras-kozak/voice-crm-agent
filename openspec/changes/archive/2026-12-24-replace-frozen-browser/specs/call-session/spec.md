## ADDED Requirements

### Requirement: A frozen browser does not keep a place

The server SHALL give up the browser that the calls share when it does not close a call's page or start its screen stream within 15 seconds, or does not finish a login within the limits of its steps and 15 seconds more. It SHALL then start a new browser for the next call, close the old one, and have it killed when it does not close within 30 seconds. The place of every call on the old browser SHALL be free once that browser is gone. The log SHALL hold one `browser_frozen` line for it.

#### Scenario: The browser freezes during a call

- **WHEN** the browser stops answering, and the user ends the call
- **THEN** the next call opens in a new browser, and the place of the first call is free once the old browser is gone

#### Scenario: The page freezes while its stream starts

- **WHEN** the user leaves while the screen stream of the call is still starting, and it never starts
- **THEN** the call's page is closed and its place is free

#### Scenario: The browser answers in time

- **WHEN** a call ends and its page closes within 15 seconds
- **THEN** the next call uses the same browser, and other calls go on
