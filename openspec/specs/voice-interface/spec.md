# voice-interface Specification

## Purpose

The page a person opens to talk to the agent: the CRM view, the transcript and the controls, how a call starts, how the access code and a visitor's own Claude key are handled, and typed text as the user's words.

## Requirements

### Requirement: Call page layout

The page SHALL show the live CRM view, the transcript and the call controls at the same time: the CRM view on the left, the transcript on the right, and the controls (microphone, text input, Interrupt, End call) at the bottom.

#### Scenario: Call in progress

- **WHEN** a call is open in a 1440 px wide window
- **THEN** the CRM frame, the transcript and the four controls are visible without scrolling

### Requirement: The call starts on the user's action

The page SHALL open the call only when the user presses Start call, and SHALL show next to that button a notice that the CRM demo is public, that speech recognition sends audio to the browser vendor, and that only invented contact details belong in the call.

#### Scenario: Page opened

- **WHEN** the page loads
- **THEN** no WebSocket is open, the microphone is not requested, and the notice is visible

### Requirement: The access code comes from the link

The page SHALL read the access code from the address fragment (`#code=<code>`), remove it from the address bar, keep it in memory only, and send it in `start_call`. It SHALL tell the user in plain words when the server refuses the call or the day's budget is spent.

#### Scenario: Reviewer opens the link

- **WHEN** the page loads from `https://<host>/#code=abc…` and the user presses Start call
- **THEN** `start_call` carries the code, the address bar no longer shows it, and it is not written to storage

#### Scenario: Link without the code

- **WHEN** the server answers `denied`
- **THEN** the page says the link is incomplete and that the full link is in the application, and offers no code field

#### Scenario: Budget spent

- **WHEN** the server answers `budget_spent`
- **THEN** the page says today's demo budget is used up, shows a link to the recorded video, and shows the field for the visitor's own key

### Requirement: Field for the visitor's own Claude key

The page SHALL offer a field for the visitor's own Claude API key: shown when the server answers `key_required` or `budget_spent`, and reachable from a link next to Start call otherwise. The field MUST be a password input, the key MUST NOT be written to any browser storage, and the page SHALL clear it when the call ends. Next to the field the page SHALL say that the key is sent to this server over HTTPS, used for this call only and not stored, and SHALL advise a key made for this trial with a spend limit, revoked afterwards.

#### Scenario: Server without a credential

- **WHEN** the server answers `key_required`
- **THEN** the page shows the key field with its notice, and Start call sends the key in `start_call`

#### Scenario: Key not accepted

- **WHEN** the server answers `key_rejected`
- **THEN** the page says the key was not accepted by the Claude API and keeps the field open, without showing the key

#### Scenario: Call ended

- **WHEN** a call that used the visitor's key ends
- **THEN** the field is empty, and local storage and session storage hold nothing from it

### Requirement: Transcript

The transcript SHALL show the user's lines, the agent's sentences and short action lines ("Filled first name, last name, email"), and SHALL be announced to screen readers. Every line MUST be inserted as text, never as markup.

#### Scenario: Screen reader

- **WHEN** a new transcript line appears
- **THEN** it is inside an `aria-live="polite"` region

#### Scenario: Markup in CRM text

- **WHEN** an action line names an account called `<img src=x onerror=alert(1)>`
- **THEN** the transcript shows those characters as text, and no element is created from them

### Requirement: Keyboard-operable controls

Every control SHALL be a button or input with an accessible name, reachable with Tab in the order it appears.

#### Scenario: Moving through the controls

- **WHEN** the user presses Tab during a call
- **THEN** focus reaches the text input, Send, Interrupt and End call in that order

### Requirement: Typed text counts as the user's words

The page SHALL offer a text input during a call and SHALL send each submitted line to the server as `user_text`, showing it in the transcript as the user's line. The Interrupt button and the Escape key SHALL send an interrupt message.

#### Scenario: Typed line

- **WHEN** the user types "Create a contact called Anna Kovalenko" and presses Enter
- **THEN** the server receives it as one `user_text` message, the transcript shows it as the user's line, and the input is empty again

#### Scenario: Interrupt by key or button

- **WHEN** the user presses Interrupt or the Escape key during a call
- **THEN** the server receives an `interrupt` message
