# voice-interface Specification

## Purpose

The page a person opens to talk to the agent: the CRM view, the transcript and the controls, how a call starts, how the access code and a visitor's own Claude key are handled, and typed text as the user's words.

## Requirements

### Requirement: Call page layout

The page SHALL show the live CRM view, the transcript and the call controls at the same time: the CRM view on the left, the transcript on the right, and the controls (microphone, text input, Interrupt, End call) at the bottom.

#### Scenario: Call in progress

- **WHEN** a call is open in a 1440 px wide window
- **THEN** the CRM frame, the transcript and the four controls are visible without scrolling

#### Scenario: Narrow window

- **WHEN** the page is 390 × 844 px and the start panel is taller than the CRM view
- **THEN** the panel's heading is not cut off, and the rest of the panel scrolls into view

### Requirement: Live CRM view

The page SHALL show each screen frame the server sends and SHALL confirm it with `frame_ack` once it is on screen or could not be decoded, so that the server sends the next one. It SHALL release each frame's memory once the next frame is on screen or the call ends.

#### Scenario: The CRM changes

- **WHEN** the server sends a frame, and the CRM repaints after the page confirmed it
- **THEN** the page shows the newer frame

#### Scenario: Frames released

- **WHEN** a call that showed frames ends
- **THEN** every frame's object URL is revoked

### Requirement: The call starts on the user's action

The page SHALL open the call only when the user presses Start call, and SHALL show next to that button a notice that the CRM demo is public, that speech recognition sends audio to the browser vendor, and that only invented contact details belong in the call.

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

### Requirement: The access code comes from the link

The page SHALL read the access code from the address fragment (`#code=<code>`), remove it from the address bar, keep it in memory only, and send it in `start_call`; a code longer than 200 characters is not sent, and a `+` in the code stays a `+`. It SHALL read the code also when a link with a code is opened in the tab that already shows the page. The page MUST NOT start a call, with or without a code or a key, from a page that is not a secure context (plain HTTP on a host other than loopback), and SHALL say why. It SHALL tell the user in plain words when the server refuses the call or the day's budget is spent.

#### Scenario: Reviewer opens the link

- **WHEN** the page loads from `https://<host>/#code=abc…` and the user presses Start call
- **THEN** `start_call` carries the code, the address bar no longer shows it, and it is not written to storage

#### Scenario: Full link pasted into the open page

- **WHEN** the page was opened without the code, and the user opens the full link in the same tab and presses Start call
- **THEN** the message about the incomplete link goes away, `start_call` carries the code, and the address bar no longer shows it

#### Scenario: Plain HTTP

- **WHEN** the page is opened over plain HTTP from a host other than loopback, and the user presses Start call
- **THEN** the page says it does not send the code or a key without HTTPS, and opens no connection

#### Scenario: Link without the code

- **WHEN** the server answers `denied`
- **THEN** the page says the link is incomplete and that the full link is in the application, and offers no code field

#### Scenario: Budget spent

- **WHEN** the server answers `budget_spent`
- **THEN** the page says today's demo budget is used up, shows the field for the visitor's own key, and, when the server sent a web address for the recorded video, shows a link to it

#### Scenario: No recorded video

- **WHEN** the server answers `budget_spent` without a video address
- **THEN** the page shows no video link, and its message does not speak of a video

#### Scenario: Video address that is not a web address

- **WHEN** the server's video address is `javascript:alert(1)`
- **THEN** the page shows no video link and does not speak of a video, because only an `http` or `https` address becomes one

### Requirement: Field for the visitor's own Claude key

The page SHALL offer a field for the visitor's own Claude API key: shown when the server answers `key_required` or `budget_spent`, and reachable from a link next to Start call otherwise. The field MUST be a password input, the key MUST NOT be written to any browser storage, and the page SHALL clear it when the call starts or the field is closed; a refused call leaves it in the field, so the visitor can try again. A key that cannot be a Claude key (fewer than 20 or more than 300 characters, or a space or a character outside printable ASCII) MUST NOT be sent: the page SHALL say so at once and keep the field open. Next to the field the page SHALL say that the key is sent to this server over HTTPS, used for this call only and not stored, and SHALL advise a key made for this trial with a spend limit, revoked afterwards.

#### Scenario: Server without a credential

- **WHEN** the server answers `key_required`
- **THEN** the page shows the key field with its notice, and Start call sends the key in `start_call`

#### Scenario: Key not accepted

- **WHEN** the server answers `key_rejected`
- **THEN** the page says the key was not accepted by the Claude API and keeps the field open, without showing the key

#### Scenario: Key that cannot be right

- **WHEN** the user enters `sk-short` in the field and presses Start call
- **THEN** the page says at once that this is not a Claude API key, keeps the field open and marked as invalid, and opens no connection

#### Scenario: Call on the visitor's key

- **WHEN** a call that uses the visitor's key starts, and when it ends
- **THEN** the field is empty, and local storage and session storage hold nothing from it

### Requirement: Transcript

The transcript SHALL show the user's lines, the agent's sentences and short action lines ("Filled first name, last name, email"), and SHALL be announced to screen readers. The text of a user's or agent's line SHALL tell who spoke, also where colour and side are not seen. Every line MUST be inserted as text, never as markup. A new call SHALL start with an empty transcript and an empty text input.

#### Scenario: Screen reader

- **WHEN** a new transcript line appears
- **THEN** it is inside an `aria-live="polite"` region, and its text names the speaker when the user or the agent spoke

#### Scenario: Markup in CRM text

- **WHEN** an action line names an account called `<img src=x onerror=alert(1)>`
- **THEN** the transcript shows those characters as text, and no element is created from them

#### Scenario: Second call

- **WHEN** the user starts a call after an earlier one ended
- **THEN** the transcript holds only the new call's lines, and a line left half typed in the earlier call is gone

### Requirement: Keyboard-operable controls

Every enabled control SHALL be a button or input with an accessible name, reachable with Tab in the order it appears. When a call starts, focus SHALL move to the call's status; when the server listens (`call_open`), to the text input; when the user ends the call, to Start call; when the server ends it, to the call's status, where the keys of a line still being typed press nothing.

#### Scenario: Moving through the controls

- **WHEN** a call starts and the user presses Tab
- **THEN** focus starts in the text input and reaches Send, Interrupt and End call in that order

#### Scenario: Server ends the call while the user types

- **WHEN** the server ends the call and the user goes on typing, spaces and Enter included
- **THEN** the goodbye is not cut off, and no new call starts

#### Scenario: Call ended from the keyboard

- **WHEN** the user presses End call
- **THEN** focus moves to Start call

### Requirement: Typed text counts as the user's words

The page SHALL offer a text input during a call, enabled with Send and Interrupt from the server's `call_open` until its `call_ending`, and SHALL send each submitted line to the server as `user_text`, showing it in the transcript as the user's line. The Interrupt button and the Escape key SHALL send an interrupt message; the repeats of a held Escape key, and Escape during text composition, send none.

#### Scenario: CRM still opening

- **WHEN** the server sent `call_started` and not yet `call_open`
- **THEN** the text input, Send and Interrupt are disabled, End call already ends the call, and focus is on the call's status, so a space or Enter from the keyboard does not end it

#### Scenario: Call ending

- **WHEN** the server sent `call_ending` and the agent still says goodbye
- **THEN** the text input, Send and Interrupt are disabled, End call still works, and focus that was on a disabled control is on the call's status

#### Scenario: Typed line

- **WHEN** the user types "Create a contact called Anna Kovalenko" and presses Enter
- **THEN** the server receives it as one `user_text` message, the transcript shows it as the user's line, and the input is empty again

#### Scenario: Interrupt by key or button

- **WHEN** the user presses Interrupt or the Escape key during a call
- **THEN** the server receives an `interrupt` message
