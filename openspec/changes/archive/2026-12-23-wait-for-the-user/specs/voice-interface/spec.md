## MODIFIED Requirements

### Requirement: The user is heard to the end

The browser ends a result at every pause. The page SHALL join the results that follow each other into one `user_text` and one line, and SHALL send it once the user has said nothing more for 1.5 seconds, or for 2.5 seconds after words a sentence does not end with, such as "her email is" or "anna@". When the page records the microphone, the silence is measured there, and words still being recognized are sent too: the browser can take seconds to end a result. What the browser returns for them later SHALL NOT be sent again, also when it corrected them or ends them one by one. Words the browser shows only after the message left belong to it when the text of its recording holds them and the microphone heard nothing since; those it does not hold, those said aloud since, and a refusal the sent words lack, SHALL be sent. One last word that only the final result holds, with nothing heard since, counts as a corrected one. When the recording gives no text, words that permit a save SHALL wait up to 2 seconds for the browser to end their result, since a "but" can still follow. Until that text comes, words shown within a second belong to the message when the microphone heard nothing since, or when they are no more than two. A voice too quiet for the microphone's level counts as speech as long as the browser returns new words. Without a recording, or when the microphone never falls silent, the time counts from the browser's final result, and words still being recognized SHALL hold the message back. An answer of one or two words, such as "yes" or "no", waits as long, since more can follow it. The message SHALL be sent without waiting when it spans more than 25 seconds or nearly fills one message, also while the user still speaks, when the user turns the microphone off, and before a typed line. While it waits the page SHALL report recognition activity. The agent still stops at the first words, as "Barge-in stops speech locally" says.

#### Scenario: Everything in one go, with a pause

- **WHEN** the user says "Create a contact for Anna Kovalenko", pauses, and goes on with "her email is anna@example.com and save it" within 1.5 seconds
- **THEN** the server receives one `user_text` with all of it

#### Scenario: The browser is slow to end its result

- **WHEN** the page records the microphone, the user falls silent, and the browser's final result comes 2 seconds later
- **THEN** the server receives the words before that result, and nothing for it

#### Scenario: Quiet voice after a pause

- **WHEN** the browser returns "her email is anna@example.com" after a pause, and the microphone's level stays that of silence
- **THEN** the server receives one `user_text` with the words before and after the pause

#### Scenario: Unfinished sentence

- **WHEN** the user says "her email is", and two seconds later "anna@example.com"
- **THEN** the server receives one `user_text` with both

#### Scenario: Short answer

- **WHEN** the user says "No", and a second later "the last name is Testenko"
- **THEN** the server receives one `user_text` with both

### Requirement: Speech is written down by Gemini

During a call a desktop Chrome or Edge SHALL also record the microphone, from the same track as recognition, while it runs. The browser's recognition SHALL still decide when the user speaks, when the agent stops and when an utterance ends ("The user is heard to the end"). For each utterance the page SHALL send the recording of that utterance, already after 1.2 seconds of silence and again when the user goes on, show the browser's words as still being recognized, and send as `user_text` the text the server answers. It SHALL send the browser's words instead when there is no recording, the utterance is longer than about 28 seconds, the recording began after the user did, no text comes within 7 seconds, only the browser heard a refusal such as "no" or "don't", or the recording lost words and holds only permission to save. An answer of one or two words, such as "yes" or "no", SHALL be sent as the browser heard it, without a recording, unless an earlier utterance still waits.

The page SHALL send utterances in the order they were said, and SHALL report recognition activity while one waits for its text. When one waits or is being said, and the last message the server got, less than 90 seconds before, permitted a save, by voice or in a typed line, the page SHALL, also for a correction of one word, interrupt the agent, so that the save does not overtake a correction; it SHALL do so again when the permission itself was still being written down. A refusal such as "no" or "don't" SHALL interrupt it after any message the server got less than 90 seconds before while a form was open, also when the refusal comes later in the sentence: the model can take for a permission what the page does not. Words said over the agent's voice that can be its own SHALL NOT interrupt it before the text of their recording shows that some are the user's. Before the user's Interrupt, Escape or typed line it SHALL send what still waits as the browser heard it. The echo guard SHALL apply to the text of the recording too; the end of the agent's sentence at its start is cut off when the browser did not hear it from the user, and an utterance that held only the agent's voice is removed. When the agent spoke on over such an utterance, the beginning of its next sentence at the end of the text SHALL be cut off too. A recording SHALL begin at most 1.5 seconds before the last version of the result that held only the agent's words. The page SHALL keep at most the last 30 seconds of the microphone, in memory only, and SHALL release the microphone when recognition stops.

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

#### Scenario: No after a permission only the model understands

- **WHEN** a form is open, the server got "come on, just create it", and the user says "no"
- **THEN** the agent is interrupted at that word, before the "no" is sent

#### Scenario: Correction while the yes is still being written down

- **WHEN** "Yes, save it" and the correction after it both wait for their text, and the first text arrives
- **THEN** the server receives it, and an interrupt right after it

#### Scenario: Escape after an unfinished yes

- **WHEN** "Yes, save it" still waits for its text and the user presses Escape
- **THEN** the server receives the words first and the interrupt after them

#### Scenario: Refusal the recording lacks

- **WHEN** the browser heard "don't save it" and the recording's text is "Save it."
- **THEN** the server receives "don't save it"

#### Scenario: Recording of the agent's voice

- **WHEN** the browser mishears the agent's question as the user's words, and the recording's text is that question
- **THEN** the line is removed, and no `user_text` is sent

#### Scenario: Phone or no recording

- **WHEN** the page runs on a phone, or the browser gives it no recording
- **THEN** the server receives the browser's words, and no audio is sent
