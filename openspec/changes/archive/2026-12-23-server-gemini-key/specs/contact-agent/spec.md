## MODIFIED Requirements

### Requirement: The same loop on Gemini

On a Gemini key, the visitor's or the server's, the agent SHALL run the same loop, instructions, tools and Save check on the Gemini API with streaming, the model from `GEMINI_MODEL`, the thinking level from `GEMINI_THINKING_LEVEL` ("minimal" unless set, since the user waits in silence while the model thinks) and a limit on output tokens. A reply SHALL go back in the next request with its parts unchanged, thought signatures included, and every tool result SHALL name the tool it answers. A reply that ended for any reason but `STOP`, or a conversation the API blocked, SHALL be discarded like a truncated one, and a stream that closed before a reason to finish arrived SHALL count as a failed request. A request the API could not take (408 or 5xx, or no connection) SHALL be tried again: up to three more times, after 0.5, 1.5 and 3 seconds, when the API answered so, and once in all when there was no connection. One refused for a spent quota SHALL NOT.

#### Scenario: Tool turn on Gemini

- **WHEN** a Gemini reply calls two tools, one of them with a thought signature
- **THEN** both tools run in order, and the next request holds that reply unchanged and then one user turn with two function responses in the same order

#### Scenario: Truncated reply on Gemini

- **WHEN** a Gemini reply holds a function call and ends with `MAX_TOKENS`
- **THEN** the tool does not run, and the agent tells the user it could not finish that step

#### Scenario: Spent quota

- **WHEN** the Gemini API answers 429
- **THEN** the request is not repeated, and the log holds the error's type and status only
