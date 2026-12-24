## ADDED Requirements

### Requirement: One address cannot take every place

The server SHALL open one call at a time for each address, and SHALL start none for an address whose calls took 30 minutes or more within the last hour, a call shorter than 10 seconds counting for 10. These limits SHALL hold on a visitor's key too. It SHALL tell the page which of the two stopped the call: `address_open` or `address_time`. It SHALL refuse a WebSocket from an address that already holds ten. The address SHALL be the peer's own or, when the peer is on a private or loopback address, the last one in its `X-Forwarded-For`; IPv6 addresses with the same first 64 bits SHALL count as one. A caller whose address is not known, or is private, SHALL have none of these limits. The log SHALL say whether the address was known and MUST NOT hold the address.

#### Scenario: Second call from the same address

- **WHEN** a page starts a call while another one from its address is open and a place is free
- **THEN** it receives `address_open`, no browser is started, and the place stays free for another address

#### Scenario: Call after the first one ended

- **WHEN** the first call has ended and closed its browser
- **THEN** the same address can start the next one

#### Scenario: Half an hour used

- **WHEN** the calls of one address took 30 minutes within the last hour, and it starts another one
- **THEN** the page receives `address_time`, and the address can call again once enough of that time is more than an hour ago

#### Scenario: Header sent by the visitor

- **WHEN** a client sends its own `X-Forwarded-For` through the proxy, or connects to the server directly from a public address with such a header
- **THEN** the limits count by the address the proxy saw, or by the peer's own

#### Scenario: Visitors that cannot be told apart

- **WHEN** the server knows only a private address for its callers
- **THEN** no call is refused for its address, and the log says that the address was not known
