## MODIFIED Requirements

### Requirement: A reply waits while the user goes on speaking

When the model's reply comes less than 1 second after the page last reported recognition activity, and no `user_text` followed that report, the agent SHALL NOT speak or act on the reply yet. When a `user_text` arrives, the reply SHALL be dropped and the next request SHALL hold those words, marked as going on from the user's last message and correcting it. When none arrives and the page reported nothing for 1 second, the agent SHALL go on with the reply, since the sound can have been noise or the agent's own voice.

#### Scenario: Correction right after a pause

- **WHEN** the user says "The first name is Olivia", the request is sent, and the user says "No, Olha" before the reply came
- **THEN** "Olivia" is never typed, and the next request holds "No, Olha"

#### Scenario: Noise while the model answers

- **WHEN** the page reports activity during a request, and no words follow
- **THEN** the reply is spoken and its actions run, 1 second after the last report
