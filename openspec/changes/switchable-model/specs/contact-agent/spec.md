## MODIFIED Requirements

### Requirement: The loop on the configured model

On the call's key, the visitor's or the server's, the agent SHALL run its loop on the model that `AGENT_MODEL` names as `<company>/<model>`, with the reasoning from `AGENT_REASONING` ("minimal" unless set, since the user waits in silence while the model thinks) and a limit on output tokens. A call SHALL stay on the model it began with. What this requirement says SHALL hold for every company alike. A reply SHALL go back in the next request with what the company needs to have back unchanged, Gemini's thought signatures included, and every tool result SHALL name the tool it answers. A reply that ended for any reason but its natural end or a tool call, or a conversation the API blocked, SHALL be discarded like a truncated one, and a stream that closed before a reason to finish arrived SHALL count as a failed request. A request the API could not take (408 or 5xx, or no connection) SHALL be tried again: up to three more times, after 0.5, 1.5 and 3 seconds, when the API answered so, and once in all when there was no connection. One refused for a spent quota SHALL NOT. When nothing of a reply, and no error, came within 2 seconds at the reasoning "none" or "minimal", the same request SHALL be sent once more, on Gemini asking the API to handle it with priority: the first complete reply that can be used SHALL be used and the other request stopped. A copy that fails SHALL NOT be tried again and SHALL change nothing for the first request. When both fail, the error of the first SHALL be reported, unless only the copy's says that the key's quota for the day is used up: then that one SHALL be. At a higher level the API is silent while the model thinks, so no copy SHALL be sent. A request that was still running when the other one's reply was used SHALL count against the daily token budget for at least as much as that reply, since it may be billed and has not reported it; one that had ended SHALL count by the next rule. A request that hands no reply to the agent, because it ended without one that can be used, was stopped, ran out of time or failed after the API took it SHALL count for the tokens the API reported or, when it reported none, for an estimate of the tokens it sent, one token for four characters; one the API refused or that never reached it SHALL count for nothing. A reply handed to the agent SHALL count for the tokens the API reported, also when it cannot be used.

#### Scenario: Request that hangs

- **WHEN** the model stays silent on a request for 2 seconds and answers its copy at once
- **THEN** the user hears that reply, the first request is stopped, and only one reply is acted on

#### Scenario: Refused just before the copy is due

- **WHEN** the API refuses a request as overloaded shortly before the 2 seconds are over
- **THEN** it is tried again as usual, and no copy is sent

#### Scenario: Copy without a usable reply

- **WHEN** the copy ends with a reply that has to be discarded while the first request is still open
- **THEN** the agent waits for the first request and uses its reply

#### Scenario: Copy refused for the day

- **WHEN** the API refuses the copy because the key's quota for the day is used up, and the first request then fails for another reason
- **THEN** the log holds the refusal of the copy

#### Scenario: Tool turn

- **WHEN** a reply calls two tools, one of them with a thought signature of Gemini's
- **THEN** both tools run in order, and the next request holds that reply, its signature included, and then the two results in the same order

#### Scenario: Truncated reply

- **WHEN** a reply holds a tool call and ends at the limit on output tokens
- **THEN** the tool does not run, and the agent tells the user it could not finish that step

#### Scenario: Spent quota

- **WHEN** the model's API answers 429
- **THEN** the request is not repeated, and the log holds only the error's type, its status and, when the API named a quota of a day, that the day's quota is used up

#### Scenario: Another company by a setting

- **WHEN** the server is started again with `AGENT_MODEL` changed from `google/gemini-3.5-flash-lite` to `openai/gpt-6-luna`, both keys being set
- **THEN** the next call's requests go to OpenAI with OpenAI's key, and no file of the repository has changed

#### Scenario: Copy on a Gemini key with priority

- **WHEN** a request stays silent for 2 seconds on a Gemini key whose account has the priority tier
- **THEN** the first request went out without a tier, its copy asks for `priority`, and the log names the tier the copy was handled on

#### Scenario: Copy on a Gemini key without priority

- **WHEN** Gemini's API handles the copy on its standard tier, or refuses it because of the tier
- **THEN** the call goes on as with any copy: the first complete reply that can be used is used, and a refused copy changes nothing for the first request

### Requirement: A failed request says what helps

When a request to the model fails, the agent SHALL say so in one short sentence that quotes nothing of the error, and SHALL listen again. On a visitor's key the sentence SHALL tell a usage limit (429) from a refusal of the key or its account (401, 402, 403, or at Gemini a 400 that is not malformed), and in both cases SHALL offer another key. It SHALL name the company in use where it names one. For any other failure, for a request that the API reports as malformed (at Gemini `INVALID_ARGUMENT` without a narrower reason, such as `API_KEY_INVALID`; at OpenAI and Anthropic a 400), and for every failure on the server's own credential, it SHALL ask the user to try again in a moment.

#### Scenario: Key without credit

- **WHEN** a request on a visitor's key is answered with 402
- **THEN** the agent says that the provider refused the request on that key, and to check its account, credit and limits or call with another key

#### Scenario: Request that the API cannot read

- **WHEN** a request on a visitor's Gemini key is answered with 400 `INVALID_ARGUMENT` and no narrower reason
- **THEN** the agent asks the user to try again in a moment, and does not blame the key

#### Scenario: Limit on the server's credential

- **WHEN** a request on the server's own credential is answered with 429
- **THEN** the agent asks the user to try again in a moment, and speaks of no key

## ADDED Requirements

### Requirement: One place per company

All that differs between the companies whose models the agent can run on SHALL be in one entry per company under `src/server/llm/`: its names, the variable of its key, how a model is built, how a key is checked, how an error is read and which options its requests need. No other source file SHALL import a company's package, and `pnpm lint` SHALL fail when one does. The same set of tests SHALL run for every entry.

#### Scenario: Package used outside its place

- **WHEN** a file outside `src/server/llm/` imports from `@ai-sdk/`
- **THEN** `pnpm lint` exits with an error that names the file

#### Scenario: Company without tests

- **WHEN** an entry is added for a company the common set of tests has no fake server for
- **THEN** `pnpm test` fails

#### Scenario: Requests are not kept

- **WHEN** the agent asks a model of OpenAI
- **THEN** the request says that it is not to be stored

### Requirement: A model is checked before it is called supported

`pnpm check:agent` SHALL run its conversations on the model in `AGENT_MODEL`, and SHALL print the model and the median time to an answer. One conversation SHALL name a contact without a phone or an email and stop the agent while it reads the form. The check SHALL fail when the model gives a detail the user did not say or tries to save without the user's agreement, also when the server refused it. `docs/models.md` SHALL list each model with the date it passed, and SHALL say of any other connected company that it is not checked.

#### Scenario: Model that makes a number up

- **WHEN** the model calls `start_new_contact` with a phone number the user never said, and the server refuses it
- **THEN** `pnpm check:agent` exits with an error that names the made-up detail's field
