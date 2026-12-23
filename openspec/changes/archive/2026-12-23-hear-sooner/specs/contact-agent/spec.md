## MODIFIED Requirements

### Requirement: A reply waits while the user goes on speaking

When the model's reply comes less than 1.5 seconds after the page last reported recognition activity, and no `user_text` followed that report, the agent SHALL NOT speak or act on the reply yet. When a `user_text` arrives, the reply SHALL be dropped and the next request SHALL hold those words. When none arrives and the page reported nothing for 1.5 seconds, the agent SHALL go on with the reply, since the sound can have been noise or the agent's own voice.

Words that come before the user heard anything of the answer to their last message SHALL be marked for the model as going on from that message and correcting it, also when the page reported an interruption before them. Words that come after a part of the answer was heard, or after the sentence of one of its actions was sent for speech, SHALL NOT be marked so.

#### Scenario: Correction right after a pause

- **WHEN** the user says "The first name is Olivia", the request is sent, and the user says "No, Olha" before the reply came
- **THEN** "Olivia" is never typed, and the next request holds "No, Olha", marked as going on from the last message

#### Scenario: Answer stopped before its first word

- **WHEN** the reply was sent for speech, the page reports an interruption with nothing spoken, and the user says "Kovalenko"
- **THEN** the next request holds "Kovalenko", marked as going on from the last message

#### Scenario: Answer played after it was stopped

- **WHEN** the page reports an interruption with nothing spoken while the reply is on its way to it, plays the reply "What is the first name?", and the user says "Olha" before the wait for their words ends
- **THEN** the next request holds "Olha" as an interruption with that question as heard, and not as going on from the last message

#### Scenario: Correction after a part of the answer

- **WHEN** an action of the reply has run, and the user says "Kovalenko" while the model is asked what comes next
- **THEN** the next request holds "Kovalenko" as an interruption, and not as going on from the last message

#### Scenario: Noise while the model answers

- **WHEN** the page reports activity during a request, and no words follow
- **THEN** the reply is spoken and its actions run, 1.5 seconds after the last report
