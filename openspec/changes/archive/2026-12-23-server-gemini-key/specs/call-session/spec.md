## ADDED Requirements

### Requirement: Calls on the server's Gemini key

When `GEMINI_API_KEY` is set, a call that carries no key SHALL run on Gemini with that key, for the agent and for writing speech down, also when a Claude credential is available. Its tokens SHALL count against the daily token budget, those for writing speech down included: as many as the API reports, or 32 for each second of audio when it reports none. A request to write speech down that the API refused counts nothing. A spent budget SHALL refuse such a call before the key is checked, and SHALL stop writing speech down in a call that is open. The server SHALL check the key before it starts the browser, as it checks a visitor's: when Google refuses it, the server SHALL log so and answer `key_required`; when Google cannot be reached, it SHALL answer `error`. A visitor's key SHALL be used instead of the server's when `start_call` carries one. The server MUST NOT send its key to the page, write it to a log, or pass it to the browser it starts. The deploy SHALL pass the key from the `demo` environment's secret of the same name.

#### Scenario: Call without a key

- **WHEN** the server has a Gemini key and `start_call` carries none
- **THEN** the call opens, its requests carry the server's key, and `call_open` says that the server writes speech down

#### Scenario: Visitor's own key

- **WHEN** the server has a Gemini key and `start_call` carries a valid key for Claude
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

## MODIFIED Requirements

### Requirement: Configuration from the environment

The server SHALL read the Claude credentials, model and effort, the Gemini key and models for the agent and for speech, the EspoCRM URL, host, port, allowed origins, access code, video address and limits from environment variables, with the defaults documented in `.env.example`. When no Claude credential is available it SHALL still start, SHALL say so in its log, and SHALL require a visitor's key for every call, unless it has a Gemini key of its own ("Calls on the server's Gemini key"). When the Claude API cannot be reached to check the server's credential, the server SHALL check it again on the next call that carries no key. It SHALL refuse to start with an access code shorter than 20 or longer than 200 characters, the most a `start_call` may carry.

#### Scenario: Missing credential

- **WHEN** the server starts without `ANTHROPIC_API_KEY`, without `GEMINI_API_KEY` and without a stored `ant auth login` profile
- **THEN** it starts, logs that every call needs a visitor's key unless a Gemini key is set and names both ways to provide a Claude credential, and answers `key_required` to a `start_call` that carries no key

#### Scenario: Claude API unreachable at start

- **WHEN** the server starts while the Claude API cannot be reached, and the API answers again later
- **THEN** the next call without a key checks the server's credential again and opens on it

### Requirement: Speech is written down on the visitor's Gemini key

In a call on a Gemini key, the visitor's or the server's, `call_open` SHALL say that the server writes speech down. The server SHALL then collect the page's binary messages (16-bit mono samples at 16 kHz) until a `transcribe` message, send them to the Gemini transcription model with that key, and answer `transcribed` with the same id and the text. It SHALL answer without a text when the utterance is empty or longer than 31 seconds, when three others are being written down, when the model fails or hears no words, or after 6 seconds; it SHALL NOT try again, and the call goes on. It MUST ask the API not to store the request, MUST NOT write the audio or the text to a log or a file, and SHALL cancel what is running when the call ends.

#### Scenario: Utterance written down

- **WHEN** the page sends audio and then `transcribe` in a call on a Gemini key
- **THEN** it receives `transcribed` with that id and the text, and the log holds the duration but not the words

#### Scenario: Model fails

- **WHEN** the transcription request is refused
- **THEN** the page receives `transcribed` without a text, the log holds the error's type and status, and the call stays open

#### Scenario: Call on a Claude key

- **WHEN** the page sends audio in a call on a Claude key
- **THEN** no request is made with it
