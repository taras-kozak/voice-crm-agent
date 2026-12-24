## ADDED Requirements

### Requirement: Stopped requests get further apart

After two requests in a row that were stopped before their reply, the agent SHALL send the next one no sooner than 1 second after the last one was sent, 2 seconds after three and 3 seconds after four or more. Words that arrive during that wait SHALL go into the same next request. A reply that arrives SHALL end the count, also when the user's next words drop it. Each of the user's messages SHALL still count against the call's limit of agent turns.

#### Scenario: One correction

- **WHEN** the user adds words before the reply to their first ones has arrived
- **THEN** the request with all of their words is sent at once

#### Scenario: Messages without a pause

- **WHEN** a client sends message after message without waiting for a reply
- **THEN** from the third request on, each is sent at least the wait after the one before it, and the call ends at its limit of turns

#### Scenario: Every word is answered

- **WHEN** the user's words arrive while the next request waits
- **THEN** one request is sent when the wait is over, and it holds all of those words

## MODIFIED Requirements

### Requirement: The loop on the configured model

On the call's key, the visitor's or the server's, the agent SHALL run its loop on the model that `AGENT_MODEL` names as `<company>/<model>`, with the reasoning from `AGENT_REASONING` ("minimal" unless set, since the user waits in silence while the model thinks) and a limit on output tokens. A reply SHALL go back in the next request with its parts unchanged, thought signatures included, and every tool result SHALL name the tool it answers. A reply that ended for any reason but `STOP`, or a conversation the API blocked, SHALL be discarded like a truncated one, and a stream that closed before a reason to finish arrived SHALL count as a failed request. A request the API could not take (408 or 5xx, or no connection) SHALL be tried again: up to three more times, after 0.5, 1.5 and 3 seconds, when the API answered so, and once in all when there was no connection. One refused for a spent quota SHALL NOT. When nothing of a reply, and no error, came within 2 seconds at the reasoning "minimal", the same request SHALL be sent once more: the first complete reply that can be used SHALL be used and the other request stopped. A copy that fails SHALL NOT be tried again and SHALL change nothing for the first request. At a higher level the API is silent while the model thinks, so no copy SHALL be sent. A request that was still running when the other one's reply was used SHALL count against the daily token budget for at least as much as that reply, since it may be billed and has not reported it; one that had ended SHALL count by the next rule. A request that hands no reply to the agent, because it ended without one that can be used, was stopped, ran out of time or failed after the API took it SHALL count for the tokens the API reported or, when it reported none, for an estimate of the tokens it sent, one token for four characters; one the API refused or that never reached it SHALL count for nothing. A reply handed to the agent SHALL count for the tokens the API reported, also when it cannot be used.

#### Scenario: Request that hangs

- **WHEN** the model stays silent on a request for 2 seconds and answers its copy at once
- **THEN** the user hears that reply, the first request is stopped, and only one reply is acted on

#### Scenario: Refused just before the copy is due

- **WHEN** the API refuses a request as overloaded shortly before the 2 seconds are over
- **THEN** it is tried again as usual, and no copy is sent

#### Scenario: Copy without a usable reply

- **WHEN** the copy ends with a reply that has to be discarded while the first request is still open
- **THEN** the agent waits for the first request and uses its reply

#### Scenario: Tool turn on Gemini

- **WHEN** a Gemini reply calls two tools, one of them with a thought signature
- **THEN** both tools run in order, and the next request holds that reply unchanged and then one user turn with two function responses in the same order

#### Scenario: Truncated reply on Gemini

- **WHEN** a Gemini reply holds a function call and ends with `MAX_TOKENS`
- **THEN** the tool does not run, and the agent tells the user it could not finish that step

#### Scenario: Spent quota

- **WHEN** the model's API answers 429
- **THEN** the request is not repeated, and the log holds the error's type and status only

#### Scenario: Another model by a setting

- **WHEN** the server is started again with another model of Google's in `AGENT_MODEL`
- **THEN** the next call's requests go to that model, and no file of the repository has changed
