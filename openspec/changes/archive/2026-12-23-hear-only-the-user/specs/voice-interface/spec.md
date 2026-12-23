## ADDED Requirements

### Requirement: The recognizer hears no sound of the computer

A desktop Chrome or Edge SHALL open the microphone itself, with the sound the whole computer plays taken out of it (`echoCancellation: "all"`), because the system plays the agent's voice and the browser's recognition cancels no echo, and SHALL give that track to the recognition. When the browser ends the track, as it does when the system does not let it record its sound, the page SHALL open the microphone once more with the browser's plain echo cancellation, and recognition SHALL go on with the new track. When that one ends too, or none opens, recognition SHALL open the microphone by itself. Recognition SHALL start as soon as the track is there, without waiting for the recording, and until then the page SHALL say that the microphone is opening. The same holds while another track is opened after one ended: no run of recognition SHALL begin before it is there. One failure of recognition to capture a track SHALL NOT turn the microphone off; as with a lost service, three in a row on one track that heard nothing do. The page SHALL release the microphone when recognition stops.

#### Scenario: Echo taken out

- **WHEN** the microphone is on in a desktop Chrome
- **THEN** recognition listens to the track that was opened without the computer's own sound

#### Scenario: Permission to record the system's sound refused

- **WHEN** the browser ends that track
- **THEN** the page opens the microphone in the plain way, and what the user says next reaches the server

## MODIFIED Requirements

### Requirement: Speech is written down by Gemini on a Gemini key

When `call_open` says that the server writes speech down, a desktop Chrome or Edge SHALL also record the microphone, from the same track as recognition, while it runs. The browser's recognition SHALL still decide when the user speaks, when the agent stops and when an utterance ends ("The user is heard to the end"). For each utterance the page SHALL send the recording of that utterance, already after 0.4 seconds of silence and again when the user goes on, show the browser's words as still being recognized, and send as `user_text` the text the server answers. It SHALL send the browser's words instead when there is no recording, the utterance is longer than about 28 seconds, the recording began after the user did, the page cannot tell where the utterance began (its words were final from the start and follow no words of their result that were already sent, or were first heard before the end of the previous utterance, other than a short answer; over the agent's voice, words that can be its own are recorded all the same, and the text only tells whose they are), no text comes within 7 seconds, only the browser heard a refusal such as "no" or "don't", or the recording holds only permission or a request to save and lost words or a question mark that the browser heard. One or two words that open a sentence the agent says after words shown before its voice do not count as lost. An answer of one or two words, such as "yes" or "no", SHALL be sent as the browser heard it, without a recording: at once, unless an earlier utterance still waits or it goes on with the utterance before it.

The page SHALL send utterances in the order they were said, and SHALL report recognition activity while one waits for its text. When one waits or is being said, and the last message the server got permitted a save, by voice or in a typed line ("a new one" does too once the agent warned of a similar contact, until that form is closed or another one is opened), the page SHALL, also for a correction of one word, interrupt the agent before it sends the recording, so that the save does not overtake a correction; it SHALL do so again when the permission itself was still being written down. Words said over the agent's voice that can be its own, without a "please" or a "change" it did not say, SHALL NOT interrupt it before the text of their recording shows that some are the user's. Words that were shown before its voice, and are still not final when the page sends them, SHALL stop it then; those shown in the second after one of its sentences wait for that text too. Before the user's Interrupt, Escape or typed line it SHALL send what still waits as the browser heard it. The echo guard SHALL apply to the text of the recording too; words shown before the agent's voice stay the user's there as well, however the recording spells them; the end of the agent's sentence at its start is cut off when the browser did not hear it from the user, and an utterance that held only the agent's voice is removed. When the agent spoke on over such an utterance, the beginning of its next sentence at the end of the text SHALL be cut off too. A recording SHALL begin at most 1.5 seconds before the last version of the result that held only the agent's words. The page SHALL keep at most the last 30 seconds of the microphone, in memory only, and SHALL release the microphone when recognition stops.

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

- **WHEN** the words of an utterance were final from the start, or were first heard before the end of the previous utterance, which was not a short answer, and they cannot be the agent's own
- **THEN** no recording is sent for it, and the server receives the browser's words

#### Scenario: Words that can be the agent's, without a known start

- **WHEN** the agent is saying "The first name is Tetiana.", and "Titanic" is final from the start
- **THEN** the agent keeps speaking, and no `user_text` is sent when the recording holds only its voice; when it holds a word of the user's, the server receives "Titanic"

#### Scenario: Two utterances final in one result

- **WHEN** "create a contact" and "the last name is Testenko" become final in one result of the browser
- **THEN** the server receives one `user_text`, written down from a recording that begins before the first of them

#### Scenario: Agent repeats the words while they are written down

- **WHEN** the page shows the interim words "great a contact" while the agent is silent, the agent then begins "I can create a contact for you.", and the recording's text is "Create a contact."
- **THEN** the server receives "Create a contact."

#### Scenario: Recording of the agent's voice

- **WHEN** the browser mishears the agent's question as the user's words, and the recording's text is that question
- **THEN** the line is removed, and no `user_text` is sent

#### Scenario: Phone or no recording

- **WHEN** the page runs on a phone, or the browser gives it no recording
- **THEN** the server receives the browser's words, and no audio is sent
