## RENAMED Requirements

- FROM: `### Requirement: The loop on the Gemini API`
- TO: `### Requirement: The loop on the configured model`

## MODIFIED Requirements

### Requirement: The loop on the configured model

On the call's key, the visitor's or the server's, the agent SHALL run its loop on the model that `AGENT_MODEL` names as `<company>/<model>`, with the reasoning from `AGENT_REASONING` ("minimal" unless set, since the user waits in silence while the model thinks) and a limit on output tokens. A reply SHALL go back in the next request with its parts unchanged, thought signatures included, and every tool result SHALL name the tool it answers. A reply that ended for any reason but `STOP`, or a conversation the API blocked, SHALL be discarded like a truncated one, and a stream that closed before a reason to finish arrived SHALL count as a failed request. A request the API could not take (408 or 5xx, or no connection) SHALL be tried again: up to three more times, after 0.5, 1.5 and 3 seconds, when the API answered so, and once in all when there was no connection. One refused for a spent quota SHALL NOT. When nothing of a reply, and no error, came within 2 seconds at the reasoning "minimal", the same request SHALL be sent once more: the first complete reply that can be used SHALL be used and the other request stopped. A copy that fails SHALL NOT be tried again and SHALL change nothing for the first request. At a higher level the API is silent while the model thinks, so no copy SHALL be sent. A request that was still running when the other one's reply was used SHALL count against the daily token budget for at least as much as that reply, since it may be billed and has not reported it; one that had ended or failed SHALL count for what it reported. When the user stops both, each SHALL count for what it reported so far.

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

### Requirement: A failed request says what helps

When a request to the model fails, the agent SHALL say so in one short sentence that quotes nothing of the error, and SHALL listen again. On a visitor's key the sentence SHALL tell a usage limit (429) from a refusal of the key or its account (400, 401, 402 or 403), and in both cases SHALL offer another key. It SHALL name the company in use where it names one. For any other failure, for a request that Gemini reports as malformed (`INVALID_ARGUMENT` without a narrower reason, such as `API_KEY_INVALID`), and for every failure on the server's own credential, it SHALL ask the user to try again in a moment.

#### Scenario: Key without credit

- **WHEN** a request on a visitor's key is answered with 402
- **THEN** the agent says that the provider refused the request on that key, and to check its account, credit and limits or call with another key

#### Scenario: Request that Gemini cannot read

- **WHEN** a request on a visitor's Gemini key is answered with 400 `INVALID_ARGUMENT` and no narrower reason
- **THEN** the agent asks the user to try again in a moment, and does not blame the key

#### Scenario: Limit on the server's credential

- **WHEN** a request on the server's own credential is answered with 429
- **THEN** the agent asks the user to try again in a moment, and speaks of no key
