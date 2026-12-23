## RENAMED Requirements

- FROM: `### Requirement: The same loop on Gemini`
- TO: `### Requirement: The loop on the Gemini API`

## MODIFIED Requirements

### Requirement: Streaming tool loop

The agent SHALL call the model with streaming and a tool definition for each driver action, and SHALL run the tools a response requests, in order, before the next request. No tool SHALL start before its response has ended as a complete one.

#### Scenario: Tool turn

- **WHEN** a complete response asks for two tools
- **THEN** both tools run in order, and the next request carries one user message with exactly two results with matching ids

#### Scenario: Refusal or truncation

- **WHEN** the model refused, or a response was cut at the token limit
- **THEN** no tool from that response runs, none of its `say` sentences is spoken, and the agent tells the user it could not finish that step

#### Scenario: Reply without text or tools

- **WHEN** a response ends its turn with no text and no tool
- **THEN** the agent asks the user what to do next, and the empty reply is not added to the history

### Requirement: Measured response time

The agent SHALL log, for every turn that is not cut off by an interruption, the time from the server receiving the user's words to the start of the first request, to the first sentence sent for speech, and to the end of the turn. For every request to the model, one that failed or was stopped included, it SHALL log how it ended, how long it took, how many times it was tried again and how many tokens the model spent on thinking, once the API reported them. The target is a median of 2 seconds or less from the server receiving the user's words to the first sentence sent for speech; the time speech recognition takes before that is not part of it.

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

On the call's key, the visitor's or the server's, the agent SHALL run its loop on the Gemini API with the model from `GEMINI_MODEL`, the thinking level from `GEMINI_THINKING_LEVEL` ("minimal" unless set, since the user waits in silence while the model thinks) and a limit on output tokens. A reply SHALL go back in the next request with its parts unchanged, thought signatures included, and every tool result SHALL name the tool it answers. A reply that ended for any reason but `STOP`, or a conversation the API blocked, SHALL be discarded like a truncated one, and a stream that closed before a reason to finish arrived SHALL count as a failed request. A request the API could not take (408 or 5xx, or no connection) SHALL be tried again: up to three more times, after 0.5, 1.5 and 3 seconds, when the API answered so, and once in all when there was no connection. One refused for a spent quota SHALL NOT.

#### Scenario: Tool turn on Gemini

- **WHEN** a Gemini reply calls two tools, one of them with a thought signature
- **THEN** both tools run in order, and the next request holds that reply unchanged and then one user turn with two function responses in the same order

#### Scenario: Truncated reply on Gemini

- **WHEN** a Gemini reply holds a function call and ends with `MAX_TOKENS`
- **THEN** the tool does not run, and the agent tells the user it could not finish that step

#### Scenario: Spent quota

- **WHEN** the Gemini API answers 429
- **THEN** the request is not repeated, and the log holds the error's type and status only

### Requirement: A failed request says what helps

When a request to the model fails, the agent SHALL say so in one short sentence that quotes nothing of the error, and SHALL listen again. On a visitor's key the sentence SHALL tell a usage limit (429) from a refusal of the key or its account (400, 401, 402 or 403), and in both cases SHALL offer another key. For any other failure, for a request that Gemini reports as malformed (`INVALID_ARGUMENT` without a narrower reason, such as `API_KEY_INVALID`), and for every failure on the server's own credential, it SHALL ask the user to try again in a moment.

#### Scenario: Key without credit

- **WHEN** a request on a visitor's key is answered with 402
- **THEN** the agent says that the provider refused the request on that key, and to check its account, credit and limits or call with another key

#### Scenario: Request that Gemini cannot read

- **WHEN** a request on a visitor's Gemini key is answered with 400 `INVALID_ARGUMENT` and no narrower reason
- **THEN** the agent asks the user to try again in a moment, and does not blame the key

#### Scenario: Limit on the server's credential

- **WHEN** a request on the server's own credential is answered with 429
- **THEN** the agent asks the user to try again in a moment, and speaks of no key
