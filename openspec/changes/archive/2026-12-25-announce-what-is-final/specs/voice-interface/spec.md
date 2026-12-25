## MODIFIED Requirements

### Requirement: Transcript

The transcript SHALL show the user's lines, the agent's spoken sentences and short action lines ("Filled first name, last name, email"), SHALL cut an agent sentence the user interrupted to its spoken part and mark it, SHALL keep a sentence whole when the end of the call stopped it, and SHALL be announced to screen readers line by line. Words that are still being recognized SHALL NOT be announced: the line is announced once, with the words the agent receives. The transcript SHALL be reachable with Tab, so that it can be scrolled from the keyboard. The text of a user's or agent's line SHALL tell who spoke, also where colour and side are not seen. Every line MUST be inserted as text, never as markup. A new call SHALL start with an empty transcript and an empty text input.

#### Scenario: Cut-off sentence

- **WHEN** the user interrupts the agent mid-sentence
- **THEN** the transcript shows only the spoken part of that sentence, marked as interrupted

#### Scenario: Goodbye the end of the call cuts off

- **WHEN** the server closes the call while the goodbye is still being spoken
- **THEN** speech stops, and the transcript still shows the whole goodbye

#### Scenario: Screen reader

- **WHEN** a new transcript line appears
- **THEN** it is added to a log that announces additions, and its text names the speaker when the user or the agent spoke

#### Scenario: Words still being recognized

- **WHEN** the user is speaking, and the recognizer changes its guess several times before the words are final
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

## ADDED Requirements

### Requirement: Trouble with the microphone is announced

The line next to the Microphone button SHALL be announced to screen readers when it changes, so that somebody who does not see it learns that the microphone is blocked, missing or off.

#### Scenario: Blocked microphone

- **WHEN** the browser refuses the microphone during a call
- **THEN** the line that says so is in a status region, and focus stays where it is
