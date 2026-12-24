## MODIFIED Requirements

### Requirement: Measured response time

The agent SHALL log, for every turn that is not cut off by an interruption, the time from the server receiving the user's words to the start of the first request, to the first sentence sent for speech, and to the end of the turn. For every request to the model, one that failed or was stopped included, it SHALL log how it ended, how long it took, how many times it was tried again and how many tokens the model spent on thinking, once the API reported them, and whether the backup model was asked too and which of the two answered. The target is a median of 2 seconds or less from the server receiving the user's words to the first sentence sent for speech; the time speech recognition takes before that is not part of it.

#### Scenario: Timing in the agent check

- **WHEN** `pnpm check:agent` finishes
- **THEN** it prints the three timings for each turn and their medians, and says whether the 2-second target was met

#### Scenario: Slow reply

- **WHEN** the model was overloaded twice before it replied
- **THEN** the log holds the time that request took, two new tries, and the tokens spent on thinking

#### Scenario: No reply

- **WHEN** a request to the model fails after its new tries, or the user speaks before it replied
- **THEN** the log holds the time it took and the new tries, and says that it failed or was stopped

### Requirement: The loop on the Gemini API

On the call's key, the visitor's or the server's, the agent SHALL run its loop on the Gemini API with the model from `GEMINI_MODEL`, the thinking level from `GEMINI_THINKING_LEVEL` ("minimal" unless set, since the user waits in silence while the model thinks) and a limit on output tokens. A reply SHALL go back in the next request with its parts unchanged, thought signatures included, and every tool result SHALL name the tool it answers. A reply that ended for any reason but `STOP`, or a conversation the API blocked, SHALL be discarded like a truncated one, and a stream that closed before a reason to finish arrived SHALL count as a failed request. A request the API could not take (408 or 5xx, or no connection) SHALL be tried again: up to three more times, after 0.5, 1.5 and 3 seconds, when the API answered so, and once in all when there was no connection. One refused for a spent quota SHALL NOT. When nothing of a reply, and no error, came within 2 seconds at the thinking level "minimal", or, at any level, as soon as the API answered that it cannot take the request now (408 or 5xx), one copy of the request SHALL go to the model from `GEMINI_BACKUP_MODEL`, while the first request goes on with its new tries: the first complete reply that can be used SHALL be used and the other request stopped. When `GEMINI_BACKUP_MODEL` names the same model as `GEMINI_MODEL`, only the silence SHALL bring a copy. A copy that fails SHALL NOT be tried again and SHALL change nothing for the first request. At the level "minimal", a copy that is still silent 3 seconds after the first request failed for good SHALL be stopped, and the request SHALL fail with the first one's error. At a higher level the API is silent while the model thinks, so silence SHALL bring no copy. A request that was still running when the other one's reply was used SHALL count against the daily token budget for at least as much as that reply, since it may be billed and has not reported it; one that had ended or failed SHALL count for what it reported. When the user stops both, each SHALL count for what it reported so far.

#### Scenario: Request that hangs

- **WHEN** the model stays silent on a request for 2 seconds and the backup model answers the copy at once
- **THEN** the user hears that reply, the first request is stopped, and only one reply is acted on

#### Scenario: Overloaded model

- **WHEN** the model refuses a request as overloaded, and the backup model answers
- **THEN** the user hears the backup model's reply without waiting for the new tries, and the next request goes to `GEMINI_MODEL` again, with that reply unchanged in the conversation

#### Scenario: Both models overloaded

- **WHEN** the backup model refuses the copy too
- **THEN** the first request goes on with its new tries, and the copy is not tried again

#### Scenario: Backup model hangs

- **WHEN** the first request failed after its last try, and the backup model stays silent
- **THEN** the user hears within about 3 seconds that the agent cannot answer now, and not after a minute

#### Scenario: No backup model

- **WHEN** `GEMINI_BACKUP_MODEL` names the same model, and Gemini refuses a request as overloaded shortly before the 2 seconds are over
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

- **WHEN** the Gemini API answers 429
- **THEN** the request is not repeated, and the log holds the error's type and status only
