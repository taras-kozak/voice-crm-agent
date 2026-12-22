The page without speech is archived as `2026-12-21-add-voice-contact-agent-call-page`, speech output as `2026-12-21-add-voice-contact-agent-voice-speech`; both live in `openspec/specs/voice-interface/spec.md`. What follows is still open: speech recognition, barge-in by voice, the echo guard and the microphone.

## ADDED Requirements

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

### Requirement: Speech recognition and synthesis

The page SHALL turn the user's speech into text with the browser's speech recognition and send each final result to the server, SHALL restart recognition when the browser ends it during a call, and SHALL speak the agent's sentences with the browser's speech synthesis in the order they arrive, with an English voice that runs on the device when the browser has one, and with the browser's default voice otherwise.

#### Scenario: User speaks

- **WHEN** the user says "Create a contact called Anna Kovalenko"
- **THEN** the transcript shows that text as the user's line, and the server receives it as one `user_text` message

#### Scenario: Recognition ends by itself

- **WHEN** the browser ends recognition after a silence while the call is open
- **THEN** the page starts it again, and the microphone control keeps showing it as on

#### Scenario: Browser without speech recognition

- **WHEN** the page runs in a browser that has no speech recognition
- **THEN** the microphone control is disabled with a visible reason, and the text input works

### Requirement: Barge-in stops speech locally

When the user starts speaking while the agent speaks, the page SHALL cancel the agent's speech at once, without waiting for the server, and SHALL send an interrupt message with the part of the agent's text already spoken, before the reports of the sentences it cut off. While the user keeps speaking, the page SHALL report recognition activity so the server knows words are coming.

#### Scenario: User talks over the agent

- **WHEN** the agent is speaking and an interim recognition result passes the echo guard
- **THEN** speech synthesis is cancelled, the queue of sentences is cleared, and the server receives `interrupt` with the spoken prefix

#### Scenario: Interrupt button

- **WHEN** the user presses Interrupt or the Escape key
- **THEN** the same happens as for a spoken interruption

#### Scenario: User speaks while the agent is silent

- **WHEN** the agent is not speaking and an action is running, and the user says "Wait, it's Hanna"
- **THEN** the server receives that final result as `user_text` without delay

### Requirement: Keyboard-operable controls

Every enabled control SHALL be a button or input with an accessible name, reachable with Tab in the order it appears. When a call starts, focus SHALL move to the call's status; when the server listens (`call_open`), to the text input; when the user ends the call, to Start call; when the server ends it, to the call's status, where the keys of a line still being typed press nothing. The page SHALL release the microphone and stop speech when the call ends, and on `call_ending` SHALL drop the sentences before the goodbye, so the goodbye is spoken at once.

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

#### Scenario: Goodbye over a sentence

- **WHEN** the server sends `call_ending` while a sentence is being spoken, and the agent then says goodbye
- **THEN** that sentence stops, and the goodbye is spoken without waiting for it
