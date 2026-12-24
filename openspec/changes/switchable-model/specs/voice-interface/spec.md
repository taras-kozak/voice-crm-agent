## MODIFIED Requirements

### Requirement: The call starts on the user's action

The page SHALL open the call only when the user presses Start call, and SHALL show next to that button a notice that the CRM demo is public, that speech recognition sends audio to the browser vendor and, unless `TRANSCRIBE_MODEL` is `off`, to the company that writes speech down, that what is said goes to the company whose model answers, each by its name, and that only invented contact details belong in the call.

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

### Requirement: Field for the visitor's own key

The page SHALL offer a field for the visitor's own API key of the company in use, and SHALL name that company: shown when the server answers `key_required` or `budget_spent`, and reachable from a link next to Start call otherwise. The field MUST be a password input, the key MUST NOT be written to any browser storage, and the page SHALL clear it, with what it said about the key, when the call starts or the field is closed; a refused call leaves it in the field, so the visitor can try again. A key that cannot be right (fewer than 20 or more than 300 characters, or a space or a character outside printable ASCII) MUST NOT be sent: the page SHALL say so at once and keep the field open. The page SHALL link to where a key of that company is made. For Google it SHALL say that Google may read what is sent on the free tier and that a paid key is needed in the EEA, Switzerland and the UK. It SHALL say which company gets recordings of what the visitor says, when one does. Next to the field the page SHALL say that the key is sent to this server over HTTPS, used for this call only and not stored, and SHALL advise a key made for this trial with a spend limit, revoked afterwards.

#### Scenario: Server without a credential

- **WHEN** the server answers `key_required`
- **THEN** the page shows the key field with its notice, and Start call sends the key in `start_call`

#### Scenario: Key not accepted

- **WHEN** the server answers `key_rejected`
- **THEN** the page says the key was not accepted, names the account as a thing to check and that a new key can take a minute to work, and keeps the field open, without showing the key

#### Scenario: Key that cannot be right

- **WHEN** the user enters `AIza-short` in the field and presses Start call
- **THEN** the page says at once that this is not an API key, keeps the field open and marked as invalid, and opens no connection

#### Scenario: Call on the visitor's key

- **WHEN** a call that uses the visitor's key starts, and when it ends
- **THEN** the field is empty, and local storage and session storage hold nothing from it

#### Scenario: Another company in use

- **WHEN** the server runs on a model of OpenAI's and the page is opened
- **THEN** the notice and the key field name OpenAI, the link leads to OpenAI's page for keys, and Google is named only as the company that writes speech down, or not at all when `TRANSCRIBE_MODEL` is `off`
