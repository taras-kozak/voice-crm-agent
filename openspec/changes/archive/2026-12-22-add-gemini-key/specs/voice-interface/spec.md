## RENAMED Requirements

- FROM: `### Requirement: Field for the visitor's own Claude key`
- TO: `### Requirement: Field for the visitor's own key`

## MODIFIED Requirements

### Requirement: Field for the visitor's own key

The page SHALL offer a choice between Claude and Gemini and a field for the visitor's own API key: shown when the server answers `key_required` or `budget_spent`, and reachable from a link next to Start call otherwise. The field MUST be a password input, the key MUST NOT be written to any browser storage, and the page SHALL clear it, with what it said about the key, when the call starts or the field is closed; a refused call leaves it in the field, so the visitor can try again. A key that cannot be right (fewer than 20 or more than 300 characters, or a space or a character outside printable ASCII) MUST NOT be sent: the page SHALL say so at once and keep the field open. The same holds for a key that shows by its first characters that it belongs to the provider that is not chosen. For the chosen provider the page SHALL link to where a key is made; for Gemini it SHALL also say that Google may read what is sent on the free tier, and that a paid key is needed in the EEA, Switzerland and the UK. Next to the field the page SHALL say that the key is sent to this server over HTTPS, used for this call only and not stored, and SHALL advise a key made for this trial with a spend limit, revoked afterwards.

#### Scenario: Server without a credential

- **WHEN** the server answers `key_required`
- **THEN** the page shows the key field with its notice, and Start call sends the key and the chosen provider in `start_call`

#### Scenario: Key not accepted

- **WHEN** the server answers `key_rejected`
- **THEN** the page says the key was not accepted, names the account and the choice of the model as things to check and that a new key can take a minute to work, and keeps the field open, without showing the key

#### Scenario: Key that cannot be right

- **WHEN** the user enters `sk-short` in the field and presses Start call
- **THEN** the page says at once that this is not an API key, keeps the field open and marked as invalid, and opens no connection

#### Scenario: Key of the other provider

- **WHEN** the user enters a key that starts with `sk-ant-` while Gemini is chosen, or one that starts with `AIza` or `AQ.` while Claude is
- **THEN** the page says whose key it is, marks the field as invalid, and opens no connection

#### Scenario: Call on the visitor's key

- **WHEN** a call that uses the visitor's key starts, and when it ends
- **THEN** the field is empty, and local storage and session storage hold nothing from it
