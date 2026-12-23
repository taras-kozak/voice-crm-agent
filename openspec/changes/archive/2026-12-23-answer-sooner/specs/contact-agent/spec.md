## MODIFIED Requirements

### Requirement: Measured response time

The agent SHALL log, for every turn that is not cut off by an interruption, the time from the server receiving the user's words to the start of the first request, to the first sentence sent for speech, and to the end of the turn. For every request to the model, one that failed or was stopped included, it SHALL log how it ended, how long it took and, on Gemini, how many times it was tried again and how many tokens the model spent on thinking, once the API reported them. The target is a median of 2 seconds or less from the server receiving the user's words to the first sentence sent for speech; the time speech recognition takes before that is not part of it.

#### Scenario: Timing in the agent check

- **WHEN** `pnpm check:agent` finishes
- **THEN** it prints the three timings for each turn and their medians, and says whether the 2-second target was met

#### Scenario: Slow reply

- **WHEN** a Gemini model was overloaded twice before it replied
- **THEN** the log holds the time that request took, two new tries, and the tokens spent on thinking

#### Scenario: No reply

- **WHEN** a request to the model fails after its new tries, or the user speaks before it replied
- **THEN** the log holds the time it took and the new tries, and says that it failed or was stopped

### Requirement: The same loop on Gemini

On a visitor's Gemini key the agent SHALL run the same loop, instructions, tools and Save check on the Gemini API with streaming, the model from `GEMINI_MODEL`, the thinking level from `GEMINI_THINKING_LEVEL` ("minimal" unless set, since the user waits in silence while the model thinks) and a limit on output tokens. A reply SHALL go back in the next request with its parts unchanged, thought signatures included, and every tool result SHALL name the tool it answers. A reply that ended for any reason but `STOP`, or a conversation the API blocked, SHALL be discarded like a truncated one, and a stream that closed before a reason to finish arrived SHALL count as a failed request. A request the API could not take (408 or 5xx, or no connection) SHALL be tried again: up to three more times, after 0.5, 1.5 and 3 seconds, when the API answered so, and once in all when there was no connection. One refused for a spent quota SHALL NOT.

#### Scenario: Tool turn on Gemini

- **WHEN** a Gemini reply calls two tools, one of them with a thought signature
- **THEN** both tools run in order, and the next request holds that reply unchanged and then one user turn with two function responses in the same order

#### Scenario: Truncated reply on Gemini

- **WHEN** a Gemini reply holds a function call and ends with `MAX_TOKENS`
- **THEN** the tool does not run, and the agent tells the user it could not finish that step

#### Scenario: Spent quota

- **WHEN** the Gemini API answers 429
- **THEN** the request is not repeated, and the log holds the error's type and status only
