## ADDED Requirements

### Requirement: The same loop on Gemini

On a visitor's Gemini key the agent SHALL run the same loop, instructions, tools and Save check on the Gemini API with streaming, the model from `GEMINI_MODEL`, a low thinking level and a limit on output tokens. A reply SHALL go back in the next request with its parts unchanged, thought signatures included, and every tool result SHALL name the tool it answers. A reply that ended for any reason but `STOP`, or a conversation the API blocked, SHALL be discarded like a truncated one, and a stream that closed before a reason to finish arrived SHALL count as a failed request. A request the API could not take (408 or 5xx, or no connection) SHALL be tried once more; one refused for a spent quota SHALL NOT.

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

When a request to the model fails, the agent SHALL say so in one short sentence that quotes nothing of the error, and SHALL listen again. On a visitor's key, for Claude or Gemini, the sentence SHALL tell a usage limit (429) from a refusal of the key or its account (400, 401, 402 or 403), and in both cases SHALL offer another key. For any other failure, and for every failure on the server's own credential, it SHALL ask the user to try again in a moment.

#### Scenario: Key without credit

- **WHEN** a request on a visitor's key is answered with 402
- **THEN** the agent says that the provider refused the request on that key, and to check its credit and limits or call with another key

#### Scenario: Limit on the server's credential

- **WHEN** a request on the server's own credential is answered with 429
- **THEN** the agent asks the user to try again in a moment, and speaks of no key

## MODIFIED Requirements

### Requirement: Streaming tool loop

Unless the call runs on a Gemini key, the agent SHALL call the Claude API with streaming, a tool definition for each driver action, adaptive thinking, the configured effort and a `max_tokens` limit, and SHALL run the tools a response requests, in order, before the next request. No tool SHALL start before its response has ended with `stop_reason: "tool_use"`. When the server-side fallback handed a response to another model partway through, the thinking and `tool_use` blocks before the last `fallback` block SHALL be left out: those tools do not run and the blocks are not sent back.

#### Scenario: Tool turn

- **WHEN** a response ends with `stop_reason: "tool_use"` and two `tool_use` blocks
- **THEN** both tools run in order, and the next request carries one user message with exactly two `tool_result` blocks with matching ids

#### Scenario: Refusal or truncation

- **WHEN** a response ends with `stop_reason` `refusal` or `max_tokens`
- **THEN** no tool from that response runs, none of its `say` sentences is spoken, and the agent tells the user it could not finish that step

#### Scenario: Reply without text or tools

- **WHEN** a response ends its turn with no text and no `tool_use` block
- **THEN** the agent asks the user what to do next, and the empty reply is not added to the history

#### Scenario: Model switch partway through a response

- **WHEN** the server-side fallback handed a response to another model partway through, and the response holds a `tool_use` block before its `fallback` block and another one after it
- **THEN** only the tool after the `fallback` block runs, the response is sent back without the first model's thinking and `tool_use` blocks, with the `fallback` block in its place, and the next user message holds one `tool_result`
