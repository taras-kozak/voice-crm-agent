## MODIFIED Requirements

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
- **THEN** the server receives that final result as `user_text` without delay

#### Scenario: Typed line over the agent's speech

- **WHEN** the user sends a typed line while the agent speaks
- **THEN** speech is cancelled, and the server receives `interrupt` before that line's `user_text`

### Requirement: Echo guard

While the agent speaks, the page SHALL ignore recognition results, interim and final, whose words are mostly in the sentence being spoken, so the agent's own voice from the speakers does not count as the user; the sentence that ended less than a second before counts as part of it, since one result can span both. For one second after a sentence ends, it SHALL ignore only results whose words are mostly in that sentence and that also hold most of the sentence's words, so a short answer to the sentence still reaches the server. In both cases it SHALL also ignore a result that spans several sentences: one whose words are mostly in the sentences of the last ten seconds and that repeats at least four words in a row of one of them; after a sentence has ended, only the sentences before it count for those four words, unless a later sentence was only shown. A result that holds a word of an answer (such as "yes", "okay", "no" or "don't") is the user's and SHALL NOT be ignored, unless the agent said it too: beside the word that stands next to it in the result, as a sentence of that one word, or as the first word of a sentence that is being spoken or ended less than a second before, where that sentence can begin in the result, and unless a word from further on in the sentence follows it. A sentence that was only shown, because the browser has no speech synthesis or its voice never started, has no echo: once the page has reported it, it SHALL NOT make the page ignore a result. A sentence whose voice started and then failed counts as spoken. When a later version of words already shown is ignored, the page SHALL remove their line.

When a result begins with the agent's words from the start of a sentence on and goes on with others, the page SHALL cut the agent's words off and take only the rest as the user's; after a sentence has ended, it SHALL do so only when those words hold most of the sentence. Whether a sentence ended recently SHALL be measured from the moment the words were first heard, since their final version can come seconds later. The voice can get further than the spoken part the page reported, so a cut-off sentence counts with two more words. An answer that is the user's SHALL NOT be cut off, and neither SHALL the first part of a longer number, unless the agent said that part to its end in the sentence the result repeats. Words that were shown while no voice of the agent could be heard, neither during a sentence nor in the second after one, SHALL stay the user's when a sentence that begins later repeats them; when their result goes on, what follows them SHALL be the user's too, unless it begins like a sentence of the agent and more than permission to save is left without it. A single word shown before the agent's voice is not enough for this: a longer result that begins with it is compared as a whole. When only permission to save would be left and the part before it is not the agent's words one after the other, the page SHALL send the whole result, so the Save check sees what came before the permission. While the agent speaks, words that may still change SHALL NOT stop it unless they hold an answer (such as "no", "stop" or "wait") or at least two words the agent did not say; a final result that passes the guard always stops it.

#### Scenario: Answer spoken over the question

- **WHEN** the agent is saying "Shall I create this contact?" and the first result is "yes create this contact"
- **THEN** the result passes the guard: speech stops, and the server receives the words

#### Scenario: No over a sentence that begins with No

- **WHEN** the agent is saying "No problem, I'm saving the contact now." and the recognizer returns "no no" or "no the contact"
- **THEN** speech stops, and the server receives the words

#### Scenario: Agent heard through the speakers

- **WHEN** the recognizer returns "I'm entering Anna's name" while the agent is speaking that sentence
- **THEN** no interrupt is sent and nothing is added to the transcript

#### Scenario: Echo that arrives late

- **WHEN** the agent finished saying "Shall I create this contact?" and half a second later the recognizer returns the final result "shall I create this contact"
- **THEN** no `user_text` is sent

#### Scenario: Echo of a sentence and the question after it

- **WHEN** the agent said "The contact is Anna Kovalenko" and "Shall I create this contact?", and half a second later the recognizer returns both as one final result
- **THEN** no `user_text` is sent

#### Scenario: Echo of a part of a read-back

- **WHEN** the agent said "Here is what the form holds. First name: Anna. Last name: Kovalenko." and "Shall I create this contact?", and half a second later the recognizer returns "first name Anna last name Kovalenko"
- **THEN** no `user_text` is sent

#### Scenario: Answer to a question with options

- **WHEN** the agent finished saying "Should I open the existing one or create a new one?" and half a second later the recognizer returns the final result "create a new one"
- **THEN** the server receives it as `user_text`

#### Scenario: Shown words turn out to be an echo

- **WHEN** the agent finished saying "Shall I create this contact?", the recognizer returns the interim words "should we create this contact" and then changes them to "shall I create this contact"
- **THEN** the line with the interim words is removed, and no `user_text` is sent

#### Scenario: Question that was only shown

- **WHEN** the browser has no speech synthesis, the page showed "Shall I create this contact?", and the user says "shall I create this contact"
- **THEN** the server receives it as `user_text`

#### Scenario: Question the browser could not voice

- **WHEN** the browser fails to speak "Shall I create this contact?" before its voice starts, and half a second later the user says "shall I create this contact"
- **THEN** the server receives `speech_done` with `complete: true` for the question, and then the words as `user_text`

#### Scenario: Echo of a read-back before a question the browser could not voice

- **WHEN** the agent said "Here is what the form holds. First name: Anna. Last name: Kovalenko.", the browser fails to speak "Shall I create this contact?" before its voice starts, and half a second later the recognizer returns "first name Anna last name Kovalenko"
- **THEN** no `user_text` is sent

#### Scenario: Short answer right after a question

- **WHEN** the agent finished saying "Shall I create this contact?" and half a second later the recognizer returns the final result "create this contact"
- **THEN** the result passes the guard and the server receives `user_text` "create this contact"; it is no permission to save (`contact-agent`, "The agent's own words are no confirmation")

#### Scenario: User repeats part of the agent's words

- **WHEN** the agent is saying "The contact is Anna Kovalenko" and the recognizer returns "no, Hanna Kovalenko"
- **THEN** the result passes the guard, because "no" and "Hanna" are not in the sentence being spoken

#### Scenario: First words of an echo, misheard

- **WHEN** the agent is speaking and the recognizer returns the interim word "hear", which the sentence does not hold
- **THEN** the agent keeps speaking, and nothing is added to the transcript

#### Scenario: The agent's sentence and the answer in one result

- **WHEN** the agent is saying "The contact is Anna Kovalenko" and the recognizer returns the final result "the contact is Anna Kovalenko no Hanna"
- **THEN** speech stops, and the server receives "no Hanna"

#### Scenario: Refusal before the question and an okay after it

- **WHEN** the agent asked "Shall I create this contact?" and the recognizer returns "no shall I create this contact okay" as one final result
- **THEN** the server receives the whole of it, and the Save check refuses it

#### Scenario: Refusal with a word of the read-back

- **WHEN** the agent said "There is no phone number." and then "Shall I create this contact?", and the recognizer returns "no shall I create this contact okay"
- **THEN** the server receives all of it, and the contact is not saved

#### Scenario: Stop with a word of the read-back

- **WHEN** the agent is saying "I'm saving the contact now.", an earlier sentence held the word "stop", and the user says "stop"
- **THEN** the agent is interrupted at the interim result

#### Scenario: Corrected phone number

- **WHEN** the agent is saying "The phone is +1 555 0100, right?" and the recognizer returns "the phone is +1 555 0199 please change it"
- **THEN** the server receives "+1 555 0199 please change it"

#### Scenario: Voice further than reported

- **WHEN** the user interrupts "I am updating the last name." after "I am updating the" was reported as spoken, and the recognizer returns "I am updating the last"
- **THEN** no `user_text` is sent

#### Scenario: Agent repeats words the user said before it

- **WHEN** the page shows the interim words "create a contact" while the agent is silent, the agent then begins "I can create a contact for you.", and the final result is "create a contact"
- **THEN** the server receives "create a contact"

#### Scenario: User goes on while the agent begins

- **WHEN** the page shows the interim words "save it" while the agent is silent, the agent then begins "You can change the last name or the phone.", and the final result is "save it but change the last name"
- **THEN** the server receives "save it but change the last name"

#### Scenario: Corrected number after a sentence with a part of it

- **WHEN** the agent has said "The extension is 555." and "The phone is 555 0100.", and the recognizer returns "the phone is 555 0199 please change it"
- **THEN** the server receives "555 0199 please change it"

#### Scenario: Echo that becomes final late

- **WHEN** the recognizer first returns "the contact" while the agent is saying "The contact is Anna Kovalenko", and the final result "the contact is Anna Kovalenko" more than a second after the sentence ended
- **THEN** no `user_text` is sent
