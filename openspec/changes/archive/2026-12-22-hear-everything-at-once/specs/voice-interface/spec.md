## ADDED Requirements

### Requirement: The user is heard to the end

The browser ends a result at every pause. The page SHALL join the results that follow each other into one `user_text` and one line, and SHALL send it once the user has said nothing more for 0.7 seconds, or for 1.5 seconds after words a sentence does not end with, such as "her email is" or "anna@". When the page records the microphone, the silence is measured there, and words still being recognized are sent too: the browser can take seconds to end a result. What the browser returns for them later SHALL NOT be sent again, also when it corrected them or ends them one by one. Words the browser shows only after the message left belong to it when the text of its recording holds them and the microphone heard nothing since; those it does not hold, those said aloud since, and a refusal the sent words lack, SHALL be sent. One last word that only the final result holds, with nothing heard since, counts as a corrected one. When the recording gives no text, words that permit a save SHALL wait up to 2 seconds for the browser to end their result, since a "but" can still follow. Until that text comes, words shown within a second belong to the message when the microphone heard nothing since, or when they are no more than two. A voice too quiet for the microphone's level counts as speech as long as the browser returns new words. Without a recording, or when the microphone never falls silent, the time counts from the browser's final result, and words still being recognized SHALL hold the message back. It SHALL be sent without waiting when it is an answer of one or two words, such as "yes" or "no", when it spans more than 25 seconds or nearly fills one message, also while the user still speaks, when the user turns the microphone off, and before a typed line. While it waits the page SHALL report recognition activity. The agent still stops at the first words, as "Barge-in stops speech locally" says.

#### Scenario: Everything in one go, with a pause

- **WHEN** the user says "Create a contact for Anna Kovalenko", pauses, and goes on with "her email is anna@example.com and save it" within 0.7 seconds
- **THEN** the server receives one `user_text` with all of it

#### Scenario: The browser is slow to end its result

- **WHEN** the page records the microphone, the user falls silent, and the browser's final result comes 2 seconds later
- **THEN** the server receives the words before that result, and nothing for it

#### Scenario: Quiet voice after a pause

- **WHEN** the browser returns "her email is anna@example.com" after a pause, and the microphone's level stays that of silence
- **THEN** the server receives one `user_text` with the words before and after the pause

#### Scenario: Unfinished sentence

- **WHEN** the user says "her email is", and one second later "anna@example.com"
- **THEN** the server receives one `user_text` with both

#### Scenario: Short answer

- **WHEN** the user says "Yes"
- **THEN** the server receives it at once

## MODIFIED Requirements

### Requirement: Speech recognition and synthesis

The page SHALL turn the user's speech into text with the browser's speech recognition and send what the user said to the server (on a Gemini key, the text of its recording: "Speech is written down by Gemini on a Gemini key"), SHALL restart recognition when the browser ends it during a call, and SHALL speak the agent's sentences with the browser's speech synthesis in the order they arrive, with an English voice that runs on the device when the browser has one, and with the browser's default voice otherwise. Recognition SHALL run only while the server listens (from `call_open` until `call_ending`) and the microphone is on; when the browser refuses the microphone or recognition keeps failing, the page SHALL show the microphone as off with the reason and SHALL NOT keep retrying. In a browser without speech synthesis the page SHALL show each sentence and report it as spoken.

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

### Requirement: Speech is written down by Gemini on a Gemini key

When `call_open` says that the server writes speech down, a desktop Chrome or Edge SHALL also record the microphone, with echo cancellation, while recognition runs. The browser's recognition SHALL still decide when the user speaks, when the agent stops and when an utterance ends ("The user is heard to the end"). For each utterance the page SHALL send the recording of that utterance, already after 0.4 seconds of silence and again when the user goes on, show the browser's words as still being recognized, and send as `user_text` the text the server answers. It SHALL send the browser's words instead when there is no recording, the utterance is longer than about 28 seconds, the recording began after the user did, the page cannot tell where the utterance began (its words were final from the start and follow no words of their result that were already sent, or were first heard before the end of the previous utterance, other than a short answer), no text comes within 7 seconds, only the browser heard a refusal such as "no" or "don't", or the recording holds only permission to save and lost words or a question mark that the browser heard. An answer of one or two words, such as "yes" or "no", SHALL be sent as the browser heard it, without a recording: at once, unless an earlier utterance still waits or it goes on with the utterance before it.

The page SHALL send utterances in the order they were said, and SHALL report recognition activity while one waits for its text. When one waits or is being said, and the last message the server got permitted a save, by voice or in a typed line, the page SHALL, also for a correction of one word, interrupt the agent before it sends the recording, so that the save does not overtake a correction; it SHALL do so again when the permission itself was still being written down. Before the user's Interrupt, Escape or typed line it SHALL send what still waits as the browser heard it. The echo guard SHALL apply to the text of the recording too; words shown before the agent's voice stay the user's there as well, however the recording spells them; the end of the agent's sentence at its start is cut off when the browser did not hear it from the user, and an utterance that held only the agent's voice is removed. The page SHALL keep at most the last 30 seconds of the microphone, in memory only, and SHALL release the microphone when recognition stops.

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

- **WHEN** the words of an utterance were final from the start, or were first heard before the end of the previous utterance, which was not a short answer
- **THEN** no recording is sent for it, and the server receives the browser's words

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

### Requirement: Barge-in stops speech locally

When the user starts speaking while the agent speaks, presses Interrupt or the Escape key, or sends a typed line, the page SHALL cancel the agent's speech at once, without waiting for the server, SHALL drop the sentences that wait to be spoken, and SHALL send an interrupt message with the part of the agent's text already spoken, before the reports of the sentences it cut off. While the user keeps speaking, the page SHALL report recognition activity so the server knows words are coming.

#### Scenario: User talks over the agent

- **WHEN** the agent is speaking and an interim recognition result passes the echo guard with an answer word or at least two words the agent did not say
- **THEN** speech synthesis is cancelled, the queue of sentences is cleared, and the server receives `interrupt` with the spoken prefix

#### Scenario: Interrupt button

- **WHEN** the user presses Interrupt or the Escape key while the voice is at the fourth word of a sentence and another sentence waits
- **THEN** speech synthesis is cancelled, the server receives `interrupt` with the first three words, then `speech_done` with `complete: false` for both sentences

#### Scenario: User speaks while the agent is silent

- **WHEN** the agent is not speaking and an action is running, and the user says "Wait, it's Hanna"
- **THEN** the server receives those words as `user_text` once the user is done, and hears about recognition activity until then

#### Scenario: Typed line over the agent's speech

- **WHEN** the user sends a typed line while the agent speaks
- **THEN** speech is cancelled, and the server receives `interrupt` before that line's `user_text`
