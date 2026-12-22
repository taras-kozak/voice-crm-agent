## ADDED Requirements

### Requirement: Speech is written down on the visitor's Gemini key

In a call on a visitor's Gemini key, `call_open` SHALL say that the server writes speech down. The server SHALL then collect the page's binary messages (16-bit mono samples at 16 kHz) until a `transcribe` message, send them to the Gemini transcription model with that key, and answer `transcribed` with the same id and the text. It SHALL answer without a text when the utterance is empty or longer than 31 seconds, when three others are being written down, when the model fails or hears no words, or after 6 seconds; it SHALL NOT try again, and the call goes on. It MUST ask the API not to store the request, MUST NOT write the audio or the text to a log or a file, and SHALL cancel what is running when the call ends.

#### Scenario: Utterance written down

- **WHEN** the page sends audio and then `transcribe` in a call on a Gemini key
- **THEN** it receives `transcribed` with that id and the text, and the log holds the duration but not the words

#### Scenario: Model fails

- **WHEN** the transcription request is refused
- **THEN** the page receives `transcribed` without a text, the log holds the error's type and status, and the call stays open

#### Scenario: Call on a Claude key

- **WHEN** the page sends audio in a call on a Claude key
- **THEN** no request is made with it

## MODIFIED Requirements

### Requirement: Validated messages

The server SHALL parse every message from the page with a schema and, once `start_call` was accepted, SHALL ignore a message that does not match, logging its type. Binary messages are taken as the user's speech in an open call on a Gemini key, and ignored otherwise. A first message that does not match closes the connection, as any first message other than `start_call` does. It MUST refuse a WebSocket frame larger than 16 KB and a `user_text` longer than 1000 characters.

#### Scenario: Malformed message

- **WHEN** the page sends `{"type":"user_text"}` without text during a call
- **THEN** the message is ignored, the call stays open, and nothing reaches the agent

#### Scenario: Oversized message

- **WHEN** a client sends a 1 MB frame
- **THEN** the connection is closed, and nothing reaches the agent

### Requirement: Configuration from the environment

The server SHALL read the Claude credentials, model and effort, the Gemini models for the agent and for speech, the EspoCRM URL, host, port, allowed origins, access code, video address and limits from environment variables, with the defaults documented in `.env.example`. When no Claude credential is available it SHALL still start, SHALL say so in its log, and SHALL require a visitor's key for every call. When the Claude API cannot be reached to check the server's credential, the server SHALL check it again on the next call that carries no key. It SHALL refuse to start with an access code shorter than 20 or longer than 200 characters, the most a `start_call` may carry.

#### Scenario: Missing credential

- **WHEN** the server starts without `ANTHROPIC_API_KEY` and without a stored `ant auth login` profile
- **THEN** it starts, logs that every call needs a visitor's key and names both ways to provide a server credential, and answers `key_required` to a `start_call` that carries no key

#### Scenario: Claude API unreachable at start

- **WHEN** the server starts while the Claude API cannot be reached, and the API answers again later
- **THEN** the next call without a key checks the server's credential again and opens on it
