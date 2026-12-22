The built part of this capability is archived as `2026-12-21-add-voice-contact-agent-call-page` and lives in `openspec/specs/voice-interface/spec.md`. What follows is still open: speech in and out, and what depends on it.

## ADDED Requirements

### Requirement: Speech recognition and synthesis

The page SHALL turn the user's speech into text with the browser's speech recognition and send each final result to the server, SHALL restart recognition when the browser ends it during a call, and SHALL speak the agent's sentences with the browser's speech synthesis in the order they arrive, preferring a voice that runs on the device.

#### Scenario: User speaks

- **WHEN** the user says "Create a contact called Anna Kovalenko"
- **THEN** the transcript shows that text as the user's line, and the server receives it as one `user_text` message

#### Scenario: Recognition ends by itself

- **WHEN** the browser ends recognition after a silence while the call is open
- **THEN** the page starts it again, and the microphone control keeps showing it as on

#### Scenario: Browser without speech recognition

- **WHEN** the page runs in a browser that has no speech recognition
- **THEN** the microphone control is disabled with a visible reason, and the text input works

### Requirement: Speech progress is reported

The page SHALL tell the server when each sentence ends: spoken to its end, or cut off with the part that was spoken. It SHALL take that part from the synthesis boundary events, and where the voice sends none, SHALL estimate it from the time spoken, cut back to a whole word, and mark it as approximate.

#### Scenario: Sentence spoken to its end

- **WHEN** a sentence finishes
- **THEN** the server receives `speech_done` with that sentence's id and `complete: true`

#### Scenario: Voice without boundary events

- **WHEN** a sentence is cut off after 2 seconds and the voice sent no boundary event
- **THEN** the server receives the estimated spoken part with `approximate: true`

### Requirement: Barge-in stops speech locally

When the user starts speaking while the agent speaks, the page SHALL cancel the agent's speech at once, without waiting for the server, and SHALL send an interrupt message with the part of the agent's text already spoken. While the user keeps speaking, the page SHALL report recognition activity so the server knows words are coming.

#### Scenario: User talks over the agent

- **WHEN** the agent is speaking and an interim recognition result passes the echo guard
- **THEN** speech synthesis is cancelled, the queue of sentences is cleared, and the server receives `interrupt` with the spoken prefix

#### Scenario: Interrupt button

- **WHEN** the user presses Interrupt or the Escape key
- **THEN** the same happens as for a spoken interruption

#### Scenario: User speaks while the agent is silent

- **WHEN** the agent is not speaking and an action is running, and the user says "Wait, it's Hanna"
- **THEN** the server receives that final result as `user_text` without delay

### Requirement: Echo guard

While the agent speaks, the page SHALL ignore recognition results, interim and final, whose words are mostly in the sentence being spoken, so the agent's own voice from the speakers does not count as the user. For one second after a sentence ends, it SHALL ignore only results whose words are mostly in that sentence and that also hold most of the sentence's words, so a short answer to the sentence still reaches the server.

#### Scenario: Agent heard through the speakers

- **WHEN** the recognizer returns "I'm entering Anna's name" while the agent is speaking that sentence
- **THEN** no interrupt is sent and nothing is added to the transcript

#### Scenario: Echo that arrives late

- **WHEN** the agent finished saying "Shall I create this contact?" and half a second later the recognizer returns the final result "shall I create this contact"
- **THEN** no `user_text` is sent

#### Scenario: Short answer right after a question

- **WHEN** the agent finished saying "Shall I create this contact?" and half a second later the recognizer returns the final result "save it"
- **THEN** the result passes the guard and the server receives `user_text` "save it"

#### Scenario: User repeats part of the agent's words

- **WHEN** the agent is saying "The contact is Anna Kovalenko" and the recognizer returns "no, Hanna Kovalenko"
- **THEN** the result passes the guard, because "no" and "Hanna" are not in the sentence being spoken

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

Every enabled control SHALL be a button or input with an accessible name, reachable with Tab in the order it appears. When a call starts, focus SHALL move to the call's status; when the server listens (`call_open`), to the text input; when the user ends the call, to Start call; when the server ends it, to the call's status, where the keys of a line still being typed press nothing. The page SHALL release the microphone and stop speech when the call ends.

#### Scenario: Moving through the controls

- **WHEN** a call starts and the user presses Tab
- **THEN** focus starts in the text input and reaches Send, Interrupt and End call in that order, and Shift+Tab reaches the microphone

#### Scenario: Server ends the call while the user types

- **WHEN** the server ends the call and the user goes on typing, spaces and Enter included
- **THEN** the goodbye is not cut off, and no new call starts

#### Scenario: Call ended from the keyboard

- **WHEN** the user presses End call
- **THEN** focus moves to Start call

#### Scenario: End call

- **WHEN** the user presses End call
- **THEN** recognition stops, speech is cancelled, the WebSocket closes, and the browser's microphone indicator turns off
