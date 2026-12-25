# voice-interface Specification

## Purpose

The page a person opens to talk to the agent: the CRM view, the transcript and the controls, how a call starts, how the access code and a visitor's own key are handled, typed text as the user's words, and the call by voice: speech recognition, speech output, interruption and the echo guard.

## Requirements

### Requirement: Call page layout

The page SHALL show the live CRM view, the transcript and the call controls at the same time: the CRM view on the left, the transcript on the right, and the controls (microphone, text input, Interrupt, End call) at the bottom.

#### Scenario: Call in progress

- **WHEN** a call is open in a 1440 px wide window
- **THEN** the CRM frame, the transcript and the four controls are visible without scrolling

#### Scenario: Narrow window

- **WHEN** the page is 390 × 844 px and the start panel is taller than the CRM view
- **THEN** the panel's heading is not cut off, and the rest of the panel scrolls into view

### Requirement: Live CRM view

The page SHALL show each screen frame the server sends and SHALL confirm it with `frame_ack` once it is on screen or could not be decoded, so that the server sends the next one. It SHALL release each frame's memory once the next frame is on screen or the call ends.

#### Scenario: The CRM changes

- **WHEN** the server sends a frame, and the CRM repaints after the page confirmed it
- **THEN** the page shows the newer frame

#### Scenario: Frames released

- **WHEN** a call that showed frames ends
- **THEN** every frame's object URL is revoked

### Requirement: The call starts on the user's action

The page SHALL open the call only when the user presses Start call, and SHALL show next to that button a notice that the CRM demo is public, that speech recognition sends audio to the browser vendor and to Google, that what is said goes to the model, and that only invented contact details belong in the call.

#### Scenario: Page opened

- **WHEN** the page loads
- **THEN** no WebSocket is open, the microphone is not requested, and the notice is visible

#### Scenario: Server does not answer

- **WHEN** the connection closes before the server answers `start_call`
- **THEN** the page says the call could not start, and Start call works again

#### Scenario: Call fails after it started

- **WHEN** the server sends `error` after `call_started`
- **THEN** the call ends and the server's reason stays on screen

#### Scenario: New call right after one ended

- **WHEN** the user ends a call and starts the next one at once, and the server has a free place
- **THEN** the new call opens and stays open

#### Scenario: Ended call still holds the last place

- **WHEN** the user ends a call and starts the next one before the server closed the ended call's browser, and no other place is free
- **THEN** the server answers `busy`, and the page says that a place is free again a few seconds after a call ended

#### Scenario: Enter held down

- **WHEN** the user starts or ends a call with the Enter key and keeps it down
- **THEN** the key's repeats neither end that call nor start another

#### Scenario: Status while the CRM opens

- **WHEN** a frame arrives before the server listens
- **THEN** the page shows the frame, and the status says that the call is open only once `call_open` arrives

### Requirement: The access code comes from the link

The page SHALL read the access code from the address fragment (`#code=<code>`), remove it from the address bar, keep it in memory only, and send it in `start_call`; a code longer than 200 characters is not sent, and a `+` in the code stays a `+`. It SHALL read the code also when a link with a code is opened in the tab that already shows the page. The page MUST NOT start a call, with or without a code or a key, from a page that is not a secure context (plain HTTP on a host other than loopback), and SHALL say why. It SHALL tell the user in plain words when the server refuses the call or the day's budget is spent.

#### Scenario: Reviewer opens the link

- **WHEN** the page loads from `https://<host>/#code=abc…` and the user presses Start call
- **THEN** `start_call` carries the code, the address bar no longer shows it, and it is not written to storage

#### Scenario: Full link pasted into the open page

- **WHEN** the page was opened without the code, and the user opens the full link in the same tab and presses Start call
- **THEN** the message about the incomplete link goes away, `start_call` carries the code, and the address bar no longer shows it

#### Scenario: Plain HTTP

- **WHEN** the page is opened over plain HTTP from a host other than loopback, and the user presses Start call
- **THEN** the page says it does not send the code or a key without HTTPS, and opens no connection

#### Scenario: Link without the code

- **WHEN** the server answers `denied`
- **THEN** the page says the link is incomplete and that the full link is in the application, and offers no code field

#### Scenario: Budget spent

- **WHEN** the server answers `budget_spent`
- **THEN** the page says today's demo budget is used up, shows the field for the visitor's own key, and, when the server sent a web address for the recorded video, shows a link to it

#### Scenario: No recorded video

- **WHEN** the server answers `budget_spent` without a video address
- **THEN** the page shows no video link, and its message does not speak of a video

#### Scenario: Video address that is not a web address

- **WHEN** the server's video address is `javascript:alert(1)`
- **THEN** the page shows no video link and does not speak of a video, because only an `http` or `https` address becomes one

### Requirement: Transcript

The transcript SHALL show the user's lines, the agent's spoken sentences and short action lines ("Filled first name, last name, email"), SHALL cut an agent sentence the user interrupted to its spoken part and mark it, SHALL keep a sentence whole when the end of the call stopped it, and SHALL be announced to screen readers line by line when no voice speaks the agent's sentences. While a voice speaks them, new lines SHALL NOT be announced, so that no second voice says the same; they can still be read in the transcript. Words that are still being recognized SHALL NOT be announced: the line is announced once, with the words the agent receives. The end of the call SHALL be announced in both cases, by the call status. The transcript SHALL be reachable with Tab, so that it can be scrolled from the keyboard. The text of a user's or agent's line SHALL tell who spoke, also where colour and side are not seen. Every line MUST be inserted as text, never as markup. A new call SHALL start with an empty transcript and an empty text input.

#### Scenario: Cut-off sentence

- **WHEN** the user interrupts the agent mid-sentence
- **THEN** the transcript shows only the spoken part of that sentence, marked as interrupted

#### Scenario: Goodbye the end of the call cuts off

- **WHEN** the server closes the call while the goodbye is still being spoken
- **THEN** speech stops, and the transcript still shows the whole goodbye

#### Scenario: Screen reader

- **WHEN** a new transcript line appears in a browser that cannot speak
- **THEN** it is added to a log that announces additions, and its text names the speaker when the user or the agent spoke

#### Scenario: Screen reader beside the agent's voice

- **WHEN** the browser speaks the agent's sentences
- **THEN** no transcript line is announced, and the lines stay readable in the transcript

#### Scenario: The voice fails

- **WHEN** the browser could not speak a sentence of the agent, or broke off in the middle of it
- **THEN** that sentence and the lines after it are announced, until a sentence is spoken again or a new call starts

#### Scenario: The voice hangs and the user goes on

- **WHEN** the voice has not started a sentence for more than three seconds, and the user interrupts it
- **THEN** the lines after that sentence are announced, as after a failed voice

#### Scenario: The end of the call cuts the goodbye off

- **WHEN** the server or a lost connection closes the call before the goodbye was spoken to its end
- **THEN** the whole goodbye is announced, and a sentence that the goodbye replaced is not

#### Scenario: The call ends

- **WHEN** the server ends the call
- **THEN** the call status, which is a status region, says why

#### Scenario: Words still being recognized

- **WHEN** no voice speaks the agent's sentences, the user is speaking, and the recognizer changes its guess several times before the words are final
- **THEN** no guess is announced, and the final words are added as one new line in its place

#### Scenario: Reading back from the keyboard

- **WHEN** the transcript is longer than its panel and the user moves to it with Tab
- **THEN** a ring shows that it has focus, and the arrow keys scroll it

#### Scenario: Markup in CRM text

- **WHEN** an action line names an account called `<img src=x onerror=alert(1)>`
- **THEN** the transcript shows those characters as text, and no element is created from them

#### Scenario: Second call

- **WHEN** the user starts a call after an earlier one ended
- **THEN** the transcript holds only the new call's lines, and a line left half typed in the earlier call is gone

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

- **WHEN** the user presses End call, or the server ends the call
- **THEN** recognition stops, speech is cancelled, the WebSocket closes, and the browser's microphone indicator turns off

#### Scenario: Goodbye over a sentence

- **WHEN** the server sends `call_ending` while a sentence is being spoken, and the agent then says goodbye
- **THEN** that sentence stops, and the goodbye is spoken without waiting for it

### Requirement: Typed text counts as the user's words

The page SHALL offer a text input during a call, enabled with Send and Interrupt from the server's `call_open` until its `call_ending`, and SHALL send each submitted line to the server as `user_text`, showing it in the transcript as the user's line. The Interrupt button and the Escape key SHALL send an interrupt message; the repeats of a held Escape key, and Escape during text composition, send none.

#### Scenario: CRM still opening

- **WHEN** the server sent `call_started` and not yet `call_open`
- **THEN** the text input, Send and Interrupt are disabled, End call already ends the call, and focus is on the call's status, so a space or Enter from the keyboard does not end it

#### Scenario: Call ending

- **WHEN** the server sent `call_ending` and the agent still says goodbye
- **THEN** the text input, Send, Interrupt and the microphone are disabled, End call still works, and focus that was on a disabled control is on the call's status

#### Scenario: Typed line

- **WHEN** the user types "Create a contact called Anna Kovalenko" and presses Enter
- **THEN** the server receives it as one `user_text` message, the transcript shows it as the user's line, and the input is empty again

#### Scenario: Interrupt by key or button

- **WHEN** the user presses Interrupt or the Escape key during a call
- **THEN** the server receives an `interrupt` message

### Requirement: Speech recognition and synthesis

The page SHALL turn the user's speech into text with the browser's speech recognition and send what the user said to the server (where the page records, the text of the recording: "Speech is written down by Gemini"), SHALL restart recognition when the browser ends it during a call, and SHALL speak the agent's sentences with the browser's speech synthesis in the order they arrive, with an English voice that runs on the device when the browser has one, and with the browser's default voice otherwise. Recognition SHALL run only while the server listens (from `call_open` until `call_ending`) and the microphone is on; when the browser refuses the microphone or recognition keeps failing, the page SHALL show the microphone as off with the reason and SHALL NOT keep retrying. In a browser without speech synthesis the page SHALL show each sentence and report it as spoken.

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

### Requirement: The recognizer hears no sound of the computer

A desktop Chrome or Edge SHALL open the microphone itself, with the sound the whole computer plays taken out of it (`echoCancellation: "all"`), because the system plays the agent's voice and the browser's recognition cancels no echo, and SHALL give that track to the recognition. When the browser ends the track, as it does when the system does not let it record its sound, the page SHALL open the microphone once more with the browser's plain echo cancellation, and recognition SHALL go on with the new track. When that one ends too, or none opens, recognition SHALL open the microphone by itself. Recognition SHALL start as soon as the track is there, without waiting for the recording, and until then the page SHALL say that the microphone is opening. The same holds while another track is opened after one ended: no run of recognition SHALL begin before it is there. One failure of recognition to capture a track SHALL NOT turn the microphone off; as with a lost service, three in a row on one track that heard nothing do. The page SHALL release the microphone when recognition stops.

#### Scenario: Echo taken out

- **WHEN** the microphone is on in a desktop Chrome
- **THEN** recognition listens to the track that was opened without the computer's own sound

#### Scenario: Permission to record the system's sound refused

- **WHEN** the browser ends that track
- **THEN** the page opens the microphone in the plain way, and what the user says next reaches the server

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

During a call a desktop Chrome or Edge SHALL also record the microphone, from the same track as recognition, while it runs. The browser's recognition SHALL still decide when the user speaks, when the agent stops and when an utterance ends ("The user is heard to the end"). For each utterance the page SHALL send the recording of that utterance, already after 1.2 seconds of silence and again when the user goes on, show the browser's words as still being recognized, and send as `user_text` the text the server answers. It SHALL send the browser's words instead when there is no recording, the utterance is longer than about 28 seconds, the recording began after the user did, the page cannot tell where the utterance began (its words were final from the start and follow no words of their result that were already sent, or were first heard before the end of the previous utterance, other than a short answer; over the agent's voice, words that can be its own are recorded all the same, and the text only tells whose they are), no text comes within 7 seconds, only the browser heard a refusal such as "no" or "don't", or the recording holds only permission or a request to save and lost words or a question mark that the browser heard. One or two words that open a sentence the agent says after words shown before its voice do not count as lost. An answer of one or two words, such as "yes" or "no", SHALL be sent as the browser heard it, without a recording, after any earlier utterance that still waits; one that goes on with the utterance before it is part of that one.

The page SHALL send utterances in the order they were said, and SHALL report recognition activity while one waits for its text. When one waits or is being said, and the last message the server got permitted a save, by voice or in a typed line ("a new one" does too once the agent warned of a similar contact, until that form is closed or another one is opened), the page SHALL, also for a correction of one word, interrupt the agent before it sends the recording, so that the save does not overtake a correction; it SHALL do so again when the permission itself was still being written down. A refusal such as "no" or "don't" SHALL interrupt it after any message the server got while that form was open, also when the refusal comes later in the sentence: the model can take for a permission what the page does not. Words said over the agent's voice that can be its own, without a "please" or a "change" it did not say, SHALL NOT interrupt it before the text of their recording shows that some are the user's. Words that were shown before its voice, and are still not final when the page sends them, SHALL stop it then; those shown in the second after one of its sentences wait for that text too. Before the user's Interrupt, Escape or typed line it SHALL send what still waits as the browser heard it. The echo guard SHALL apply to the text of the recording too; words shown before the agent's voice stay the user's there as well, however the recording spells them; the end of the agent's sentence at its start is cut off when the browser did not hear it from the user, and an utterance that held only the agent's voice is removed. When the agent spoke on over such an utterance, the beginning of its next sentence at the end of the text SHALL be cut off too. A recording SHALL begin at most 1.5 seconds before the last version of the result that held only the agent's words. The page SHALL keep at most the last 30 seconds of the microphone, in memory only, and SHALL release the microphone when recognition stops.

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

#### Scenario: Question the recording made a permission

- **WHEN** the browser heard "Yes, save it?" and the recording's text is "Yes, save it."
- **THEN** the server receives "Yes, save it?", so the model sees that it was a question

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

### Requirement: Speech progress is reported

The page SHALL tell the server when each sentence ends: spoken to its end, or cut off with the part that was spoken. It SHALL take that part from the synthesis word boundary events, and where the voice sends none, SHALL estimate it from the time spoken, cut back to a whole word, and mark it as approximate. A sentence the browser fails to speak, or does not end within 4 seconds plus 200 milliseconds per character, SHALL be reported with `complete: true`, because its text stands in the transcript and the call has to go on; so `complete: true` means spoken to its end or shown instead. A sentence that ran out of that time SHALL also be stopped before the next one starts.

#### Scenario: Sentence spoken to its end

- **WHEN** a sentence finishes
- **THEN** the server receives `speech_done` with that sentence's id and `complete: true`

#### Scenario: Voice without boundary events

- **WHEN** a sentence is cut off after 2 seconds and the voice sent no word boundary event
- **THEN** the server receives the estimated spoken part with `approximate: true`

#### Scenario: Voice that never ends a sentence

- **WHEN** a sentence has not ended after its longest time and another one waits
- **THEN** its speech is cancelled, the server receives `speech_done` with `complete: true` for it, and the next sentence is spoken

### Requirement: Barge-in stops speech locally

When the user starts speaking while the agent speaks, presses Interrupt or the Escape key, or sends a typed line, the page SHALL cancel the agent's speech at once, without waiting for the server, SHALL drop the sentences that wait to be spoken, and SHALL send an interrupt message with the part of the agent's text already spoken, before the reports of the sentences it cut off. While the user keeps speaking, the page SHALL report recognition activity so the server knows words are coming.

#### Scenario: User talks over the agent

- **WHEN** the agent is speaking and an interim recognition result passes the echo guard with an answer word or at least two words the agent did not say, or one such word when the microphone hears the user alone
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

### Requirement: Echo guard

While the agent speaks, the page SHALL ignore recognition results, interim and final, whose words are mostly in the sentence being spoken, so the agent's own voice from the speakers does not count as the user; the sentence that ended less than a second before counts as part of it, since one result can span both. For one second after a sentence ends, it SHALL ignore only results whose words are mostly in that sentence and that also hold most of the sentence's words, so a short answer to the sentence still reaches the server. In both cases it SHALL also ignore a result that spans several sentences: one whose words are mostly in the sentences of the last ten seconds and that repeats at least four words in a row of one of them; after a sentence has ended, only the sentences before it count for those four words, unless a later sentence was only shown. A result that holds a word of an answer (such as "yes", "okay", "no" or "don't") is the user's and SHALL NOT be ignored, unless the agent said it too: beside the word that stands next to it in the result, as a sentence of that one word, or as the first word of a sentence that is being spoken or ended less than a second before, where that sentence can begin in the result, and unless a word from further on in the sentence follows it. A sentence that was only shown, because the browser has no speech synthesis or its voice never started, has no echo: once the page has reported it, it SHALL NOT make the page ignore a result. A sentence whose voice started and then failed counts as spoken. When a later version of words already shown is ignored, the page SHALL remove their line.

A result made mostly of the agent's words that goes on with a clear request to create or save the contact, or with "add", "hold" or "call" and at least two words the agent did not say, that one included, is not ignored either. Where the agent's next word is a name, an address or a number, only a request that names the contact, or holds a "please" or an answer, counts: "save it" can be "Savitsky", misheard. After the whole name it counts again, also when an email address holds that name. When a result begins with the agent's words from the start of a sentence on and goes on with others, the page SHALL cut the agent's words off and take only the rest as the user's; after a sentence has ended, it SHALL do so only when those words hold most of the sentence. Whether a sentence ended recently SHALL be measured from the moment the words were first heard, since their final version can come seconds later. The voice can get further than the spoken part the page reported, so a cut-off sentence counts with two more words. An answer that is the user's SHALL NOT be cut off, and neither SHALL the first part of a longer number, unless the agent said that part to its end in the sentence the result repeats. Words that were shown while no voice of the agent could be heard, neither during a sentence nor in the second after one, SHALL stay the user's when a sentence that begins later repeats them; when their result goes on, what follows them SHALL be the user's too, unless it begins like a sentence of the agent and more than permission to save is left without it. When a request to create or save the contact would be left, only the agent's exact words are cut off. This holds for a new version of words that were already sent too: neither the echo in it nor the rest of that echo, as far as it is shown within a second, replaces or joins them, and a change in the words sent before SHALL NOT make the words after them an echo. When the page sends words that were shown before the agent's voice and are still not final, it SHALL stop the agent. A single word shown before the agent's voice is not enough for this: a longer result that begins with it is compared as a whole. When only permission to save would be left and the part before it is not the agent's words one after the other, the page SHALL send the whole result, so the model sees what came before the permission. While the agent speaks, words that may still change SHALL NOT stop it unless they hold an answer (such as "no", "stop" or "wait") or at least two words the agent did not say. One such word SHALL stop it when the browser reports that it takes all of the computer's sound out of the microphone, and the microphone heard a sound as loud as speech within the last second. A final result with less than that SHALL NOT stop it either while a recording is made: the text of the recording tells whose words they are, and stops the agent when some are the user's. Without a recording a final result that passes the guard stops it at once.

The recognizer often mishears names in the agent's voice. A word SHALL count as the agent's when most of its letters agree with the word the agent said in its place, in a piece of the agent's speech that holds at least four words in a row exactly as the agent said them, or right before a "yes" while the agent's last sentence is no question: there two such words are enough, and four, not in a row, when the piece holds a label such as "last name". A number or an answer SHALL match exactly; "one more" is the same as "1 more". A name on its own, or each after its label ("first name Hanna last name Testenko"), stays the user's. When a result begins in the middle of what the agent said and goes on with a "yes", the page SHALL send only what begins with that "yes". A cut that leaves permission to save SHALL NOT remove a word that was only close to the agent's, unless the removed words hold the opening of the read-back or of the warning about a similar contact, or the end of the question, or the permission cannot save by itself. Words close to the agent's, and words in the place of a name, an address or a number the agent said, SHALL NOT stop it by themselves. After the first three words of a sentence the agent opens with "I am", "I have", "I will", "I can" or "Here is", whatever stands in the place of a name is the agent's, except an answer, a label such as "email", and a word that a request or a correction begins with, such as "please", "create", "change" or "add".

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
- **THEN** the result passes the guard and the server receives `user_text` "create this contact"; the server does not save on it (`contact-agent`, "The agent's own words are no confirmation")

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
- **THEN** the server receives the whole of it, so the model sees the refusal

#### Scenario: Refusal with a word of the read-back

- **WHEN** the agent said "There is no phone number." and then "Shall I create this contact?", and the recognizer returns "no shall I create this contact okay"
- **THEN** the server receives all of it, so the model sees the refusal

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

#### Scenario: Agent begins right after a request

- **WHEN** the user says "please create the contact", the agent begins "Here is what the form holds", the browser shows "please create the contact Here", and the recording's text is "Please create the contact."
- **THEN** the server receives "Please create the contact."

#### Scenario: Echo in a new version of words already sent

- **WHEN** the user says "add a phone for Anna", the agent begins "Shall I add a phone for Anna?", the page sends the words, the browser then shows "add a phone for Anna shall I add a phone for Anna", and no recording gives a text
- **THEN** the agent stops when the words are sent, and the server receives "add a phone for Anna" once

#### Scenario: Correction the agent's sentence resembles, after a request

- **WHEN** the page shows the interim words "create the contact" while the agent is silent, the agent then begins "The last name is Testenko.", and the final result is "create the contact the last name is Testenka"
- **THEN** the server receives the whole result

#### Scenario: Corrected number after a sentence with a part of it

- **WHEN** the agent has said "The extension is 555." and "The phone is 555 0100.", and the recognizer returns "the phone is 555 0199 please change it"
- **THEN** the server receives "555 0199 please change it"

#### Scenario: Echo that becomes final late

- **WHEN** the recognizer first returns "the contact" while the agent is saying "The contact is Anna Kovalenko", and the final result "the contact is Anna Kovalenko" more than a second after the sentence ended
- **THEN** no `user_text` is sent

### Requirement: Field for the visitor's own key

The page SHALL offer a field for the visitor's own Gemini API key: shown when the server answers `key_required` or `budget_spent`, and reachable from a link next to Start call otherwise. The field MUST be a password input, the key MUST NOT be written to any browser storage, and the page SHALL clear it, with what it said about the key, when the call starts or the field is closed; a refused call leaves it in the field, so the visitor can try again. A key that cannot be right (fewer than 20 or more than 300 characters, or a space or a character outside printable ASCII) MUST NOT be sent: the page SHALL say so at once and keep the field open. The page SHALL link to where a key is made, and SHALL say that Google may read what is sent on the free tier, that a paid key is needed in the EEA, Switzerland and the UK, and that Google gets recordings of what the visitor says. Next to the field the page SHALL say that the key is sent to this server over HTTPS, used for this call only and not stored, and SHALL advise a key made for this trial with a spend limit, revoked afterwards.

#### Scenario: Server without a credential

- **WHEN** the server answers `key_required`
- **THEN** the page shows the key field with its notice, and Start call sends the key in `start_call`

#### Scenario: Key not accepted

- **WHEN** the server answers `key_rejected`
- **THEN** the page says the key was not accepted, names the account as a thing to check and that a new key can take a minute to work, and keeps the field open, without showing the key

#### Scenario: Key that cannot be right

- **WHEN** the user enters `AIza-short` in the field and presses Start call
- **THEN** the page says at once that this is not an API key, keeps the field open and marked as invalid, and opens no connection

#### Scenario: Call on the visitor's key

- **WHEN** a call that uses the visitor's key starts, and when it ends
- **THEN** the field is empty, and local storage and session storage hold nothing from it

### Requirement: The page returns to a call after an outage

During a call the page SHALL ask the server every 4 seconds whether it is there. It SHALL give the connection up when nothing arrived for two rounds after a question, when the browser reports that it is offline, or when the connection ends without a close message. It SHALL then try for 30 seconds to return to the same call.

While it tries, the status SHALL say that the connection is lost and the page is reconnecting, and what the user says or types SHALL be kept and sent after the return. Speech the server did not write down SHALL be sent in the browser's own words. After the return the status SHALL say that the call goes on. Speech recognition that failed because of the outage SHALL start again, unless the user turned the microphone off. When the call is gone, or the time is over, the page SHALL say that the connection was lost, and Start call SHALL work again. End call SHALL work at any time.

#### Scenario: Wi-Fi off for 15 seconds

- **WHEN** the network goes away for 15 seconds during a call
- **THEN** the page says that it is reconnecting, and goes on with the same call and transcript after that

#### Scenario: Server silent, network up

- **WHEN** nothing arrives from the server although the browser reports a network
- **THEN** the page notices within 12 seconds and connects again

#### Scenario: Text typed during the outage

- **WHEN** the user sends a line while the page is reconnecting
- **THEN** the line is in the transcript at once, and reaches the agent after the return

#### Scenario: Outage longer than the wait

- **WHEN** the network stays away for longer than 30 seconds
- **THEN** the page says that the connection was lost, and offers Start call again; the server refuses a new call from the same address until it has closed the old one

### Requirement: The page can be seen by people with weak sight

The page's text SHALL have a contrast of at least 4.5 to 1 with what is behind it, words that are still being recognized included. The ring around the control that has focus, and the edge of a text field, SHALL have a contrast of at least 3 to 1 with what is beside them. Disabled controls are exempt. An automatic check against WCAG 2.2 A and AA SHALL find no fault on the page before a call, with the key panel open, and during a call.

#### Scenario: Automatic check

- **WHEN** the page is checked before a call, with the key panel open, or in a call whose transcript holds lines of every kind
- **THEN** the check finds no fault

#### Scenario: Moving with the keyboard

- **WHEN** the user moves to a control with Tab
- **THEN** a ring with a contrast of at least 3 to 1 shows where they are

#### Scenario: Finding the text field

- **WHEN** a text field can be typed into
- **THEN** its edge has a contrast of at least 3 to 1 with the page behind it

### Requirement: Trouble with the microphone is announced

The line next to the Microphone button SHALL be announced to screen readers when it changes, so that somebody who does not see it learns that the microphone is blocked, missing or off.

#### Scenario: Blocked microphone

- **WHEN** the browser refuses the microphone during a call
- **THEN** the line that says so is in a status region, and focus stays where it is
