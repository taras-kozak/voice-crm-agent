## ADDED Requirements

### Requirement: Speech recognition and synthesis

The page SHALL speak the agent's sentences with the browser's speech synthesis in the order they arrive, preferring a voice that runs on the device. In a browser without speech synthesis the page SHALL show each sentence and report it as spoken.

#### Scenario: Two sentences

- **WHEN** the agent says two sentences one after the other
- **THEN** the second is spoken after the first has ended, both with a voice that runs on the device when the browser has one

#### Scenario: Browser without speech synthesis

- **WHEN** the page runs in a browser that has no speech synthesis
- **THEN** each sentence appears in the transcript, and the server receives `speech_done` with `complete: true` for it

### Requirement: Speech progress is reported

The page SHALL tell the server when each sentence ends: spoken to its end, or cut off with the part that was spoken. It SHALL take that part from the synthesis boundary events, and where the voice sends none, SHALL estimate it from the time spoken, cut back to a whole word, and mark it as approximate.

#### Scenario: Sentence spoken to its end

- **WHEN** a sentence finishes
- **THEN** the server receives `speech_done` with that sentence's id and `complete: true`

#### Scenario: Voice without boundary events

- **WHEN** a sentence is cut off after 2 seconds and the voice sent no boundary event
- **THEN** the server receives the estimated spoken part with `approximate: true`

### Requirement: Barge-in stops speech locally

When the user presses Interrupt or the Escape key, or sends a typed line, while the agent speaks, the page SHALL cancel the agent's speech at once, without waiting for the server, SHALL drop the sentences that wait to be spoken, and SHALL send an interrupt message with the part of the agent's text already spoken.

#### Scenario: Interrupt button

- **WHEN** the user presses Interrupt or the Escape key while the voice is at the fourth word of a sentence and another sentence waits
- **THEN** speech synthesis is cancelled, the server receives `speech_done` with `complete: false` for both sentences and `interrupt` with the first three words

#### Scenario: Typed line over the agent's speech

- **WHEN** the user sends a typed line while the agent speaks
- **THEN** speech is cancelled, and the server receives `interrupt` before that line's `user_text`

## MODIFIED Requirements

### Requirement: Transcript

The transcript SHALL show the user's lines, the agent's spoken sentences and short action lines ("Filled first name, last name, email"), SHALL mark an agent sentence that was cut off, and SHALL be announced to screen readers. The text of a user's or agent's line SHALL tell who spoke, also where colour and side are not seen. Every line MUST be inserted as text, never as markup. A new call SHALL start with an empty transcript and an empty text input.

#### Scenario: Cut-off sentence

- **WHEN** the user interrupts the agent mid-sentence
- **THEN** the transcript shows only the spoken part of that sentence, marked as interrupted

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

Every enabled control SHALL be a button or input with an accessible name, reachable with Tab in the order it appears. When the server listens (`call_open`), focus SHALL move to the text input; when the call ends, to Start call. The page SHALL stop speech when the call ends.

#### Scenario: Moving through the controls

- **WHEN** a call starts and the user presses Tab
- **THEN** focus starts in the text input and reaches Send, Interrupt and End call in that order, and Shift+Tab reaches the microphone

#### Scenario: Call ended from the keyboard

- **WHEN** the user presses End call
- **THEN** focus moves to Start call

#### Scenario: End call

- **WHEN** the user presses End call, or the server ends the call, while the agent speaks
- **THEN** speech is cancelled and the WebSocket closes
