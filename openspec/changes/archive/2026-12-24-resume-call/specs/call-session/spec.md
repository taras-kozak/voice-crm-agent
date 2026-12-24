## ADDED Requirements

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

## MODIFIED Requirements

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
- **THEN** no agent is created, the browser context is closed once that step is over, and only then is the call's place free for another call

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
