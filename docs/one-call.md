# One call, step by step

Where a call goes in the code, in the order in which it happens. Each step names the file and the function
to open. Read it from top to bottom once; later, use the [table at the end](#where-to-look-for). The headings
are numbered: "part 4" below means the heading with that number.

The CRM is EspoCRM, a customer database with a web page. The server opens that page in a browser of its own
(Chromium), and the user watches pictures of it. "Echo" is the agent's own voice, picked up by the user's
microphone.

Two programs talk over one WebSocket: the page (`src/client/`) and the server (`src/server/`). What both need
is in `src/shared/`. All text messages between them are listed in [protocol.ts](../src/shared/protocol.ts):
read it first to see what each side can say. Pictures of the screen and the recording of the user's speech
travel over the same WebSocket as binary data.

```
page                              server                              outside
main.ts ── connection.ts ──────►  server.ts ► session.ts
listener.ts ► voice-input.ts ──►  session.ts ► agent/agent.ts ──────► Gemini   (llm/)
recorder.ts ► transcription.ts ─► session.ts ► transcriber.ts ──────► Gemini   (llm/)
                                               agent/agent.ts ──────► the CRM  (crm/)
browser-speaker.ts ◄────────────  agent/agent.ts
frame-view.ts ◄─────────────────  screencast.ts ◄──────────────────── Chromium
```

## 1. The server starts

[main.ts](../src/server/main.ts), `main`: reads the settings (`config.ts`), puts the parts together (the limits
in `limits.ts`, the model in `llm/providers.ts`, the CRM in `crm/call.ts`, and the agent) and starts to listen.
[server.ts](../src/server/server.ts) serves the page and takes the calls. Chromium does not run yet.

## 2. The user presses Start call

1. Page: [main.ts](../src/client/main.ts), `startCall`, opens a `CallConnection`
   ([connection.ts](../src/client/connection.ts)).
2. Server: [server.ts](../src/server/server.ts), `createCallServer`, checks which site the connection comes from
   and makes a `CallSession` for it. The page then sends `start_call`.
3. [session.ts](../src/server/session.ts), `start`: checks the access code when one is set, whether there is room
   for one more call, and the Gemini API key (the server's, or the visitor's own). If a check fails, the page is
   told why and the call ends here. Otherwise it gets `call_started`.
4. `openCall`, in the same file: opens the CRM (`crm/call.ts`; `crm/shared-browser.ts` starts Chromium for the
   first call and all calls share it; `crm/browser.ts` logs in), starts the screen stream (`screencast.ts`) and
   creates the agent. The page gets `call_open` and turns the microphone on.
5. [agent.ts](../src/server/agent/agent.ts), `start`: says the greeting.

## 3. The user speaks

1. [listener.ts](../src/client/listener.ts), `results`: the browser's speech recognition turns speech into
   words, first as a guess that still changes, then as a final result.
2. [voice-input.ts](../src/client/voice-input.ts), `interim` and `final`: drop what is the agent's own voice
   (`echo-guard.ts` decides that) and collect the rest as the user's turn.
3. `tick`, in the same file: decides that the user is done, after 1.5 seconds of silence, or 2.5 when the words
   sound unfinished ("her email is"). `sendTurn` then closes the turn.
4. The browser often mishears names, so Gemini writes down the same words from a recording. On the page,
   `recorder.ts` keeps the recording and `textSince` in `transcription.ts` sends it. On the server, `finish` in
   `transcriber.ts` passes it to `geminiTranscribe` in `llm/gemini.ts`. This starts already while the page waits
   for the end of the silence. A short answer such as "yes" usually skips it. Without a text from Gemini, the
   browser's words are used.
5. `sendReady` in `voice-input.ts` sends the words to the server as `user_text`.

A typed line needs none of this: `sendTypedText` in the page's `main.ts` hands it to `sendTyped` in
`voice-input.ts`, which sends it as `user_text` at once, after anything said before it.

## 4. The agent asks the model

1. Server: `session.ts`, `route`, passes the words to `userText` in `agent.ts`.
2. `sendRequest`: adds them to the conversation and asks the model.
3. [llm/gemini-model.ts](../src/server/llm/gemini-model.ts), `geminiModel`: translates the conversation for Gemini,
   with the instructions from `agent/prompt.ts` and the tools from `agent/tools.ts`. `llm/patience.ts` sends the
   request a second time when the first stays silent for two seconds (only with `AGENT_REASONING=minimal`, the
   default).
4. `handleReply` in `agent.ts`: a reply is either a sentence ([part 5](#5-the-agent-says-something)) or a
   list of actions ([part 6](#6-the-agent-does-something-in-the-crm)).

## 5. The agent says something

1. Server: `say` in `agent.ts` sends the sentence to the page as `say`.
2. Page: `sayAloud` in `main.ts` shows it, and [browser-speaker.ts](../src/client/browser-speaker.ts) speaks it.
3. The page answers `speech_done`: spoken to its end, or how far it got. `speechDone` in `agent.ts` notes what the
   user heard.

The agent now waits for the user: back to [part 3](#3-the-user-speaks).

## 6. The agent does something in the CRM

1. `runTools` in `agent.ts` runs the actions one after another. `runTool` checks what the model asked for
   (`parseToolCall` in `tools.ts`), and `execute` does it.
2. `narrate`: waits until the sentence before is over, then sends this action's sentence. The action starts at
   once, so the user hears about it while they watch it.
3. `act` calls [crm/driver.ts](../src/server/crm/driver.ts), which clicks and types in the CRM's own pages and
   reports what the page shows afterwards.
4. `agent/tool-results.ts` (`describeForm`, `describeSave` and others) turns that into words for the model.
   `runTools` then sends the next request: back to [part 4](#4-the-agent-asks-the-model).
   Not when the last action left the user a question to answer (a read-back, or a similar contact): then their
   answer starts the next request.

An action that opened, changed or closed the form, or put the list or a record in its place, also goes to the
page as an `action` message: a line for the transcript, and in `form` whether a form is open now. The page needs
this to know whether a save can follow the user's words (`formIs` in `voice-input.ts`). An action that failed
sends none, except the start of a contact: it says whether the list or the form is on the screen.

Meanwhile the page shows the CRM's screen: `startScreencast` in `screencast.ts` sends pictures of it, and `show`
in `frame-view.ts` displays them. On a slow connection some pictures are skipped, and the newest one is sent
next.

## 7. The contact is saved

1. The model calls `read_back`. `readBack` in `agent.ts` reads the form in the CRM, says its values and asks
   "Shall I create this contact?" (the question is in `src/shared/agent-wording.ts`, the other sentences in
   `agent/read-back.ts`). After a correction it says only what changed, and a form the user already knows is
   not read again. A user who has seen the form can also ask for the save without this.
2. The user answers: [part 3](#3-the-user-speaks) and [part 4](#4-the-agent-asks-the-model). Whether the answer
   means yes is for the model to say.
3. The model calls `save_contact`. `save` in `agent.ts` asks `check` in
   [save-gate.ts](../src/server/agent/save-gate.ts) before it clicks. `SaveGate` follows the whole call: the
   agent tells it what was said and when the form changed. `check` then asks: did the user speak after they
   saw the form as it is now, are these their latest words, does the model say that these words agree to the save or
   ask for it (a reproach after a request to save counts), are they more than a piece of what the agent has just
   said, and were they not used for a try before, nor followed by an interruption? The question about the agent's
   words is skipped when the page knows they were no echo. `save` adds one rule of its own: after a save that was
   never confirmed there is no second try.
4. `save` in `crm/driver.ts` clicks Save, reads the stored record back and compares it with the form.
5. Only then does the agent say that the contact is saved. When the CRM already has a similar contact, nothing
   is saved yet: `askAboutSimilar` in `agent.ts` tells the user and asks what to do. That sentence is marked
   `about: "similar_contact"`, so the page knows that "a new one" now means yes.

## The user interrupts

It can happen in parts 4 to 7. The user speaks (`bargeIn` in `voice-input.ts` notices it), types, or presses
Interrupt or Escape. While the agent speaks, `interrupt` in the page's `main.ts` stops the voice at once and
tells the server how much of the sentence was heard. `interrupt` in `agent.ts` then drops the reply, or stops
the action at its next safe point. While the agent is silent, the user's new words do the same when they
arrive (`userText` in `agent.ts`). The next request to the model says what the user heard (`interruptionNote`
in `agent/notes.ts`). A save that was already clicked is not stopped.

## The connection breaks

`tryToReturn` in `connection.ts` opens a new one and asks for the same call. The server keeps the call for 30
seconds (`onClose` in `session.ts`). The new connection first gets a session of its own; `handOver` passes the
connection to the old session, and `resume` goes on with the call. What both sides have to agree on is in
[resume.ts](../src/shared/resume.ts).

## The call ends

The server's part is in `session.ts`. When the user presses End call, a limit is reached or something fails,
`finish` tells the agent and the page. When a limit ended the call, the agent first says which one, and whether
the contact was saved. When the page is closed or does not come back, there is nobody to tell. In every case
`dispose` comes last: it waits for a save that was already clicked (15 seconds at most), closes what the call
opened, and frees its place for the next call.

## Where to look for

| Question                                                                  | File                                                                                                 |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Which messages are there?                                                 | [src/shared/protocol.ts](../src/shared/protocol.ts)                                                  |
| What is the agent told to do?                                             | [src/server/agent/prompt.ts](../src/server/agent/prompt.ts)                                          |
| Which actions can it take?                                                | [src/server/agent/tools.ts](../src/server/agent/tools.ts)                                            |
| When may it save?                                                         | [save-gate.ts](../src/server/agent/save-gate.ts), `save` in [agent.ts](../src/server/agent/agent.ts) |
| What else is the model told during a call?                                | [src/server/agent/notes.ts](../src/server/agent/notes.ts)                                            |
| Why did it take the agent's voice for the user's, or the other way round? | [src/client/echo-guard.ts](../src/client/echo-guard.ts)                                              |
| How does it find a field on the CRM's page?                               | [src/server/crm/driver.ts](../src/server/crm/driver.ts)                                              |
| How many calls, how long, how much?                                       | [src/server/limits.ts](../src/server/limits.ts), [src/server/config.ts](../src/server/config.ts)     |
| Why was it built this way?                                                | [decisions.md](decisions.md)                                                                         |
