## MODIFIED Requirements

### Requirement: Speech is written down by Gemini on a Gemini key

When `call_open` says that the server writes speech down, a desktop Chrome or Edge SHALL also record the microphone, with echo cancellation, while recognition runs. The browser's recognition SHALL still decide when the user speaks, when the agent stops and when an utterance ends ("The user is heard to the end"). For each utterance the page SHALL send the recording of that utterance, already after 0.4 seconds of silence and again when the user goes on, show the browser's words as still being recognized, and send as `user_text` the text the server answers. It SHALL send the browser's words instead when there is no recording, the utterance is longer than about 28 seconds, the recording began after the user did, no text comes within 7 seconds, only the browser heard a refusal such as "no" or "don't", or the recording lost words and holds only permission to save. An answer of one or two words, such as "yes" or "no", SHALL be sent as the browser heard it, without a recording: at once, unless an earlier utterance still waits.

The page SHALL send utterances in the order they were said, and SHALL report recognition activity while one waits for its text. When one waits or is being said, and the last message the server got, less than 90 seconds before, permitted a save, by voice or in a typed line, the page SHALL, also for a correction of one word, interrupt the agent, so that the save does not overtake a correction; it SHALL do so again when the permission itself was still being written down. Words said over the agent's voice that can be its own, without a "please" or a "change" it did not say, SHALL NOT interrupt it before the text of their recording shows that some are the user's. Before the user's Interrupt, Escape or typed line it SHALL send what still waits as the browser heard it. The echo guard SHALL apply to the text of the recording too; the end of the agent's sentence at its start is cut off when the browser did not hear it from the user, and an utterance that held only the agent's voice is removed. When the agent spoke on over such an utterance, the beginning of its next sentence at the end of the text SHALL be cut off too. A recording SHALL begin at most 1.5 seconds before the last version of the result that held only the agent's words. The page SHALL keep at most the last 30 seconds of the microphone, in memory only, and SHALL release the microphone when recognition stops.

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

#### Scenario: Recording of the agent's voice

- **WHEN** the browser mishears the agent's question as the user's words, and the recording's text is that question
- **THEN** the line is removed, and no `user_text` is sent

#### Scenario: Phone or no recording

- **WHEN** the page runs on a phone, or the browser gives it no recording
- **THEN** the server receives the browser's words, and no audio is sent

### Requirement: Echo guard

While the agent speaks, the page SHALL ignore recognition results, interim and final, whose words are mostly in the sentence being spoken, so the agent's own voice from the speakers does not count as the user; the sentence that ended less than a second before counts as part of it, since one result can span both. For one second after a sentence ends, it SHALL ignore only results whose words are mostly in that sentence and that also hold most of the sentence's words, so a short answer to the sentence still reaches the server. In both cases it SHALL also ignore a result that spans several sentences: one whose words are mostly in the sentences of the last ten seconds and that repeats at least four words in a row of one of them; after a sentence has ended, only the sentences before it count for those four words, unless a later sentence was only shown. A result that holds a word of an answer (such as "yes", "okay", "no" or "don't") is the user's and SHALL NOT be ignored, unless the agent said it too: beside the word that stands next to it in the result, as a sentence of that one word, or as the first word of a sentence that is being spoken or ended less than a second before, where that sentence can begin in the result, and unless a word from further on in the sentence follows it. A sentence that was only shown, because the browser has no speech synthesis or its voice never started, has no echo: once the page has reported it, it SHALL NOT make the page ignore a result. A sentence whose voice started and then failed counts as spoken. When a later version of words already shown is ignored, the page SHALL remove their line.

A result made mostly of the agent's words that goes on with a clear request to create or save the contact, or with "add", "hold" or "call" and at least two words the agent did not say, that one included, is not ignored either. Where the agent's next word is a name, an address or a number, only a request that names the contact, or holds a "please" or an answer, counts: "save it" can be "Savitsky", misheard. After the whole name it counts again, also when an email address holds that name. When a result begins with the agent's words from the start of a sentence on and goes on with others, the page SHALL cut the agent's words off and take only the rest as the user's; after a sentence has ended, it SHALL do so only when those words hold most of the sentence. Whether a sentence ended recently SHALL be measured from the moment the words were first heard, since their final version can come seconds later. The voice can get further than the spoken part the page reported, so a cut-off sentence counts with two more words. An answer that is the user's SHALL NOT be cut off, and neither SHALL the first part of a longer number, unless the agent said that part to its end. When only permission to save would be left and the part before it is not the agent's words one after the other, the page SHALL send the whole result, so the Save check sees what came before the permission. While the agent speaks, words that may still change SHALL NOT stop it unless they hold an answer (such as "no", "stop" or "wait") or at least two words the agent did not say. A final result with less than that SHALL NOT stop it either while a recording is made: the text of the recording tells whose words they are, and stops the agent when some are the user's. Without a recording a final result that passes the guard stops it at once.

The recognizer often mishears names in the agent's voice. A word SHALL count as the agent's when most of its letters agree with the word the agent said in its place, in a piece of the agent's speech that holds at least four words in a row exactly as the agent said them, or right before a "yes" while the agent's last sentence is no question: there two such words are enough, and four, not in a row, when the piece holds a label such as "last name". A number or an answer SHALL match exactly. A name on its own, or each after its label ("first name Hanna last name Testenko"), stays the user's. When a result begins in the middle of what the agent said and goes on with a "yes", the page SHALL send only what begins with that "yes". A cut that leaves permission to save SHALL NOT remove a word that was only close to the agent's, unless the removed words hold the opening of the read-back or the end of its question, or the permission cannot save by itself. Words close to the agent's, and words in the place of a name, an address or a number the agent said, SHALL NOT stop it by themselves. After the first three words of a sentence the agent opens with "I am", "I have", "I will", "I can" or "Here is", whatever stands in the place of a name is the agent's, except an answer, a label such as "email", and a word that a request or a correction begins with, such as "please", "create", "change" or "add".

A correction close to what the agent says, without a word such as "no", "please" or "change", cannot be told from its misheard voice: it is ignored while the agent says those values, and the user has to say it again. When a "yes" follows it, only the "yes" is sent.

A clear request to create or save the contact (`contact-agent`) that holds a word the agent did not say SHALL be the user's and stop the agent, although most of its words are in the agent's question; a word that "Shall I" can come back as ("so create this contact") is not enough. So SHALL a final result with a "please" or a "change" the agent did not say be the user's.

#### Scenario: Read-back with a misheard name

- **WHEN** the agent read "First name: Tetiana. Last name: Testenko." with an email address, asked its question, and the recording's text is "First name: Tishiana, Last name: Testenko, Email: tatiana.testenko@example.com. Shall I create this contact? Yes, please."
- **THEN** the server receives "Yes, please."

#### Scenario: Request over the question

- **WHEN** the agent is saying "Shall I create this contact?" and the user says "please create this contact"
- **THEN** speech stops, and the server receives the words

#### Scenario: Name corrected after its label

- **WHEN** the reading "First name: Tetiana. Last name: Testenko." was cut off, and the user says "first name Tatiana last name Testenko"
- **THEN** the server receives the whole result

#### Scenario: Correction and agreement in one result

- **WHEN** the agent is reading "Last name: Testenko." and the user says "last name Testenka yes"
- **THEN** the server receives the whole result

#### Scenario: The agent's sentence with a misheard name

- **WHEN** the agent is saying "I've saved Yaroslav Kozlenko" and the recognizer returns "I've saved cherry cossack"
- **THEN** the agent keeps speaking, and no `user_text` is sent

#### Scenario: Final result that can be the agent's voice

- **WHEN** the agent is saying "The first name is Tetiana.", a recording is made, and the final result is "Titanic"
- **THEN** the agent keeps speaking; it stops when the recording's text is "Tatiana.", and the server receives that

#### Scenario: Words that can be the agent's after a yes

- **WHEN** the user has just said "Yes, that's right", the agent is reading the form, a recording is made, and the final result is the name in it, misheard
- **THEN** the agent keeps speaking, and the server receives no `interrupt`

#### Scenario: Request where a name would come

- **WHEN** the agent is reading the form, and the result is "here is what the form holds first name please create the contact"
- **THEN** speech stops, and the server receives "please create the contact"

#### Scenario: Name that sounds like a request

- **WHEN** the agent is reading "Last name: Savitsky.", and the result is "here is what the form holds first name Anna last name save it"
- **THEN** the agent keeps speaking, and no `user_text` is sent, also when the recording gives no text

#### Scenario: Agent's next sentence in the recording

- **WHEN** the agent spoke on over words that can be its own, and the text of their recording ends with "Shall I create this contact?", which it began meanwhile
- **THEN** the server does not receive that question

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

#### Scenario: Echo that becomes final late

- **WHEN** the recognizer first returns "the contact" while the agent is saying "The contact is Anna Kovalenko", and the final result "the contact is Anna Kovalenko" more than a second after the sentence ended
- **THEN** no `user_text` is sent
