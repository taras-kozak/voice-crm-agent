## RENAMED Requirements

- FROM: `### Requirement: Calls on the server's Gemini key`
- TO: `### Requirement: Calls on the server's key`

## MODIFIED Requirements

### Requirement: Configuration from the environment

The server SHALL read the agent's model (`AGENT_MODEL`), its reasoning, the model that writes speech down (`TRANSCRIBE_MODEL`, or `off`), a key for each company, the EspoCRM URL, host, port, allowed origins, access code, video address and limits from environment variables, with the defaults documented in `.env.example`. Several companies' keys may be set; the agent SHALL use the one of the company in `AGENT_MODEL` only. Without that key the server SHALL still start, SHALL say so in its log, and SHALL require a visitor's key for every call. It SHALL refuse to start with an access code shorter than 20 or longer than 200 characters, the most a `start_call` may carry. It SHALL also refuse to start with a company it does not know, and with `GEMINI_MODEL`, `GEMINI_THINKING_LEVEL` or `GEMINI_TRANSCRIBE_MODEL` set, and SHALL name the setting to use.

#### Scenario: Missing credential

- **WHEN** the server starts without the key of the company in `AGENT_MODEL`
- **THEN** it starts, logs that every call needs a visitor's key and names the setting, and answers `key_required` to a `start_call` that carries no key

#### Scenario: Unknown company

- **WHEN** the server starts with `AGENT_MODEL=gogle/gemini-3.5-flash-lite`
- **THEN** it exits with an error that names `AGENT_MODEL` and lists the companies it knows

#### Scenario: Setting with its old name

- **WHEN** the server starts with `GEMINI_MODEL` set
- **THEN** it exits with an error that says to set `AGENT_MODEL` instead

### Requirement: A visitor may bring their own key

The server SHALL accept in `start_call` an optional API key of the company in `AGENT_MODEL`, and SHALL use that key, and no other credential, for the agent's requests in that call ("Speech is written down on the call's key" says which key speech uses). It MUST keep the key in memory for that call only, MUST NOT write it to a log, a file or the transcript, MUST NOT send it back to the page, and SHALL check it with a request that costs nothing before it starts the browser. Usage on a visitor's key SHALL NOT count against the daily token budget. The access code, when configured, is required for such a call too.

#### Scenario: Call on the visitor's key

- **WHEN** `start_call` carries a valid key and the right access code
- **THEN** the call opens, every request of the agent in that call goes out with that key, and the daily budget's count does not change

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

### Requirement: Calls on the server's key

When the key of the company in `AGENT_MODEL` is set (`GEMINI_API_KEY`, `OPENAI_API_KEY` or `ANTHROPIC_API_KEY`), a call that carries no key SHALL run on that key. Its tokens SHALL count against the daily token budget, those for writing speech down included: as many as the API reports, or 32 for each second of audio when it reports none. A request to write speech down that the API refused counts nothing. A spent budget SHALL refuse such a call before the key is checked, and SHALL stop writing speech down in a call that is open. The server SHALL check the key before it starts the browser, as it checks a visitor's: when the company refuses it, the server SHALL log so and answer `key_required`; when the company cannot be reached, it SHALL answer `error`. A visitor's key SHALL be used instead of the server's when `start_call` carries one. The server MUST NOT send any of its keys to the page, write one to a log, or pass one to the browser it starts. The deploy SHALL pass the keys from the `demo` environment's secrets and the models from its variables of the same names, so a changed variable and a deploy started by hand change the model.

#### Scenario: Call without a key

- **WHEN** the server has a key and `start_call` carries none
- **THEN** the call opens, and its requests carry the server's key

#### Scenario: Visitor's own key

- **WHEN** the server has a key and `start_call` carries a valid key of the visitor's
- **THEN** the agent runs on the visitor's key alone

#### Scenario: Server's key refused

- **WHEN** the company refuses the server's key
- **THEN** the page receives `key_required`, no browser is started, and the log holds the refusal without the key

#### Scenario: Browser without the key

- **WHEN** the server starts Chromium
- **THEN** Chromium's environment holds neither the server's model credentials nor the access code

#### Scenario: Budget spent by speech

- **WHEN** the utterances written down on the server's key use up the day's budget during a call
- **THEN** the page receives `transcribed` without a text for the next one, and no request is made for it

### Requirement: Speech is written down on the call's key

In every call the server SHALL collect the page's binary messages (16-bit mono samples at 16 kHz) until a `transcribe` message, send them to the model in `TRANSCRIBE_MODEL`, and answer `transcribed` with the same id and the text. It SHALL use the call's key when that is a key of the same company, and otherwise the server's key of that company, which counts against the daily token budget also in a call on a visitor's key. It SHALL answer without a text when `TRANSCRIBE_MODEL` is `off`, when there is no key for it, when the utterance is empty or longer than 31 seconds, when three others are being written down, when the model fails or hears no words, or after 6 seconds; it SHALL NOT try again, and the call goes on. It MUST ask the API not to store the request, MUST NOT write the audio or the text to a log or a file, and SHALL cancel what is running when the call ends.

#### Scenario: Utterance written down

- **WHEN** the page sends audio and then `transcribe`
- **THEN** it receives `transcribed` with that id and the text, and the log holds the duration but not the words

#### Scenario: Model fails

- **WHEN** the transcription request is refused
- **THEN** the page receives `transcribed` without a text, the log holds the error's type and status, and the call stays open

#### Scenario: Agent of another company

- **WHEN** a visitor's OpenAI key opened the call, `TRANSCRIBE_MODEL` names a model of Google's, and the server has a Gemini key
- **THEN** speech is written down with the server's Gemini key, and the tokens count against the daily budget

#### Scenario: No key for speech

- **WHEN** `TRANSCRIBE_MODEL` names a company the server has no key of, and the call's key is not one of that company
- **THEN** the page receives `transcribed` without a text at once, no request is made, and the call goes on

## ADDED Requirements

### Requirement: The page can ask which company answers

The server SHALL answer `GET /model.json` with the name of the company in `AGENT_MODEL`, the address where a visitor makes a key for it, and the name of the company that writes speech down, or none. The answer MUST NOT hold a key, say whether the server has one, or be cached.

#### Scenario: Company changed

- **WHEN** the server was started again with a model of Anthropic's
- **THEN** `GET /model.json` names Anthropic and the page where its keys are made, and holds no key
