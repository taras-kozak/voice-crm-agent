## RENAMED Requirements

- FROM: `### Requirement: A visitor may bring their own key for Claude or Gemini`
- TO: `### Requirement: A visitor may bring their own key`
- FROM: `### Requirement: Speech is written down on the visitor's Gemini key`
- TO: `### Requirement: Speech is written down on the call's key`

## MODIFIED Requirements

### Requirement: Validated messages

The server SHALL parse every message from the page with a schema and, once `start_call` was accepted, SHALL ignore a message that does not match, logging its type. Binary messages are taken as the user's speech in an open call, and ignored otherwise. A first message that does not match closes the connection, as any first message other than `start_call` does. It MUST refuse a WebSocket frame larger than 16 KB and a `user_text` longer than 1000 characters.

#### Scenario: Malformed message

- **WHEN** the page sends `{"type":"user_text"}` without text during a call
- **THEN** the message is ignored, the call stays open, and nothing reaches the agent

#### Scenario: Oversized message

- **WHEN** a client sends a 1 MB frame
- **THEN** the connection is closed, and nothing reaches the agent

### Requirement: Configuration from the environment

The server SHALL read the Gemini key and models for the agent and for speech, the EspoCRM URL, host, port, allowed origins, access code, video address and limits from environment variables, with the defaults documented in `.env.example`. Without a Gemini key it SHALL still start, SHALL say so in its log, and SHALL require a visitor's key for every call. It SHALL refuse to start with an access code shorter than 20 or longer than 200 characters, the most a `start_call` may carry.

#### Scenario: Missing credential

- **WHEN** the server starts without `GEMINI_API_KEY`
- **THEN** it starts, logs that every call needs a visitor's key and names the setting, and answers `key_required` to a `start_call` that carries no key

### Requirement: Limits on sessions and cost

The server SHALL cap concurrent calls, end a call after an idle period and after a maximum duration, cap the number of agent turns per call, and stop starting agent turns on the server's credential once the day's token budget is spent. When a limit ends a call, the agent SHALL say so and say whether the contact was saved, after waiting up to 5 seconds for a save that was already clicked; a save still running after that wait is told as one whose outcome could not be confirmed. The budget SHALL count every request made with the server's credential: one stopped by an interruption or failed counts with the tokens it used before it stopped. The server SHALL keep passing the page's speech reports and frame confirmations while the goodbye is spoken, and SHALL close the session once the goodbye was spoken or after 12 seconds.

#### Scenario: Capacity reached

- **WHEN** a page starts a call while the maximum number of calls is open
- **THEN** the page receives a `busy` message and no browser is started

#### Scenario: Idle call

- **WHEN** no user message arrives for the configured idle period
- **THEN** the agent says the call is ending, the page receives `call_ended` with the reason, and the session is closed

#### Scenario: Maximum duration

- **WHEN** a call reaches its maximum duration while the user keeps talking
- **THEN** the call ends the same way, with the duration as its reason

#### Scenario: Goodbye spoken

- **WHEN** the agent says a goodbye as the call ends, and the page reports it spoken
- **THEN** the screen keeps updating until then, and the page receives `call_ended` right after the report

#### Scenario: Turn cap reached with an unsaved form

- **WHEN** the call reaches its turn cap while the create form is filled and not saved
- **THEN** the agent says the call is ending and that the contact was not saved, and the session is closed

#### Scenario: Limit during a save

- **WHEN** a limit ends the call after the agent clicked Save and before the CRM stored the record, and the CRM confirms the save within the 5 seconds
- **THEN** the closing sentence says the contact was saved

#### Scenario: Save still running after the wait

- **WHEN** a limit ends the call after the agent clicked Save, and the CRM has not answered 5 seconds later
- **THEN** the closing sentence says the save could not be confirmed, not that the contact was not saved

#### Scenario: New form after an unconfirmed save

- **WHEN** the CRM did not confirm a save, the agent then filled a new form, and a limit ends the call
- **THEN** the closing sentence says the contact on the form was not saved and that an earlier save could not be confirmed

#### Scenario: Unconfirmed save after a saved contact

- **WHEN** a contact was saved, the CRM did not confirm the save of a second one, and a limit ends the call
- **THEN** the closing sentence says the save could not be confirmed and names the contact saved earlier

#### Scenario: Account action that left the form empty

- **WHEN** the only actions on an empty form looked for an account the CRM does not have, or removed an account when none was linked, and a limit ends the call
- **THEN** the closing sentence does not say that a contact on the form was not saved

#### Scenario: Day's budget spent before a call

- **WHEN** the day's token budget is spent and a page starts a call without a visitor's key
- **THEN** the page receives `budget_spent` with the configured video address and no browser is started, while a call that carries a visitor's key opens

#### Scenario: Day's budget spent during a call

- **WHEN** the tokens used since midnight UTC reach the configured budget while calls are open
- **THEN** each open call on the server's credential ends with a spoken message when it would send its next request, calls on a visitor's key go on, and no request is sent with the server's credential until the next day or until the server restarts, since the count is kept in memory

#### Scenario: Interrupted request on the server's credential

- **WHEN** the user interrupts a request made with the server's credential while it streams
- **THEN** the tokens it used before it stopped count against the day's budget

### Requirement: No secrets reach the client

The server MUST NOT send its own key, a visitor's key, raw API errors or server stack traces to the page.

#### Scenario: API error

- **WHEN** the model API returns an error
- **THEN** the page receives a short message that the agent cannot answer, and the details are only in the server log

### Requirement: A visitor may bring their own key

The server SHALL accept in `start_call` an optional Gemini API key, and SHALL use that key, and no other credential, for that call's requests. It MUST keep the key in memory for that call only, MUST NOT write it to a log, a file or the transcript, MUST NOT send it back to the page, and SHALL check it with a request that costs nothing before it starts the browser. Usage on a visitor's key SHALL NOT count against the daily token budget. The access code, when configured, is required for such a call too.

#### Scenario: Call on the visitor's key

- **WHEN** `start_call` carries a valid key and the right access code
- **THEN** the call opens, every model request of that call goes out with that key, and the daily budget's count does not change

#### Scenario: Key the API refuses

- **WHEN** `start_call` carries a key that the check request refuses
- **THEN** the page receives `key_rejected`, no browser is started, and the key is in no log line

#### Scenario: Key after the call

- **WHEN** a call on a visitor's key ends
- **THEN** the server holds no copy of the key, and the next call from the same page needs it again

#### Scenario: API error that quotes the request

- **WHEN** the model API answers a request made with a visitor's key with an error
- **THEN** the page receives a short message that says what the visitor can do and quotes nothing of the error, and the server log holds the error's type and status without the request's headers

#### Scenario: Page leaves during the check

- **WHEN** the connection closes while the key is being checked
- **THEN** the check request is cancelled, and no browser is started for it

### Requirement: Calls on the server's Gemini key

When `GEMINI_API_KEY` is set, a call that carries no key SHALL run on that key, for the agent and for writing speech down. Its tokens SHALL count against the daily token budget, those for writing speech down included: as many as the API reports, or 32 for each second of audio when it reports none. A request to write speech down that the API refused counts nothing. A spent budget SHALL refuse such a call before the key is checked, and SHALL stop writing speech down in a call that is open. The server SHALL check the key before it starts the browser, as it checks a visitor's: when Google refuses it, the server SHALL log so and answer `key_required`; when Google cannot be reached, it SHALL answer `error`. A visitor's key SHALL be used instead of the server's when `start_call` carries one. The server MUST NOT send its key to the page, write it to a log, or pass it to the browser it starts. The deploy SHALL pass the key from the `demo` environment's secret of the same name.

#### Scenario: Call without a key

- **WHEN** the server has a Gemini key and `start_call` carries none
- **THEN** the call opens, and its requests carry the server's key

#### Scenario: Visitor's own key

- **WHEN** the server has a Gemini key and `start_call` carries a valid key of the visitor's
- **THEN** the call runs on the visitor's key alone

#### Scenario: Server's key refused

- **WHEN** Google refuses the server's key
- **THEN** the page receives `key_required`, no browser is started, and the log holds the refusal without the key

#### Scenario: Browser without the key

- **WHEN** the server starts Chromium
- **THEN** Chromium's environment holds neither the server's model credentials nor the access code

#### Scenario: Budget spent by speech

- **WHEN** the utterances written down on the server's key use up the day's budget during a call
- **THEN** the page receives `transcribed` without a text for the next one, and no request is made for it

### Requirement: Speech is written down on the call's key

In every call the server SHALL collect the page's binary messages (16-bit mono samples at 16 kHz) until a `transcribe` message, send them to the Gemini transcription model with the call's key, and answer `transcribed` with the same id and the text. It SHALL answer without a text when the utterance is empty or longer than 31 seconds, when three others are being written down, when the model fails or hears no words, or after 6 seconds; it SHALL NOT try again, and the call goes on. It MUST ask the API not to store the request, MUST NOT write the audio or the text to a log or a file, and SHALL cancel what is running when the call ends.

#### Scenario: Utterance written down

- **WHEN** the page sends audio and then `transcribe`
- **THEN** it receives `transcribed` with that id and the text, and the log holds the duration but not the words

#### Scenario: Model fails

- **WHEN** the transcription request is refused
- **THEN** the page receives `transcribed` without a text, the log holds the error's type and status, and the call stays open
