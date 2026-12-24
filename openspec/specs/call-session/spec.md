# call-session Specification

## Purpose

The server a call runs on: who may open a call and what they may send, one isolated CRM browser per call with its live screen stream, whose key or credential the call uses, and the limits on calls and cost.

## Requirements

### Requirement: One isolated browser per call

The server SHALL start a new browser context and driver for a WebSocket connection when that connection sends `start_call`, not when it opens, and SHALL close the context when the page closes the connection for another reason than an outage, when a cut connection is not taken up again in time ("A call outlives a cut connection"), when the call ends, or when the session fails. A connection that sends neither `start_call` nor `resume_call` within 10 seconds, or sends another message first, SHALL be closed. A call's place under the cap SHALL be freed only once its browser context is closed, also when the page leaves while the browser is still starting. The server SHALL ping the page and close a connection that misses a pong, and SHALL cut off a page that does not answer the server's close within 5 seconds. A failure of the call's agent or of its CRM page SHALL end that call and no other.

#### Scenario: Two calls at once

- **WHEN** two pages start a call at the same time
- **THEN** each gets its own browser context, and a form filled in one does not appear in the other's screen stream

#### Scenario: Connection that never starts a call

- **WHEN** a client opens the WebSocket and sends nothing
- **THEN** no browser is started, and the connection is closed after 10 seconds

#### Scenario: Another message before `start_call`

- **WHEN** a client's first message is neither `start_call` nor `resume_call`
- **THEN** the connection is closed with code 1008, and nothing is started, also when a `start_call` arrives before the close completes

#### Scenario: Second `start_call`

- **WHEN** a page sends `start_call` again on the same connection
- **THEN** the second one is ignored: the call keeps one browser and one agent

#### Scenario: Page closed mid-call

- **WHEN** the page closes the WebSocket for another reason than an outage, while the call is open and an action is running
- **THEN** the running action is aborted, no request to a model API stays open, the call's agent is closed, the screen stream is stopped, the browser context is closed and the call's place is free for another call, which the server log records with the session id

#### Scenario: Page leaves while the browser starts

- **WHEN** the page closes the WebSocket during the CRM login or while the screen stream starts
- **THEN** no agent is created, the browser context is closed once the login is over, or at once while the stream starts, and only then is the call's place free for another call

#### Scenario: End call while the browser starts

- **WHEN** the page sends `end_call` before the call is open
- **THEN** the page receives `call_ended` with the reason `user` at once, nothing more is started, and the browser context is closed

#### Scenario: Page that stops answering

- **WHEN** the page stops answering the server's pings while the TCP connection stays half open
- **THEN** the connection is closed after a missed pong, and the call is kept for a page that returns, and cleaned up when none does

#### Scenario: CRM page lost

- **WHEN** the CRM page crashes or the browser under it exits during a call
- **THEN** the page receives `call_ended` with the reason `crm_unreachable`, the browser context is closed, and the call's place is free for another call

#### Scenario: Server stops during a call

- **WHEN** the server stops while a call is open or its browser is still starting
- **THEN** it waits until that call's browser context is closed

#### Scenario: Page that never answers the close

- **WHEN** the server closes a call's connection and the page does not answer within 5 seconds
- **THEN** the connection is cut off, and the browser context is closed

#### Scenario: Agent failure

- **WHEN** the call's agent throws while it handles a message
- **THEN** that call ends with the reason `error`, and the server keeps taking calls

### Requirement: Live screen stream

The server SHALL stream the browser viewport to the page as JPEG frames over the call's WebSocket while the call is open and while the agent says goodbye, and SHALL stop the stream when the call ends. It SHALL send no frame while more than 1 MB is still waiting in the connection, and SHALL send the newest one once the connection has drained, without waiting for another repaint. It MUST NOT send a frame older than one it already sent.

#### Scenario: Frames follow actions

- **WHEN** the driver opens the create form
- **THEN** the page receives a frame showing the form within one second

#### Scenario: Slow client

- **WHEN** the client has not acknowledged the previous frame
- **THEN** the server keeps only the newest frame, drops those in between, and sends the kept one once the client acknowledges

#### Scenario: Confirmations ahead of delivery

- **WHEN** the page confirms frames faster than the connection delivers them
- **THEN** the server holds the newest frame while more than 1 MB waits in the connection, and memory does not grow with the frames

#### Scenario: First frame confirmed while the call starts

- **WHEN** the page acknowledges the first frame before the call is open
- **THEN** the acknowledgement counts, and the next frame follows once the browser repaints

#### Scenario: Last repaint during a slow spell

- **WHEN** the CRM page stops repainting while more than 1 MB waits in the connection
- **THEN** the page receives the last frame once the connection has drained, and no older frame after it

### Requirement: The page learns when the call listens

The server SHALL send `call_started` once a call passed the checks, and `call_open` once the CRM is open and the agent receives the page's messages. When an open call starts to end, the server SHALL send `call_ending` before the agent's goodbye. Text and interrupts sent before `call_open` or after `call_ending` are not routed.

#### Scenario: Call opens

- **WHEN** a page starts a call and the CRM opens
- **THEN** the page receives `call_started`, then `call_open`, and a `user_text` sent after `call_open` reaches the agent

#### Scenario: Call ends with a goodbye

- **WHEN** an open call ends and the agent says a goodbye
- **THEN** the page receives `call_ending`, then the goodbye, then `call_ended`

### Requirement: Validated messages

The server SHALL parse every message from the page with a schema and, once `start_call` was accepted, SHALL ignore a message that does not match, logging its type; the 20th such message in a call SHALL end the connection. Binary messages are taken as the user's speech in an open call, and ignored otherwise. A first message that does not match closes the connection, as any first message other than `start_call` or `resume_call` does. It MUST refuse a WebSocket frame larger than 16 KB and a `user_text` longer than 1000 characters.

#### Scenario: Malformed message

- **WHEN** the page sends `{"type":"user_text"}` without text during a call
- **THEN** the message is ignored, the call stays open, and nothing reaches the agent

#### Scenario: Oversized message

- **WHEN** a client sends a 1 MB frame
- **THEN** the connection is closed, and nothing reaches the agent

#### Scenario: Malformed messages without end

- **WHEN** a client sends messages that do not match the schema one after another during a call
- **THEN** the connection is closed at the 20th, and the log holds no more than one line for each of those

#### Scenario: Speech while nobody listens

- **WHEN** the page sends speech before the call listens or during the goodbye
- **THEN** it is ignored without a line in the log, and the connection stays open

### Requirement: Connections come from the page

The server MUST accept a WebSocket upgrade only when its `Origin` header is in the configured list of allowed origins, which defaults to the server's own origin on every loopback name (`127.0.0.1`, `localhost`, `[::1]`). It SHALL hold at most 500 connections at once and drop new ones past that. It SHALL cut off a page that leaves more than 4 MB unread when there is text to send.

#### Scenario: Another site opens the socket

- **WHEN** a page on another origin opens a WebSocket to the server
- **THEN** the upgrade is refused with status 403, and no session is created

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

### Requirement: Local by default

The server SHALL listen on `127.0.0.1` unless the `HOST` variable names another address, so a plain local run is not reachable from the network. On another address it SHALL start with or without an access code; without one, everyone who opens the page from an allowed origin can start a call, within the limits on sessions and cost.

#### Scenario: Default start

- **WHEN** the server starts without `HOST`
- **THEN** it answers on `http://127.0.0.1:<port>` and refuses connections to the machine's network address

#### Scenario: Network address without a code

- **WHEN** the server starts with `HOST=0.0.0.0` and no `ACCESS_CODE`
- **THEN** it starts, and a `start_call` without a code is not answered with `denied`

### Requirement: Calls need the access code

The access code is optional, and the deploy of the hosted demo SHALL NOT set one: its address is open to everyone. When an access code is configured, the server MUST start a call only for a `start_call` that carries that code, compared in constant time, and SHALL answer any other `start_call` with `denied` and close the connection. The code MUST NOT appear in the server log.

#### Scenario: Link with the code

- **WHEN** a page sends `start_call` with the configured code
- **THEN** the browser starts and the call opens

#### Scenario: No code or a wrong one

- **WHEN** a page sends `start_call` without a code, or with another value
- **THEN** the page receives `denied`, no browser is started, no request reaches a model API, and the log records the refusal without the value

#### Scenario: Server without a code

- **WHEN** no access code is configured
- **THEN** `start_call` opens a call without a code

### Requirement: Limits on sessions and cost

The server SHALL cap concurrent calls, end a call after an idle period and after a maximum duration, cap the number of agent turns per call, and stop starting agent turns on the server's credential once the day's token budget is spent. When a limit ends a call, the agent SHALL say so and say whether the contact was saved, after waiting up to 5 seconds for a save that was already clicked; a save still running after that wait is told as one whose outcome could not be confirmed. The budget SHALL count every request made with the server's credential: one stopped by an interruption or failed counts with the tokens the API reported before it stopped, or with an estimate of the tokens it sent when the API may have taken it and reported none. The server SHALL keep passing the page's speech reports and frame confirmations while the goodbye is spoken, and SHALL close the session once the goodbye was spoken or after 12 seconds.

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

#### Scenario: Request interrupted before the first piece of its reply

- **WHEN** the user interrupts a request made with the server's credential before the API reported any tokens
- **THEN** an estimate from the length of what was sent counts against the day's budget

### Requirement: Static files stay inside the public folder

The server MUST serve only files inside `public/`, MUST answer any path that resolves outside it with 404, a link inside the folder that points out of it included, and SHALL send `X-Content-Type-Options: nosniff` and a Content Security Policy that allows scripts and styles only from its own origin.

#### Scenario: Path that climbs out

- **WHEN** a client requests `/../.env` or `/%2e%2e/package.json`
- **THEN** the answer is 404, and no file outside `public/` is read

#### Scenario: Link that points out

- **WHEN** a file in `public/` is a link to a file outside it
- **THEN** a request for it is answered with 404

### Requirement: No secrets reach the client

The server MUST NOT send its own key, a visitor's key, raw API errors or server stack traces to the page.

#### Scenario: API error

- **WHEN** the model API returns an error
- **THEN** the page receives a short message that the agent cannot answer, and the details are only in the server log

### Requirement: The browser sandbox stays on

The server MUST launch Chromium with its sandbox enabled, in the container as well, and MUST NOT pass `--no-sandbox`.

#### Scenario: Container start

- **WHEN** the server runs in the Docker image as the non-root user
- **THEN** Chromium starts with the sandbox, and the live check passes inside the container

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

### Requirement: Speech is written down on the call's key

In every call the server SHALL collect the page's binary messages (16-bit mono samples at 16 kHz) until a `transcribe` message, send them to the model in `TRANSCRIBE_MODEL` with the call's key, and answer `transcribed` with the same id and the text. It SHALL answer without a text when `TRANSCRIBE_MODEL` is `off`, when the utterance is empty or longer than 31 seconds, when three others are being written down, when the model fails or hears no words, or after 6 seconds; it SHALL NOT try again, and the call goes on. It MUST ask the API not to store the request, MUST NOT write the audio or the text to a log or a file, and SHALL cancel what is running when the call ends.

#### Scenario: Utterance written down

- **WHEN** the page sends audio and then `transcribe`
- **THEN** it receives `transcribed` with that id and the text, and the log holds the duration but not the words

#### Scenario: Model fails

- **WHEN** the transcription request is refused
- **THEN** the page receives `transcribed` without a text, the log holds the error's type and status, and the call stays open

#### Scenario: Speech switched off

- **WHEN** `TRANSCRIBE_MODEL` is `off` and the page sends audio and then `transcribe`
- **THEN** it receives `transcribed` with that id and without a text, no request is made, and the call goes on

### Requirement: Calls on the server's key

When the key of the company in `AGENT_MODEL` is set (`GEMINI_API_KEY`), a call that carries no key SHALL run on that key, for the agent and for writing speech down. Its tokens SHALL count against the daily token budget, those for writing speech down included: as many as the API reports, or 32 for each second of audio when it reports none. A request to write speech down that the API refused counts nothing. A spent budget SHALL refuse such a call before the key is checked, and SHALL stop writing speech down in a call that is open. The server SHALL check the key before it starts the browser, as it checks a visitor's: when the company refuses it, the server SHALL log so and answer `key_required`; when the company cannot be reached, it SHALL answer `error`. A visitor's key SHALL be used instead of the server's when `start_call` carries one. The server MUST NOT send its key to the page, write it to a log, or pass it to the browser it starts. The deploy SHALL pass the key from the `demo` environment's secret and the models and the reasoning from its variables, each of the same name, so a changed variable and a deploy started by hand change the model.

#### Scenario: Call without a key

- **WHEN** the server has a key and `start_call` carries none
- **THEN** the call opens, and its requests carry the server's key

#### Scenario: Visitor's own key

- **WHEN** the server has a key and `start_call` carries a valid key of the visitor's
- **THEN** the call runs on the visitor's key alone

#### Scenario: Server's key refused

- **WHEN** the company refuses the server's key
- **THEN** the page receives `key_required`, no browser is started, and the log holds the refusal without the key

#### Scenario: Browser without the key

- **WHEN** the server starts Chromium
- **THEN** Chromium's environment holds neither the server's model credentials nor the access code

#### Scenario: Budget spent by speech

- **WHEN** the utterances written down on the server's key use up the day's budget during a call
- **THEN** the page receives `transcribed` without a text for the next one, and no request is made for it

### Requirement: A call outlives a cut connection

When the connection of a started call ends without a close message from either side, or the page closes it with code 4000 because it noticed an outage, the server SHALL keep the call, with its browser, form, agent and place, for 30 seconds. A connection that the server ends itself, other than for a missed pong, SHALL end the call at once: a refused message or frame, too much unread text, a stop of the server. It SHALL give the call to a connection whose first message is `resume_call` with the call's secret, also when it has not noticed yet that the old connection is gone, which it then cuts. The secret SHALL be random, sent to the page only in `call_started`, and never logged.

`resume_call` SHALL carry how many of the call's messages the page received. The server SHALL answer with `call_resumed`, which carries how many of the page's it received, and SHALL then send the messages the page lacks, in their order, and the current screen. No message SHALL reach the agent twice. What the user began to say before the page had everything that was sent up to its return SHALL reach the agent, and SHALL NOT allow a save: the user could not know what they would agree to. The idle period SHALL start again with the return. Audio of an utterance that was not complete SHALL be dropped.

A `resume_call` with an unknown secret, one whose call has ended, or one with a count the server never reached SHALL be answered with `call_gone`, and the connection closed. When nobody returns in time, or the call ends meanwhile, the server SHALL clean it up as if the page had closed it.

#### Scenario: Internet gone for 15 seconds

- **WHEN** the connection is cut while a form is filled in, and the page returns 15 seconds later
- **THEN** the call goes on in the same browser with the same form, and the agent still knows the conversation

#### Scenario: Sentence said during the outage

- **WHEN** the agent says a sentence that the page does not receive before the cut
- **THEN** the page receives it once after its return

#### Scenario: Words sent into the cut

- **WHEN** the page sent the user's words and the server never received them
- **THEN** they reach the agent once after the return, and words the server did receive do not reach it again

#### Scenario: "Yes" said into the outage

- **WHEN** the agent fills the form while the connection is cut, and the page returns with a "Yes" the user said before they saw that form
- **THEN** the contact is not saved on it, and the `tool_result` tells the model to ask the user again

#### Scenario: Page returns before the server noticed

- **WHEN** a page resumes a call whose old connection still looks open to the server
- **THEN** the old connection is cut, and the call goes on over the new one

#### Scenario: Nobody returns

- **WHEN** no page resumes the call within 30 seconds
- **THEN** the browser context is closed, the place is free, and a later `resume_call` gets `call_gone`

#### Scenario: Wrong secret

- **WHEN** a connection sends `resume_call` with a secret of no call
- **THEN** it gets `call_gone`, and no call changes

#### Scenario: Tab closed

- **WHEN** the page closes the connection for another reason than an outage, or the user closes or reloads the tab
- **THEN** the call is not kept

### Requirement: A clicked save finishes after the call ends

When a call ends for any reason after Save was clicked, a disconnect of the page and a stop of the server included, the server SHALL let that save report its outcome, for up to 15 seconds, before it closes the call's browser context and frees the call's place, and SHALL log the outcome without the contact's details. This is the one exception to closing the context when the call ends.

#### Scenario: Disconnect after the Save click

- **WHEN** the page disconnects after Save was clicked and before the stored record was read back
- **THEN** the server closes the browser only after the save reported its outcome or 15 seconds passed, and the log holds that outcome without the contact's details

### Requirement: One address cannot take every place

The server SHALL open one call at a time for each address, and SHALL start none for an address whose calls took 30 minutes or more within the last hour, a call shorter than 10 seconds counting for 10. These limits SHALL hold on a visitor's key too. A call that waits for its page to return SHALL count as open, and one that returned SHALL stay with the address it started from. The server SHALL tell the page which of the two stopped the call: `address_open` or `address_time`. It SHALL refuse a WebSocket from an address that already holds ten. The address SHALL be the peer's own or, when the peer is on a private or loopback address, the last one in its `X-Forwarded-For`; IPv6 addresses with the same first 64 bits SHALL count as one. A caller whose address is not known, or is private, SHALL have none of these limits. The log SHALL say whether the address was known and MUST NOT hold the address.

#### Scenario: Second call from the same address

- **WHEN** a page starts a call while another one from its address is open and a place is free
- **THEN** it receives `address_open`, no browser is started, and the place stays free for another address

#### Scenario: Call while the first one waits for its page

- **WHEN** a connection was cut, and a page from the same address starts a new call instead of returning to the one the server keeps
- **THEN** it receives `address_open` until the kept call is closed

#### Scenario: Call after the first one ended

- **WHEN** the first call has ended and closed its browser
- **THEN** the same address can start the next one

#### Scenario: Half an hour used

- **WHEN** the calls of one address took 30 minutes within the last hour, and it starts another one
- **THEN** the page receives `address_time`, and the address can call again once enough of that time is more than an hour ago

#### Scenario: Header sent by the visitor

- **WHEN** a client sends its own `X-Forwarded-For` through the proxy, or connects to the server directly from a public address with such a header
- **THEN** the limits count by the address the proxy saw, or by the peer's own

#### Scenario: Visitors that cannot be told apart

- **WHEN** the server knows only a private address for its callers
- **THEN** no call is refused for its address, and the log says that the address was not known

### Requirement: A frozen browser does not keep a place

The server SHALL replace the browser that the calls share when it does not open or close a call's page, or start its screen stream, within 15 seconds. The time the CRM takes during a login SHALL NOT count. The server SHALL then start a new browser for the next call, close the old one, and have it killed when it does not close within 30 seconds. A call that waits for the old browser SHALL be over once that browser is gone, and its place free. Every other call on it SHALL then end as when its CRM page is lost. The log SHALL hold one `browser_frozen` line for it.

#### Scenario: The browser freezes during a call

- **WHEN** the browser stops answering, and the user ends the call
- **THEN** the next call opens in a new browser, and the place of the first call is free once the old browser is gone

#### Scenario: The page freezes while its stream starts

- **WHEN** the user leaves while the screen stream of the call is still starting, and it never starts
- **THEN** the call's page is closed and its place is free

#### Scenario: A call starts on a frozen browser

- **WHEN** the browser does not open the page for a new call
- **THEN** that call ends with the reason `crm_unreachable` once the old browser is gone, and the next call opens in a new browser

#### Scenario: The CRM is slow

- **WHEN** a login takes longer than 15 seconds because the CRM answers slowly, each step within its own limit
- **THEN** the call opens, and the browser and the other calls on it stay

#### Scenario: The browser answers in time

- **WHEN** a call ends and its page closes within 15 seconds
- **THEN** the next call uses the same browser, and other calls go on

### Requirement: Messages say what changed

An `action` message SHALL say in its field `form` which form the screen shows after the action, when the action tells: `new` for a form just opened, `open` for a form that was changed, `closed` when there is none any more. A `say` message that warns of a similar contact SHALL have `about: "similar_contact"`. The page SHALL take both from these fields and never from the text, which is only shown or spoken.

#### Scenario: The agent goes back to the list of contacts

- **WHEN** a form was open and the agent opens the list of contacts
- **THEN** the `action` message has `form: "closed"`, and the page no longer expects a save after the user's words

#### Scenario: Starting a contact stops at the list

- **WHEN** the list opened, and then the user interrupts or the new form does not open
- **THEN** the page gets an `action` with `form: "closed"`

#### Scenario: The form opens, though starting a contact failed

- **WHEN** the browser is at the new form, but the step that opens it reports a failure, interrupted or not
- **THEN** the page gets an `action` with `form: "new"`

#### Scenario: The form is filled after the warning

- **WHEN** the agent warned of a similar contact, a field of the same form is filled, and the user says "create a new one"
- **THEN** the page still takes these words for a permission to save

#### Scenario: A new form is opened after the warning

- **WHEN** the agent warned of a similar contact, opens a new form, and the user says "create a new one"
- **THEN** the page does not take these words for a permission to save

#### Scenario: A sentence reads like the warning

- **WHEN** a `say` without `about` begins with "The CRM already has a contact named"
- **THEN** the page speaks it and changes nothing else
