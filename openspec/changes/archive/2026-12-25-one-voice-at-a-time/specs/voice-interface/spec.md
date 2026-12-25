## MODIFIED Requirements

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
