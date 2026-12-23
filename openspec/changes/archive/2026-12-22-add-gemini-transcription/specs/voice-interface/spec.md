## ADDED Requirements

### Requirement: Speech is written down by Gemini on a Gemini key

When `call_open` says that the server writes speech down, a desktop Chrome or Edge SHALL also record the microphone, with echo cancellation, while recognition runs. The browser's recognition SHALL still decide when the user speaks, when the agent stops and when an utterance ends. For each final result that passes the echo guard the page SHALL send the recording of that utterance, show the browser's words as still being recognized, and send as `user_text` the text the server answers. It SHALL send the browser's words instead when there is no recording, the utterance is longer than about 28 seconds, the recording began after the user did, the page cannot tell where the utterance began (its words were final from the start, or were first heard before the previous utterance, other than a short answer, became final in an earlier result), no text comes within 7 seconds, only the browser heard a refusal such as "no" or "don't", or the recording holds only permission to save and lost words or a question mark that the browser heard. An answer of one or two words, such as "yes" or "no", SHALL be sent as the browser heard it, without a recording: at once, unless an earlier utterance still waits or it is sent as one with the utterance before it.

An utterance that becomes final in the same result of the browser as one being recorded before it SHALL be sent as one with it: that recording holds both. The page SHALL send utterances in the order they were said, and SHALL report recognition activity while one waits for its text. When one waits and the last message the server got permitted a save, by voice or in a typed line, the page SHALL interrupt the agent before it sends the recording, so that the save does not overtake a correction; it SHALL do so again when the permission itself was still being written down. Before the user's Interrupt, Escape or typed line it SHALL send what still waits as the browser heard it. The echo guard SHALL apply to the text of the recording too; words shown before the agent's voice stay the user's there as well, however the recording spells them; the end of the agent's sentence at its start is cut off when the browser did not hear it from the user, and an utterance that held only the agent's voice is removed. The page SHALL keep at most the last 30 seconds of the microphone, in memory only, and SHALL release the microphone when recognition stops.

#### Scenario: Name the browser mishears

- **WHEN** the browser's final result is "create a contact under Teslanco" and the server answers "Create a contact, Anna Testenko."
- **THEN** the server receives one `user_text` with "Create a contact, Anna Testenko.", and the transcript shows the same

#### Scenario: Recording cannot be written down

- **WHEN** the server answers without a text
- **THEN** the server receives the browser's words as `user_text`

#### Scenario: Yes right after a correction

- **WHEN** the user says "yes" while the correction before it still waits for its text
- **THEN** the server receives the correction first, then "yes", and no recording is sent for "yes"

#### Scenario: Correction right after a yes

- **WHEN** the user says "yes" and then "no wait, the last name is wrong", and the second still waits for its text
- **THEN** the agent is interrupted at once and does not save

#### Scenario: Correction while the yes is still being written down

- **WHEN** "Yes, save it" and the correction after it both wait for their text, and the first text arrives
- **THEN** the server receives it, and an interrupt right after it

#### Scenario: Escape after an unfinished yes

- **WHEN** "Yes, save it" still waits for its text and the user presses Escape
- **THEN** the server receives the words first and the interrupt after them

#### Scenario: Refusal the recording lacks

- **WHEN** the browser heard "don't save it" and the recording's text is "Save it."
- **THEN** the server receives "don't save it"

#### Scenario: Question the recording made a permission

- **WHEN** the browser heard "Yes, save it?" and the recording's text is "Yes, save it."
- **THEN** the server receives "Yes, save it?", which does not permit the save

#### Scenario: Utterance without a known start

- **WHEN** the words of an utterance were final from the start, or were first heard before the previous utterance, which was not a short answer, became final in an earlier result
- **THEN** no recording is sent for it, and the server receives the browser's words

#### Scenario: Two utterances final in one result

- **WHEN** "create a contact" and "the last name is Testenko" become final in one result of the browser
- **THEN** the page sends one recording from before the first of them, and the server receives one `user_text`

#### Scenario: Agent repeats the words while they are written down

- **WHEN** the page shows the interim words "great a contact" while the agent is silent, the agent then begins "I can create a contact for you.", and the recording's text is "Create a contact."
- **THEN** the server receives "Create a contact."

#### Scenario: Recording of the agent's voice

- **WHEN** the browser mishears the agent's question as the user's words, and the recording's text is that question
- **THEN** the line is removed, and no `user_text` is sent

#### Scenario: Phone or no recording

- **WHEN** the page runs on a phone, or the browser gives it no recording
- **THEN** the server receives the browser's words, and no audio is sent

## MODIFIED Requirements

### Requirement: Speech recognition and synthesis

The page SHALL turn the user's speech into text with the browser's speech recognition and send each final result to the server (on a Gemini key, the text of its recording: "Speech is written down by Gemini on a Gemini key"), SHALL restart recognition when the browser ends it during a call, and SHALL speak the agent's sentences with the browser's speech synthesis in the order they arrive, with an English voice that runs on the device when the browser has one, and with the browser's default voice otherwise. Recognition SHALL run only while the server listens (from `call_open` until `call_ending`) and the microphone is on; when the browser refuses the microphone or recognition keeps failing, the page SHALL show the microphone as off with the reason and SHALL NOT keep retrying. In a browser without speech synthesis the page SHALL show each sentence and report it as spoken.

#### Scenario: User speaks

- **WHEN** the user says "Create a contact called Anna Kovalenko"
- **THEN** the transcript shows that text as the user's line, and the server receives it as one `user_text` message

#### Scenario: Recognition ends by itself

- **WHEN** the browser ends recognition after a silence while the call is open
- **THEN** the page starts it again, and the microphone control keeps showing it as on

#### Scenario: Browser without speech recognition

- **WHEN** the page runs in a browser that has no speech recognition
- **THEN** the microphone control is disabled with a visible reason, and the text input works

#### Scenario: Words still being recognized

- **WHEN** the recognizer returns words that may still change
- **THEN** the transcript shows them as the user's line in a lighter style, the final result replaces them in the same line, and words that never become final or that the recognizer takes back are removed

#### Scenario: Microphone refused

- **WHEN** the user refuses the microphone, or three runs in a row hear nothing and end right after starting or lose the recognition service
- **THEN** the microphone control shows as off with a visible reason, recognition is not started again until the user presses the control, and the text input works

#### Scenario: Agent says goodbye

- **WHEN** the server sent `call_ending` and the agent still says goodbye
- **THEN** recognition stops at once, the microphone control is disabled, and words that were still being recognized are removed

#### Scenario: Speech longer than one message

- **WHEN** a final result is longer than the 1000 characters a `user_text` carries
- **THEN** the server receives the words that fit, and the transcript shows the same words followed by "…"

#### Scenario: Microphone button

- **WHEN** the user presses the microphone control during a call
- **THEN** recognition stops and the control shows as off; a second press starts it again

#### Scenario: Two sentences

- **WHEN** the agent says two sentences one after the other
- **THEN** the second is spoken after the first has ended, both with an English voice that runs on the device when the browser has one

#### Scenario: Browser without speech synthesis

- **WHEN** the page runs in a browser that has no speech synthesis
- **THEN** each sentence appears in the transcript, and the server receives `speech_done` with `complete: true` for it

### Requirement: Field for the visitor's own key

The page SHALL offer a choice between Claude and Gemini and a field for the visitor's own API key: shown when the server answers `key_required` or `budget_spent`, and reachable from a link next to Start call otherwise. The field MUST be a password input, the key MUST NOT be written to any browser storage, and the page SHALL clear it, with what it said about the key, when the call starts or the field is closed; a refused call leaves it in the field, so the visitor can try again. A key that cannot be right (fewer than 20 or more than 300 characters, or a space or a character outside printable ASCII) MUST NOT be sent: the page SHALL say so at once and keep the field open. The same holds for a key that shows by its first characters that it belongs to the provider that is not chosen. For the chosen provider the page SHALL link to where a key is made; for Gemini it SHALL also say that Google may read what is sent on the free tier, that a paid key is needed in the EEA, Switzerland and the UK, and that Google gets recordings of what the visitor says. Next to the field the page SHALL say that the key is sent to this server over HTTPS, used for this call only and not stored, and SHALL advise a key made for this trial with a spend limit, revoked afterwards.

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
