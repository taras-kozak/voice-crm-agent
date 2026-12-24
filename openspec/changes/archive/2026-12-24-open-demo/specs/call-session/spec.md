## MODIFIED Requirements

### Requirement: Local by default

The server SHALL listen on `127.0.0.1` unless the `HOST` variable names another address, so a plain local run is not reachable from the network. On another address it SHALL start with or without an access code; without one, everyone who opens the page from an allowed origin can start a call, within the limits on sessions and cost.

#### Scenario: Default start

- **WHEN** the server starts without `HOST`
- **THEN** it answers on `http://127.0.0.1:<port>` and refuses connections to the machine's network address

#### Scenario: Network address without a code

- **WHEN** the server starts with `HOST=0.0.0.0` and no `ACCESS_CODE`
- **THEN** it starts, and a `start_call` without a code is not answered with `denied`

### Requirement: Calls need the access code

The access code is optional, and the deploy of the hosted demo SHALL NOT set one: its address is open to everyone. When an access code is configured, the server MUST start a call only for a `start_call` that carries that code, compared in constant time, and SHALL answer any other `start_call` with `denied` and close the connection. The code MUST NOT appear in the server log.

#### Scenario: Link with the code

- **WHEN** a page sends `start_call` with the configured code
- **THEN** the browser starts and the call opens

#### Scenario: No code or a wrong one

- **WHEN** a page sends `start_call` without a code, or with another value
- **THEN** the page receives `denied`, no browser is started, no request reaches a model API, and the log records the refusal without the value

#### Scenario: Server without a code

- **WHEN** no access code is configured
- **THEN** `start_call` opens a call without a code
