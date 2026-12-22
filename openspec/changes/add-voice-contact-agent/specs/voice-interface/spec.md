## ADDED Requirements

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

### Requirement: Transcript

The transcript SHALL show the user's lines, the agent's spoken sentences and short action lines ("Filled first name, last name, email"), SHALL mark an agent sentence that was cut off, and SHALL be announced to screen readers. Every line MUST be inserted as text, never as markup.

#### Scenario: Cut-off sentence

- **WHEN** the user interrupts the agent mid-sentence
- **THEN** the transcript shows only the spoken part of that sentence, marked as interrupted

#### Scenario: Screen reader

- **WHEN** a new transcript line appears
- **THEN** it is inside an `aria-live="polite"` region

#### Scenario: Markup in CRM text

- **WHEN** an action line names an account called `<img src=x onerror=alert(1)>`
- **THEN** the transcript shows those characters as text, and no element is created from them

### Requirement: Keyboard-operable controls

Every control SHALL be a button or input with an accessible name, reachable with Tab, and the page SHALL release the microphone and stop speech when the call ends.

#### Scenario: End call

- **WHEN** the user presses End call
- **THEN** recognition stops, speech is cancelled, the WebSocket closes, and the browser's microphone indicator turns off
