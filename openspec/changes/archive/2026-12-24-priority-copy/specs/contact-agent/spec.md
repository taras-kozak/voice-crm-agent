## MODIFIED Requirements

### Requirement: Measured response time

The agent SHALL log, for every turn that is not cut off by an interruption, the time from the server receiving the user's words to the start of the first request, to the first sentence sent for speech, and to the end of the turn. For every request to the model, one that failed or was stopped included, it SHALL log how it ended, how long it took, how many times it was tried again and how many tokens the model spent on thinking, once the API reported them, and whether a slow request was sent a second time, which of the two answered, and on which service tier the API handled the second one, once it reported that. The target is a median of 2 seconds or less from the server receiving the user's words to the first sentence sent for speech; the time speech recognition takes before that is not part of it.

#### Scenario: Timing in the agent check

- **WHEN** `pnpm check:agent` finishes
- **THEN** it prints the three timings for each turn and their medians, and says whether the 2-second target was met

#### Scenario: Slow reply

- **WHEN** the model was overloaded twice before it replied
- **THEN** the log holds the time that request took, two new tries, and the tokens spent on thinking

#### Scenario: No reply

- **WHEN** a request to the model fails after its new tries, or the user speaks before it replied
- **THEN** the log holds the time it took and the new tries, and says that it failed or was stopped

### Requirement: The loop on the configured model

On the call's key, the visitor's or the server's, the agent SHALL run its loop on the model that `AGENT_MODEL` names as `<company>/<model>`, with the reasoning from `AGENT_REASONING` ("minimal" unless set, since the user waits in silence while the model thinks) and a limit on output tokens. A reply SHALL go back in the next request with its parts unchanged, thought signatures included, and every tool result SHALL name the tool it answers. A reply that ended for any reason but `STOP`, or a conversation the API blocked, SHALL be discarded like a truncated one, and a stream that closed before a reason to finish arrived SHALL count as a failed request. A request the API could not take (408 or 5xx, or no connection) SHALL be tried again: up to three more times, after 0.5, 1.5 and 3 seconds, when the API answered so, and once in all when there was no connection. One refused for a spent quota SHALL NOT. When nothing of a reply, and no error, came within 2 seconds at the reasoning "minimal", the same request SHALL be sent once more, asking the API to handle it with priority: the first complete reply that can be used SHALL be used and the other request stopped. A copy that fails SHALL NOT be tried again and SHALL change nothing for the first request. At a higher level the API is silent while the model thinks, so no copy SHALL be sent. A request that was still running when the other one's reply was used SHALL count against the daily token budget for at least as much as that reply, since it may be billed and has not reported it; one that had ended SHALL count by the next rule. A request that hands no reply to the agent, because it ended without one that can be used, was stopped, ran out of time or failed after the API took it SHALL count for the tokens the API reported or, when it reported none, for an estimate of the tokens it sent, one token for four characters; one the API refused or that never reached it SHALL count for nothing. A reply handed to the agent SHALL count for the tokens the API reported, also when it cannot be used.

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

#### Scenario: Copy on a key with priority

- **WHEN** a request stays silent for 2 seconds on a key whose account has Gemini's priority tier
- **THEN** the first request went out without a tier, its copy asks for `priority`, and the log names the tier the copy was handled on

#### Scenario: Copy on a key without priority

- **WHEN** the API handles the copy on its standard tier, or refuses it because of the tier
- **THEN** the call goes on as with any copy: the first complete reply that can be used is used, and a refused copy changes nothing for the first request
